"""Editor curation of topic pages: remove and hide (docs/admin-curation-design.md).

AI passes rewrite topic pages; these records are the editor's decisions, kept apart so a re-run can't undo them.

  remove  not shown; not given to the AI as evidence; the topic writer may not restate it (validator + import filter)
  hide    not shown; the AI still sees and uses it

Targets and how they are found again after the writer rewrites the page:

  key_number  '<unit>:<figure>'          the figure, not its label (labels get reworded)
  timeline    '<date>:<meeting id|->'    plus the removed wording; a new entry on the same date and meeting that says
                                         much the same thing (word overlap >= SIMILAR) counts as the same event
  document    documents.id as text       the "What to read" shelf: pin (first on the shelf, in pin order) or hide (off the
                                         shelf). Not remove: a wrong passage is a mention; the document stays what it is.
  mention     topic_mentions.ref         remove also marks the mention rejected by 'human', so no sync or sweep
                                         brings it back and it stops counting toward the score

Removed or hidden dollar figures are also set aside for the "biggest figure" (topics.usd_ignore 'figure:<n>'), which
rank.py and web/src/lib/priority.ts both honour. The timeline matcher has a twin in web/src/lib/curation.ts.
"""
from __future__ import annotations

import math
import re

from psycopg.types.json import Jsonb

from .topics import alias_map, resolve

KINDS = ("key_number", "timeline", "mention", "document")
ACTIONS = ("remove", "hide", "pin")
SIMILAR = 0.4

_STOP = frozenset("the and for with that this from was were are has have had its into onto over under about after "
                  "before their there then than will would could should been being also not but per via".split())


def figure(value: float) -> str:
    """A dollar/number figure as a stable string: 4200000.0 -> '4200000', 12.5 -> '12.5' (same as lib/curation.ts)."""
    v = math.floor(float(value) * 100 + 0.5) / 100   # same arithmetic as JavaScript's Math.round(v * 100) / 100
    return str(int(v)) if v == int(v) else f"{v:.2f}".rstrip("0")


def figure_key(unit: str, value: float) -> str:
    return f"{unit}:{figure(value)}"


def usd_ignore_key(value: float) -> str:
    return f"figure:{figure(value)}"


def event_key(date: str, meeting_id: int | None) -> str:
    return f"{date}:{meeting_id if meeting_id is not None else '-'}"


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(w) >= 3 and w not in _STOP}


def similar(a: str, b: str) -> float:
    wa, wb = _words(a), _words(b)
    return len(wa & wb) / len(wa | wb) if wa and wb else 0.0


def event_matches(date: str, meeting_id: int | None, entry: str, removed: list[dict]) -> bool:
    """Is this timeline entry one the editor removed? Same date and meeting, and close enough in wording."""
    k = event_key(date, meeting_id)
    return any(r["key"] == k and (not r.get("entry") or similar(entry, r["entry"]) >= SIMILAR) for r in removed)


# ---------------- reading ----------------

def live(conn, town_slug: str, topic_id: str | None = None) -> list[dict]:
    where, args = ["town_slug=%s", "revoked_at IS NULL"], [town_slug]
    if topic_id:
        where.append("topic_id=%s")
        args.append(topic_id)
    return conn.execute(
        f"""SELECT id, topic_id, target_kind, target_key, action, label, payload, reason, author, created_at
              FROM curations WHERE {' AND '.join(where)} ORDER BY created_at DESC""", args).fetchall()


def removed(conn, town_slug: str, topic_id: str) -> dict:
    """What the topic writer must not restate: {"figures": [{key, unit, value, label}], "events": [{key, date,
    meeting_id, entry}]}. Hidden items are not listed (the writer may use them)."""
    out: dict[str, list] = {"figures": [], "events": []}
    for c in live(conn, town_slug, topic_id):
        if c["action"] != "remove":
            continue
        p = c["payload"] or {}
        if c["target_kind"] == "key_number":
            unit, _, val = c["target_key"].partition(":")
            out["figures"].append({"key": c["target_key"], "unit": unit, "value": float(val), "label": c["label"]})
        elif c["target_kind"] == "timeline":
            d, _, mid = c["target_key"].partition(":")
            out["events"].append({"key": c["target_key"], "date": d, "meeting_id": None if mid == "-" else int(mid),
                                  "entry": p.get("entry") or c["label"] or ""})
    return out


