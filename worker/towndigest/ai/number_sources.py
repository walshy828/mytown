"""Where each key number on a topic page comes from.

A key number is only useful if a reader can check it. For every number in `topics.data.key_numbers` this finds, from
the topic's own accepted evidence, the place that prints it and stores that as `source`:

  {"kind": "meeting", "meeting_id": 4, "item": 1, "label": "Select Board, Nov 17: Police and dispatch budgets",
   "date": "2026-11-17", "doc": {"document_id": 1630, "page": 12, "title": "..."} | null}
  {"kind": "document", "document_id": 1630, "page": 12, "label": "FY28 budget book", "date": "2026-11-04"}

The web app turns that into links that open the meeting item or the document page with the figure highlighted
(`?n=<value>`). The match is deterministic (no model): the same test the dossier validator uses, so a number that
passed validation is findable here. Several places may print the same figure; the one on the number's `as_of` date
wins, then document pages over meeting summaries, then the newest.

    towndigest topics sources --town X [--topic ID]     fill in sources for numbers that have none, or whose source no longer prints them
"""
from __future__ import annotations

import re
from datetime import date, datetime

from psycopg.types.json import Jsonb

from .cards import split_pages

PACKET_KINDS = ("packet", "agenda", "minutes", "report")


_TOKEN = re.compile(r"\$?\d(?:[\d,.]*\d)?(?:\s?(?:billion|million|thousand|k|m)\b)?", re.I)
_PARTS = re.compile(r"^\$?(\d[\d,.]*)\s?(billion|million|thousand|k|m)?$", re.I)
_SCALE = {"billion": 1e9, "million": 1e6, "thousand": 1e3, "k": 1e3, "m": 1e6}


def _token_is(tok: str, v: float) -> bool:
    """Does one printed number (`$1,400,000`, `$1.4 million`, `156,000.00`, OCR's `2.498.035`) equal v?
    Whole tokens only: the loose substring test in cards.number_in_quote would match 156000 inside a longer figure.
    Keep in step with `matches` in web/src/lib/highlight.tsx."""
    m = _PARTS.match(tok)
    if not m:
        return False
    num, unit = m.groups()
    try:
        x = float(num.replace(",", ""))
    except ValueError:
        x = None
    if unit:
        scale = _SCALE[unit.lower()]
        return x is not None and abs(x * scale - v) <= scale * 0.006
    if x is not None and abs(x - v) < (0.5 if v >= 100 else 0.005):
        return True
    return v >= 1000 and v == int(v) and re.sub(r"[,.]", "", num) == str(int(v))


def printed(value: float, unit: str | None, text: str) -> bool:
    """Is this number printed in the text (as a whole figure)?"""
    v = abs(float(value))
    return bool(text) and any(_token_is(t.group(0), v) for t in _TOKEN.finditer(text))


_WORD = re.compile(r"[a-z]{4,}")
# Words that stand beside numbers everywhere: dates, and the town's own name for itself.
_VAGUE = {w[:5] for w in "january february march april june july august september october november december town".split()}
_NOT_A_COUNT = re.compile(r"\s?%|(?:st|nd|rd|th)\b")      # 5%, October 5th
_VOTE = re.compile(r"\b(\d+)-\s*(\d+)(-\s*\d+)?\b")        # 5-0-0, 5-0; but 24-26 is a range
NEAR_WORDS = 3      # words either side of a small count that may name what it counts


def _is_count(text: str, t: re.Match) -> bool:
    return not _NOT_A_COUNT.match(text, t.end()) and not any(
        v.start() <= t.start() < v.end() and (v[3] or int(v[2]) < int(v[1])) for v in _VOTE.finditer(text, max(0, t.start() - 12), t.end() + 12))


def _on_page(kn: dict, text: str, doc_title: str | None) -> bool:
    """Does this page print the figure as this figure? Dollars, percents and large numbers speak for themselves. A small
    count (24 boards) is also a page number, a date and a tally of something else, so a word of its label has to stand
    next to it; words of the document's own title don't count (they are in its running footer)."""
    value, unit = abs(float(kn["value"])), kn.get("unit")
    if unit in ("usd", "pct", "usd_per_1000") or value >= 1000:
        return printed(value, unit, text)
    stems = {w[:5] for w in _WORD.findall((kn.get("label") or "").lower())}
    stems -= {w[:5] for w in _WORD.findall((doc_title or "").lower())} | _VAGUE
    for t in _TOKEN.finditer(text or ""):
        if _token_is(t.group(0), value) and _is_count(text, t):
            around = text[:t.start()].split()[-NEAR_WORDS:] + text[t.end():].split()[:NEAR_WORDS]
            if stems & {w[:5] for w in _WORD.findall(" ".join(around).lower())}:
                return True
    return False


