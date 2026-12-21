"""Link posted agendas to topics by rule, before any AI reads them (docs/freshness-and-connections-design.md §8.1-8.2).

A topic page should say "coming up on the Planning Board's agenda" the day the agenda is posted, not the night a
preview is written. Two rules, no AI:

- learned: an earlier preview of this board tied the same agenda wording to a topic ("Neary School Building
  Committee update" -> neary-school-building-project). Recurring items get their link back without a model.
- terms: the line (with the line after it, for items that wrap) names one of the topic's search terms, following
  the same term rules as the sweep (topics.parse_term: exact case in quotes, `+ context | words`), minus its
  exclude terms.

Rows live in `agenda_links` (migration 0050), rebuilt per meeting when the agenda changes. The web shows them as
"on the agenda" (web/src/lib/activity.ts) only while the meeting has no preview and no summary.
"""
from __future__ import annotations

import re
from datetime import date, timedelta

from .topics import alias_map, parse_term, resolve, term_in_text

WINDOW_BACK = 7          # days: recent meetings still waiting for their summary keep their agenda links
WINDOW_AHEAD = 45
MIN_LINE = 12            # characters of a normalized line worth remembering or matching
ROUTINE = re.compile(r"\b(minutes|adjourn|call to order|pledge|public comment|citizens'? comment|executive session|"
                     r"warrants?|bills payable|correspondence|next meeting|announcements?|approval of)\b", re.I)