def headline_pins(conn, town_slug: str) -> dict[str, str]:
    """{topic_id: figure key} for each topic whose editor pinned a dollar figure as its headline number."""
    return {r["topic_id"]: r["target_key"] for r in conn.execute(
        """SELECT topic_id, target_key FROM curations WHERE town_slug=%s AND target_kind='key_number' AND action='pin'
              AND revoked_at IS NULL""", (town_slug,)).fetchall()}


def documents(conn, town_slug: str, topic_id: str) -> dict:
    """The shelf's decisions for one topic: {"pinned": [document ids, oldest pin first], "hidden": [document ids]}."""
    out: dict[str, list[int]] = {"pinned": [], "hidden": []}
    for c in reversed(live(conn, town_slug, topic_id)):   # live() is newest first
        if c["target_kind"] == "document":
            out["pinned" if c["action"] == "pin" else "hidden"].append(int(c["target_key"]))
    return out


def strip_removed(data: dict, rm: dict) -> tuple[dict, int]:
    """The page data without removed key numbers (for the writer's CURRENT PAGE and as an import backstop)."""
    keys = {f["key"] for f in rm["figures"]}
    kn = data.get("key_numbers") or []
    kept = [k for k in kn if figure_key(k.get("unit") or "", k.get("value") or 0) not in keys]
    return ({**data, "key_numbers": kept} if "key_numbers" in data else data), len(kn) - len(kept)


# ---------------- writing ----------------

def _topic(conn, town_slug: str, topic_id: str) -> str:
    tid = resolve(alias_map(conn, town_slug), topic_id)
    if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, tid)).fetchone():
        raise ValueError(f"no topic {topic_id}")
    return tid


def _set_usd_ignore(conn, town_slug: str, topic_id: str, key: str, on: bool) -> None:
    conn.execute(
        f"""UPDATE topics SET usd_ignore = {"array_append(usd_ignore, %s)" if on else "array_remove(usd_ignore, %s)"}
             WHERE town_slug=%s AND topic_id=%s {"AND NOT (%s = ANY(usd_ignore))" if on else ""}""",
        (key, town_slug, topic_id, key) if on else (key, town_slug, topic_id))