def _item_text(it: dict) -> str:
    parts = [it.get("title"), it.get("summary"), (it.get("decision") or {}).get("outcome"),
             (it.get("decision") or {}).get("next_step"), (it.get("tax_impact") or {}).get("note"),
             *(it.get("risks") or []), *(it.get("opportunities") or [])]
    return " ".join(p for p in parts if p)


def _in_item(kn: dict, text: str) -> bool:
    """Does the meeting item state the figure? For a count, not when the number there is a percent, a date or a vote."""
    value, unit = abs(float(kn["value"])), kn.get("unit")
    if unit != "count":
        return printed(value, unit, text)
    return any(_token_is(t.group(0), value) and _is_count(text, t) for t in _TOKEN.finditer(text or ""))


def _amount_hit(it: dict, value: float, unit: str | None) -> bool:
    return unit == "usd" and any(abs(float(a.get("amount_usd") or 0) - value) < 0.5 for a in it.get("amounts") or [])


def _day(s: str | None) -> date | None:
    try:
        return datetime.strptime((s or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def _date_bonus(event: str | None, as_of: str | None) -> int:
    a, e = _day(as_of), _day(event)
    if not a or not e:
        return 0
    gap = abs((a - e).days)
    return 3 if gap == 0 else 1 if gap <= 14 else 0


def _short_date(d: str | None) -> str:
    x = _day(d)
    return f"{x:%b} {x.day}" if x else ""


def _doc_page(conn, document_id: int, kn: dict) -> tuple[int, str, str] | None:
    """The first page of a document that prints the number: (page, document title, document date)."""
    d = conn.execute("SELECT title, body, to_char(published_at,'YYYY-MM-DD') AS day FROM documents WHERE id=%s",
                     (document_id,)).fetchone()
    if not d or not d["body"]:
        return None
    for n, text in sorted(split_pages(d["body"]).items()):
        if _on_page(kn, text, d["title"]):
            return n, d["title"] or "Document", d["day"] or ""
    return None


def find_source(conn, town_slug: str, topic_id: str, kn: dict, cache: dict | None = None) -> dict | None:
    value, unit, as_of = float(kn["value"]), kn.get("unit"), kn.get("as_of")
    cache = cache if cache is not None else {}
    mentions = cache.get(("mentions", topic_id))
    if mentions is None:
        mentions = cache[("mentions", topic_id)] = conn.execute(
            """SELECT m.ref, m.source, m.meeting_id, m.document_id, m.page, to_char(m.event_date,'YYYY-MM-DD') AS day
                 FROM topic_mentions m WHERE m.town_slug=%s AND m.topic_id=%s AND m.status='accepted'""",
            (town_slug, topic_id)).fetchall()
    best: tuple[int, str, dict] | None = None
    for m in mentions:
        cand, score = None, 0
        if m["source"] == "meeting_item" and m["meeting_id"]:
            mid, idx = (int(x) for x in m["ref"].split(":")[1:3])
            row = cache.get(("meeting", mid))
            if row is None:
                row = cache[("meeting", mid)] = conn.execute(
                    """SELECT s.summary, b.name AS board, to_char(mt.meeting_date,'YYYY-MM-DD') AS day
                         FROM meeting_summaries s JOIN meetings mt ON mt.id=s.meeting_id JOIN boards b ON b.id=mt.board_id
                        WHERE s.meeting_id=%s""", (mid,)).fetchone() or {}
            items = (row.get("summary") or {}).get("items") or []
            it = items[idx] if idx < len(items) else None
            if it and it.get("editor_removed"):
                it = None
            if it and _amount_hit(it, value, unit):
                score = 3
            elif it and _in_item(kn, _item_text(it)):
                score = 1
            if score:
                cand = {"kind": "meeting", "meeting_id": mid, "item": idx, "date": row["day"],
                        "label": f"{row['board']}, {_short_date(row['day'])}: {it.get('title') or 'meeting item'}"}
        elif m["document_id"] and m["page"]:
            doc = cache.get(("doc", m["document_id"]))
            if doc is None:
                doc = cache[("doc", m["document_id"])] = conn.execute(
                    "SELECT title, body FROM documents WHERE id=%s", (m["document_id"],)).fetchone() or {}
            if _on_page(kn, split_pages(doc.get("body") or "").get(m["page"], ""), doc.get("title")):
                score = 4
                cand = {"kind": "document", "document_id": m["document_id"], "page": m["page"], "date": m["day"],
                        "label": doc.get("title") or "Document"}
        if cand:
            score += _date_bonus(cand.get("date"), as_of)
            key = (score, cand.get("date") or "")
            if not best or key > (best[0], best[1]):
                best = (score, cand.get("date") or "", cand)
    if not best:
        return None
    src = best[2]
    if src["kind"] == "meeting":
        # The same figure on a page of that meeting's packet or agenda: the document to check it against.
        docs = conn.execute(
            """SELECT id FROM documents WHERE meeting_id=%s AND kind = ANY(%s) AND body IS NOT NULL
                ORDER BY (kind='packet') DESC, id""", (src["meeting_id"], list(PACKET_KINDS))).fetchall()
        for d in docs:
            if hit := _doc_page(conn, d["id"], kn):
                src["doc"] = {"document_id": d["id"], "page": hit[0], "title": hit[1]}
                break
    return src


def attach_sources(conn, town_slug: str, topic_id: str, data: dict, *, force: bool = False) -> int:
    """Set `source` on each key number in a topic's data dict (in place). Returns how many now have one."""
    cache: dict = {}
    n = 0
    for kn in data.get("key_numbers") or []:
        if force or not kn.get("source"):
            kn["source"] = find_source(conn, town_slug, topic_id, kn, cache)
        n += bool(kn.get("source"))
    return n


def still_there(conn, kn: dict, cache: dict) -> bool:
    """Does the stored source still print the figure? A re-summary can drop it from the meeting item it pointed at."""
    s, value, unit = kn["source"], float(kn["value"]), kn.get("unit")
    if s["kind"] == "document":
        key = ("pages", s["document_id"])
        if key not in cache:
            d = conn.execute("SELECT body FROM documents WHERE id=%s", (s["document_id"],)).fetchone()
            cache[key] = split_pages((d or {}).get("body") or "")
        return printed(value, unit, cache[key].get(s.get("page"), ""))
    key = ("items", s["meeting_id"])
    if key not in cache:
        m = conn.execute("SELECT summary FROM meeting_summaries WHERE meeting_id=%s", (s["meeting_id"],)).fetchone()
        cache[key] = ((m or {}).get("summary") or {}).get("items") or []
    items, i = cache[key], s.get("item")
    return i is not None and i < len(items) and (_amount_hit(items[i], value, unit) or printed(value, unit, _item_text(items[i])))


def backfill(conn, town_slug: str, topic_ids: list[str] | None = None, *, force: bool = False) -> dict:
    """Fill in sources on the stored topic pages. Leaves the dossier date and everything else alone."""
    from .. import headline_figures     # it imports this module

    kept = headline_figures.read(town_slug)
    where, args = ["town_slug=%s", "data ? 'key_numbers'"], [town_slug]
    if topic_ids:
        where.append("topic_id = ANY(%s)")
        args.append(topic_ids)
    rows = conn.execute(f"SELECT topic_id, data FROM topics WHERE {' AND '.join(where)} ORDER BY topic_id", args).fetchall()
    out: dict[str, str] = {}
    cache: dict = {}
    for r in rows:
        data = r["data"]
        total = len(data.get("key_numbers") or [])
        if not total:
            continue
        for kn in data["key_numbers"]:
            if kn.get("source") and not still_there(conn, kn, cache):
                kn["source"] = None         # look it up again below
        attach_sources(conn, town_slug, r["topic_id"], data, force=force)
        headline_figures.apply(conn, town_slug, r["topic_id"], data, kept)   # hand-kept sources win over the lookup
        found = sum(bool(k.get("source")) for k in data["key_numbers"])
        conn.execute("UPDATE topics SET data=%s WHERE town_slug=%s AND topic_id=%s", (Jsonb(data), town_slug, r["topic_id"]))
        out[r["topic_id"]] = f"{found}/{total}"
    conn.commit()
    return out