def norm_line(s: str) -> str:
    """Agenda wording without numbering, times, dates and punctuation: what stays the same from meeting to meeting."""
    s = s.lower()
    s = re.sub(r"^\s*(?:[ivx]+|\d+|[a-z])[.)]\s+", "", s)                     # 1.  a)  iv.
    s = re.sub(r"\b\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?", " ", s)                   # 6:45 pm
    s = re.sub(r"\b(?:\d{1,2}/\d{1,2}(?:/\d{2,4})?|20\d{2}-\d{2}-\d{2})\b", " ", s)
    s = re.sub(r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?(?:\s+20\d{2})?", " ", s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def agenda_lines(body: str) -> list[tuple[int, str]]:
    """(line number, text) for the agenda's lines that could be an item."""
    out = []
    for i, raw in enumerate((body or "").splitlines()):
        t = re.sub(r"\s+", " ", raw).strip()
        if len(norm_line(t)) >= MIN_LINE:
            out.append((i, t))
    return out


def learned_memory(conn, town_slug: str) -> dict[tuple[int, str], str]:
    """(board id, normalized agenda line) -> topic id, from every preview item that names a topic."""
    mem: dict[tuple[int, str], str] = {}
    for r in conn.execute(
            """SELECT m.board_id, it->>'agenda_quote' AS quote, it->>'topic_id' AS topic_id, it->>'kind' AS kind
                 FROM meeting_previews p JOIN meetings m ON m.id=p.meeting_id
                 CROSS JOIN LATERAL jsonb_array_elements(p.preview->'items') it
                WHERE p.town_slug=%s AND coalesce(it->>'topic_id', '') <> ''
                ORDER BY m.meeting_date""", (town_slug,)).fetchall():
        if r["kind"] in ("minutes", "routine"):
            continue
        for line in (r["quote"] or "").splitlines():
            n = norm_line(line)
            if len(n) >= MIN_LINE and not ROUTINE.search(n):
                mem[(r["board_id"], n)] = r["topic_id"]        # newest preview wins
    return mem


def _topics(conn, town_slug: str) -> list[dict]:
    rows = conn.execute(
        """SELECT topic_id, search_terms, exclude_terms FROM topics
            WHERE town_slug=%s AND NOT hidden AND status NOT IN ('closed', 'merged') AND cardinality(search_terms) > 0""",
        (town_slug,)).fetchall()
    out = []
    for r in rows:
        terms = [(x, parse_term(x)) for x in r["search_terms"] if x.strip()]
        excl = [parse_term(x) for x in r["exclude_terms"] if x.strip()]
        out.append({"topic_id": r["topic_id"], "terms": terms, "excl": excl})
    return out


def link_meeting(conn, town_slug: str, meeting_id: int, *, memory: dict | None = None, topics: list[dict] | None = None,
                 aliases: dict | None = None, force: bool = False) -> int | None:
    """Rebuild one meeting's agenda links. Returns the number of links, or None when the agenda is unchanged."""
    doc = conn.execute(
        """SELECT d.id, d.body, d.content_hash, m.board_id FROM documents d JOIN meetings m ON m.id=d.meeting_id
            WHERE d.meeting_id=%s AND d.kind='agenda' AND coalesce(length(d.body), 0) > 40
            ORDER BY coalesce(d.published_at, d.fetched_at) DESC, d.id DESC LIMIT 1""", (meeting_id,)).fetchone()
    if doc is None:
        conn.execute("DELETE FROM agenda_links WHERE meeting_id=%s", (meeting_id,))
        return 0
    h = f"{doc['id']}:{doc['content_hash']}"
    if not force and conn.execute("SELECT 1 FROM agenda_links WHERE meeting_id=%s AND agenda_hash=%s LIMIT 1",
                                  (meeting_id, h)).fetchone():
        return None
    memory = learned_memory(conn, town_slug) if memory is None else memory
    topics = _topics(conn, town_slug) if topics is None else topics
    aliases = alias_map(conn, town_slug) if aliases is None else aliases
    conn.execute("DELETE FROM agenda_links WHERE meeting_id=%s", (meeting_id,))
    lines = agenda_lines(doc["body"])
    rows: dict[tuple[int, str], tuple] = {}
    for k, (no, text) in enumerate(lines):
        n = norm_line(text)
        if ROUTINE.search(n):
            continue
        if (tid := memory.get((doc["board_id"], n))):
            rows[(no, resolve(aliases, tid))] = (no, text, resolve(aliases, tid), "learned", None)
        window = text + (" " + lines[k + 1][1] if k + 1 < len(lines) else "")
        low = window.lower()
        for t in topics:
            if (no, t["topic_id"]) in rows or any(term_in_text(x, window, low) for x in t["excl"]):
                continue
            hit = next((raw for raw, term in t["terms"] if term_in_text(term, text, text.lower())
                        and (not term.context or term_in_text(term, window, low))), None)
            if hit:
                rows[(no, t["topic_id"])] = (no, text, t["topic_id"], "terms", hit)
    for no, text, tid, via, term in rows.values():
        conn.execute(
            """INSERT INTO agenda_links (town_slug, meeting_id, document_id, line_no, line, topic_id, via, term, agenda_hash)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
            (town_slug, meeting_id, doc["id"], no, text[:400], tid, via, term, h))
    return len(rows)     # an agenda with no links is simply read again next night: rules only, no cost


def link_agendas(conn, town_slug: str, *, today: date | None = None, force: bool = False) -> dict:
    """Agenda links for meetings from a week ago to six weeks ahead that have an agenda and no summary yet."""
    today = today or date.today()
    ids = [r["id"] for r in conn.execute(
        """SELECT m.id FROM meetings m
            WHERE m.town_slug=%s AND m.meeting_date BETWEEN %s AND %s AND m.status <> 'canceled'
              AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)
              AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind='agenda')""",
        (town_slug, today - timedelta(days=WINDOW_BACK), today + timedelta(days=WINDOW_AHEAD))).fetchall()]
    memory, topics, aliases = learned_memory(conn, town_slug), _topics(conn, town_slug), alias_map(conn, town_slug)
    out = {"meetings": len(ids), "relinked": 0, "links": 0, "learned": 0}
    for mid in ids:
        n = link_meeting(conn, town_slug, mid, memory=memory, topics=topics, aliases=aliases, force=force)
        if n is not None:
            out["relinked"] += 1
            out["links"] += n
    # meetings that got their summary, or left the window, keep no provisional links
    conn.execute("""DELETE FROM agenda_links a WHERE a.town_slug=%s AND (a.meeting_id <> ALL(%s)
                      OR EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=a.meeting_id))""", (town_slug, ids))
    out["learned"] = conn.execute("SELECT count(*) AS n FROM agenda_links WHERE town_slug=%s AND via='learned'",
                                  (town_slug,)).fetchone()["n"]
    conn.commit()
    return out