def curate(conn, town_slug: str, data: dict, *, author: str) -> dict:
    """Record one remove/hide/pin. data: topic_id, target_kind, action, reason, and per kind:
    key_number {unit, value, label}; timeline {date, meeting_id, entry}; mention {ref}; document {document_id, label}
    (pin or hide only).
    Replaces a live decision on the same target (hide -> remove, or back)."""
    kind, action = data.get("target_kind"), data.get("action")
    if kind not in KINDS or action not in ACTIONS:
        raise ValueError(f"target_kind must be one of {KINDS} and action one of {ACTIONS}")
    if (action == "pin" and kind not in ("document", "key_number")) or (kind == "document" and action == "remove"):
        raise ValueError("a document can be pinned or hidden; a dollar figure can be pinned as the topic's headline number")
    if action == "pin" and kind == "key_number" and data.get("unit") != "usd":
        raise ValueError("only a dollar figure can be pinned as the headline number")
    if not author.strip():
        raise ValueError("author is required")
    tid = _topic(conn, town_slug, str(data.get("topic_id") or ""))
    reason = (data.get("reason") or "").strip()[:300] or None
    if action == "remove" and not reason:
        raise ValueError("say why it's removed (one line)")
    payload: dict = {}
    if kind == "key_number":
        unit, value = str(data.get("unit") or ""), data.get("value")
        if not unit or value is None:
            raise ValueError("a key number needs unit and value")
        key, label = figure_key(unit, float(value)), (data.get("label") or "")[:200]
        payload = {"value": float(value), "unit": unit}
    elif kind == "timeline":
        d = str(data.get("date") or "")
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
            raise ValueError("a timeline entry needs date YYYY-MM-DD")
        mid = data.get("meeting_id")
        key, label = event_key(d, int(mid) if mid not in (None, "") else None), (data.get("entry") or "")[:500]
        payload = {"entry": label}
    elif kind == "document":
        try:
            doc_id = int(data.get("document_id"))
        except (TypeError, ValueError):
            raise ValueError("a document needs document_id") from None
        d = conn.execute("SELECT title FROM documents WHERE id=%s", (doc_id,)).fetchone()
        if d is None:
            raise ValueError(f"no document {doc_id}")
        key, label = str(doc_id), (data.get("label") or d["title"] or f"Document {doc_id}")[:300]
    else:
        key = str(data.get("ref") or "")
        m = conn.execute("SELECT status, found_by, title FROM topic_mentions WHERE town_slug=%s AND ref=%s AND topic_id=%s",
                         (town_slug, key, tid)).fetchone()
        if m is None:
            raise ValueError(f"no evidence {key} on {tid}")
        label = (data.get("label") or m["title"] or key)[:300]
        payload = {"was": {"status": m["status"], "found_by": m["found_by"]}}

    if kind == "key_number" and action == "pin":   # one headline number per topic: a new pin replaces the old one
        for old in conn.execute("""SELECT id FROM curations WHERE town_slug=%s AND topic_id=%s AND target_kind='key_number'
                                     AND action='pin' AND revoked_at IS NULL""", (town_slug, tid)).fetchall():
            revoke(conn, town_slug, old["id"], by=author, commit=False)
    # A timeline key is only date and meeting, which several entries share: the wording tells them apart.
    prev = conn.execute(
        """SELECT id FROM curations WHERE town_slug=%s AND topic_id=%s AND target_kind=%s AND target_key=%s
             AND (target_kind <> 'timeline' OR coalesce(payload->>'entry', '') = %s) AND revoked_at IS NULL""",
        (town_slug, tid, kind, key, payload.get("entry", ""))).fetchone()
    if prev:
        revoke(conn, town_slug, prev["id"], by=author, commit=False)
        if kind == "mention":  # the mention is back to what it was; remember that state, not the interim one
            m = conn.execute("SELECT status, found_by FROM topic_mentions WHERE town_slug=%s AND ref=%s",
                             (town_slug, key)).fetchone()
            payload = {"was": {"status": m["status"], "found_by": m["found_by"]}}

    row = conn.execute(
        """INSERT INTO curations (town_slug, topic_id, target_kind, target_key, action, label, payload, reason, author)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (town_slug, tid, kind, key, action, label, Jsonb(payload), reason, author)).fetchone()
    if kind == "mention" and action == "remove":
        conn.execute("""UPDATE topic_mentions SET status='rejected', found_by='human'
                         WHERE town_slug=%s AND ref=%s""", (town_slug, key))
    if kind == "key_number" and payload["unit"] == "usd" and action != "pin":
        _set_usd_ignore(conn, town_slug, tid, usd_ignore_key(payload["value"]), True)
    conn.commit()
    return {"id": row["id"], "topic_id": tid, "target_kind": kind, "target_key": key, "action": action}


def revoke(conn, town_slug: str, curation_id: int, *, by: str, commit: bool = True) -> dict:
    """Undo a decision: the item shows again (and a removed mention counts again, as it did before)."""
    c = conn.execute(
        """UPDATE curations SET revoked_at=now(), revoked_by=%s
            WHERE town_slug=%s AND id=%s AND revoked_at IS NULL
        RETURNING topic_id, target_kind, target_key, action, payload""", (by, town_slug, curation_id)).fetchone()
    if c is None:
        raise ValueError(f"no live curation {curation_id}")
    p = c["payload"] or {}
    if c["target_kind"] == "mention" and c["action"] == "remove":
        was = p.get("was") or {"status": "accepted", "found_by": "human"}
        conn.execute("UPDATE topic_mentions SET status=%s, found_by=%s WHERE town_slug=%s AND ref=%s",
                     (was["status"], was["found_by"], town_slug, c["target_key"]))
    if c["target_kind"] == "key_number" and p.get("unit") == "usd" and c["action"] != "pin":
        _set_usd_ignore(conn, town_slug, c["topic_id"], usd_ignore_key(p["value"]), False)
    if commit:
        conn.commit()
    return {"revoked": curation_id, "topic_id": c["topic_id"]}
