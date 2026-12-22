"""Keep references to meeting-summary items right when a meeting is re-summarized
(docs/freshness-and-connections-design.md §5, step 7; topic-story-design.md §3.4).

Items are cited by position: `mi:<meeting>:<n>` (roadmap stages, story refs, curations, hand-moved evidence),
{"kind": "meeting", "meeting_id", "item"} (key-number sources), {"meeting", "item"} (sentence sources), and
`item_idx` (editor corrections, discussion notes). A re-summary (enhanced transcript, prompt change) can add, drop or
reorder items, so after one we match the old items to the new by title and move every reference with its item.

A reference whose item is gone (no new item with a close enough title) is not left pointing at whatever now sits at
that position: string refs are dropped from their list, and source objects lose their `item` (they still link to the
meeting). Curations, corrections and notes whose item is gone are left as they are: corrections already go to
needs_review on a title mismatch, notes are only shown while their title matches. Board-profile outcomes live in the
board files and are listed in the result for a person to check.
"""
from __future__ import annotations

import re
from difflib import SequenceMatcher

from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

MATCH_AT = 0.75


def _norm(t: str | None) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", (t or "").lower())).strip()


def match_items(old: list[dict], new: list[dict]) -> dict[int, int | None]:
    """Old item index -> new item index (or None when it is gone). Exact title first, then the closest title
    (topic id must agree when both have one)."""
    out: dict[int, int | None] = {}
    free = set(range(len(new)))
    by_title: dict[str, list[int]] = {}
    for j, it in enumerate(new):
        by_title.setdefault(_norm(it.get("title")), []).append(j)
    for i, it in enumerate(old):
        js = [j for j in by_title.get(_norm(it.get("title")), []) if j in free]
        if js:
            j = min(js, key=lambda j: abs(j - i))
            out[i] = j
            free.discard(j)
    for i, it in enumerate(old):
        if i in out:
            continue
        best, score = None, 0.0
        for j in free:
            a, b = (it.get("topic_id") or ""), (new[j].get("topic_id") or "")
            if a and b and a != b:
                continue
            s = SequenceMatcher(None, _norm(it.get("title")), _norm(new[j].get("title"))).ratio()
            if s > score:
                best, score = j, s
        if best is not None and score >= MATCH_AT:
            out[i] = best
            free.discard(best)
        else:
            out[i] = None
    return out


def _walk(x, mid: int, mapping: dict[int, int | None], stats: dict):
    """A copy of a topics.data value with this meeting's item references moved."""
    ref = re.compile(rf"^mi:{mid}:(\d+)$")
    if isinstance(x, str):
        m = ref.match(x)
        if not m:
            return x
        new = mapping.get(int(m.group(1)), int(m.group(1)))
        stats["moved" if new != int(m.group(1)) else "same"] += 1
        return None if new is None else f"mi:{mid}:{new}"
    if isinstance(x, list):
        out = []
        for v in x:
            w = _walk(v, mid, mapping, stats)
            if w is None and isinstance(v, str) and ref.match(v):
                stats["dropped"] += 1
                continue
            out.append(w)
        return out
    if isinstance(x, dict):
        d = {k: _walk(v, mid, mapping, stats) for k, v in x.items()}
        is_src = (d.get("kind") == "meeting" and d.get("meeting_id") == mid) or (d.get("meeting") == mid and "item" in d)
        if is_src and isinstance(d.get("item"), int):
            new = mapping.get(d["item"], d["item"])
            if new is None:
                stats["dropped"] += 1
            elif new != d["item"]:
                stats["moved"] += 1
            d["item"] = new
        return d
    return x


def remap(conn, town_slug: str, meeting_id: int, mapping: dict[int, int | None]) -> dict:
    """Move every stored reference to this meeting's items. Returns counts and what a person should check."""
    stats = {"moved": 0, "same": 0, "dropped": 0}
    if all(k == v for k, v in mapping.items()):
        return {**stats, "changed": False}
    mid = meeting_id
    # the meeting id can be the last key of its object ('"meeting": 38}'), so accept a comma or a closing brace
    refs = rf'mi:{mid}:|"meeting(_id)?": {mid}[,}}]'
    for t in conn.execute("SELECT topic_id, data FROM topics WHERE town_slug=%s AND data::text ~ %s",
                          (town_slug, refs)).fetchall():
        new = _walk(t["data"], mid, mapping, stats)
        if new != t["data"]:
            conn.execute("UPDATE topics SET data=%s WHERE town_slug=%s AND topic_id=%s", (Jsonb(new), town_slug, t["topic_id"]))

    def moved(rows, key):    # (row id, old index, new index) for rows whose item moved
        return [(r["id"], r[key], mapping[r[key]]) for r in rows if mapping.get(r[key]) not in (None, r[key])]

    # curations and hand-moved evidence (mention refs); two steps so swapped refs never collide
    cur = conn.execute("""SELECT id, split_part(target_key, ':', 3)::int AS idx FROM curations
                           WHERE town_slug=%s AND target_kind='mention' AND target_key ~ %s""",
                       (town_slug, rf"^mi:{mid}:\d+$")).fetchall()
    tm = conn.execute("""SELECT id, split_part(ref, ':', 3)::int AS idx FROM topic_mentions
                          WHERE town_slug=%s AND meeting_id=%s AND source='meeting_item' AND found_by='human'""",
                      (town_slug, mid)).fetchall()
    for table, col, rows in (("curations", "target_key", moved(cur, "idx")), ("topic_mentions", "ref", moved(tm, "idx"))):
        for rid, _, new in rows:
            conn.execute(f"UPDATE {table} SET {col}=%s WHERE id=%s", (f"mi:{mid}:~{new}", rid))
        for rid, _, new in rows:
            try:
                with conn.transaction():     # an old row still holds the key (its item is gone): leave this one parked
                    conn.execute(f"UPDATE {table} SET {col}=%s WHERE id=%s", (f"mi:{mid}:{new}", rid))
            except UniqueViolation:
                stats["dropped"] += 1
        stats["moved"] += len(rows)

    # editor corrections and discussion notes are keyed by item_idx
    corr = moved(conn.execute("SELECT id, item_idx FROM source_corrections WHERE meeting_id=%s AND item_idx IS NOT NULL",
                              (mid,)).fetchall(), "item_idx")
    for rid, _, new in corr:
        conn.execute("UPDATE source_corrections SET item_idx=%s WHERE id=%s", (new, rid))
    notes = conn.execute("SELECT item_idx FROM item_notes WHERE meeting_id=%s", (mid,)).fetchall()
    nmoves = [(r["item_idx"], mapping[r["item_idx"]]) for r in notes if mapping.get(r["item_idx"]) not in (None, r["item_idx"])]
    for old, new in nmoves:
        conn.execute("UPDATE item_notes SET item_idx=%s WHERE meeting_id=%s AND item_idx=%s", (-1000 - new, mid, old))
    gone = [new for _, new in nmoves]
    if gone:   # a note already at a target position belongs to an item that moved away or is gone
        conn.execute("DELETE FROM item_notes WHERE meeting_id=%s AND item_idx = ANY(%s)", (mid, gone))
    conn.execute("UPDATE item_notes SET item_idx = -1000 - item_idx WHERE meeting_id=%s AND item_idx <= -1000", (mid,))
    stats["moved"] += len(corr) + len(nmoves)
    return {**stats, "changed": True, "gone": sorted(i for i, j in mapping.items() if j is None)}
