"""Links the record states outright, found by rules (docs/freshness-and-connections-design.md §8.3-8.6). No AI.

From every meeting-summary item (title, summary, decision) and every upcoming agenda line:

- referral: the body an item's decision goes to (`decided_by_body`, or "refer to / recommend to / sent to the ..."),
  resolved to a board file (name, roster names, the boards table's names and aliases; longest name wins, so
  "Regional School Committee" is not the "School Committee") or Town Meeting. A board's own name is not a referral.
- address: street addresses (projects.ADDR, normalized as projects.norm_address). An address in a topic's search
  terms ties the link to that topic. One named at VENUE_BOARDS+ boards is where they meet, and is left out.
- article: "Article 12" tied to the Town Meeting it is for: the meeting itself when held on a session date, else the
  next Town Meeting within 200 days (warrant articles are discussed in the months before).
- case: permit, case and file numbers ("ZBA Case #2025-04", "DEP File 303-1234", "SP-23-1").

Rows go to `entity_links` (migration 0054), rebuilt in full each night (enrich step `links`); pages read the `links`
view: board pages ("Sent here by" / "Sends on to"), topic pages (other meetings that share an address, article or case
number with the topic's items but aren't tagged to it).

The same run rebuilds `board_mentions` (board_mentions.py): every sentence where one board's meeting names another.
"""
from __future__ import annotations

import re
from datetime import timedelta
from pathlib import Path

from .projects import ADDR, norm_address
from .topics import parse_term, term_in_text

TOWN_MEETING = "town-meeting"
REFER = re.compile(r"\b(?:refer(?:red|s|ring)?|recommend(?:ed|s|ation)?|sen[dt]|forward(?:ed|s)?|go(?:es)?)"
                   r"(?:\s+[\w'’.-]+){0,10}?\s+(?:back\s+)?to\s+(?:the\s+)?([A-Z][\w&'’-]*(?:\s+(?:of\s+|and\s+|&\s+)?[A-Z][\w&'’-]*){0,6})")
ARTICLE = re.compile(r"\bArticles?\s+(\d{1,2})(?:\s*(?:,|and|&)\s*(\d{1,2}))*\b")
CASE = re.compile(
    r"\b(?:(ZBA|SP|ANR|NOI|RDA|DEP|PB|ConCom)\s*(?:Case|File|Petition|Application)?\s*(?:No\.?|Number|#)?\s*"
    r"(\d{2,4}[-–]\d{1,4}(?:[-–]\d{1,4})?)"
    r"|(?:Case|File|Petition)\s*(?:No\.?|Number|#)\s*([A-Z]{0,4}-?\d{2,4}[-–]\d{1,4}))", re.I)
ARTICLE_WINDOW = timedelta(days=200)
VENUE_BOARDS = 6           # an address at this many boards is a meeting place


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", (s or "").lower().replace("&", " and "))).strip()


def body_names(conn, town_slug: str, towns_dir: Path) -> list[tuple[str, str]]:
    """(normalized name, board file slug or 'town-meeting'), longest first."""
    from .board_profiles import load_all

    names: dict[str, str] = {}
    files = load_all(towns_dir, town_slug)
    by_meeting = {m: b["slug"] for b in files for m in b.get("meeting_boards") or []}
    for b in files:
        for n in [b.get("name"), *(b.get("roster_names") or [])]:
            if n:
                names[_norm(n)] = b["slug"]
    for r in conn.execute("SELECT slug, name, aliases FROM boards WHERE town_slug=%s", (town_slug,)).fetchall():
        if r["slug"] in by_meeting:
            for n in [r["name"], *(r["aliases"] or [])]:
                if n and _norm(n) not in names:
                    names[_norm(n)] = by_meeting[r["slug"]]
    for n in ("town meeting", "annual town meeting", "special town meeting", "fall town meeting"):
        names[n] = TOWN_MEETING
    names.setdefault("capital improvement and planning committee", "cipc")
    names.setdefault("golf committee", "golf-course-committee")
    return sorted(((n, s) for n, s in names.items() if len(n) >= 4), key=lambda x: -len(x[0]))


def resolve_bodies(text: str, names: list[tuple[str, str]]) -> list[str]:
    """Board slugs named in a phrase, longest names first, each once ("Planning Board, then Town Meeting" -> both)."""
    hay = f" {_norm(text)} "
    out: list[str] = []
    for n, slug in names:
        if f" {n} " in hay:
            hay = hay.replace(f" {n} ", " | ")
            if slug not in out:
                out.append(slug)
    return out


def case_keys(text: str) -> list[tuple[str, str]]:
    out = []
    for m in CASE.finditer(text or ""):
        if m.group(2):
            key = f"{m.group(1).upper()} {re.sub('[–]', '-', m.group(2))}"
        else:
            key = re.sub("[–]", "-", m.group(3)).upper()
        out.append((key, m.group(0)))
    return out


def addresses(text: str) -> list[tuple[str, str]]:
    return [(norm_address(m.group(1), m.group(2), m.group(3)), m.group(0)) for m in ADDR.finditer(text or "")]


def _tm_for(meetings: list[dict], when) -> str | None:
    for tm in meetings:
        if when in (tm["session_dates"] or []) or when == tm["meeting_date"]:
            return tm["tm_key"]
    ahead = [tm for tm in meetings if when < tm["meeting_date"] <= when + ARTICLE_WINDOW]
    return ahead[0]["tm_key"] if ahead else None


def build(conn, town_slug: str, towns_dir: Path) -> dict:
    """Rebuild entity_links for the town. Returns counts per kind."""
    from .agenda_links import agenda_lines

    from .board_profiles import load_all

    names = body_names(conn, town_slug, towns_dir)
    board_files = {m: b["slug"] for b in load_all(towns_dir, town_slug) for m in b.get("meeting_boards") or []}
    tms = conn.execute("SELECT tm_key, meeting_date, session_dates FROM town_meetings WHERE town_slug=%s ORDER BY meeting_date",
                       (town_slug,)).fetchall()
    topics = [(r["topic_id"], [parse_term(x) for x in r["search_terms"] if x.strip()]) for r in conn.execute(
        """SELECT topic_id, search_terms FROM topics WHERE town_slug=%s AND NOT hidden AND status <> 'merged'
             AND cardinality(search_terms) > 0""", (town_slug,)).fetchall()]
    addr_topic: dict[str, str | None] = {}

    def topic_for(addr: str) -> str | None:
        if addr not in addr_topic:
            addr_topic[addr] = next((tid for tid, terms in topics for t in terms
                                     if re.match(r"^\d", t.phrase) and term_in_text(t, addr)), None)
        return addr_topic[addr]

    rows: list[tuple] = []

    def scan(mid, idx, line_no, board_file, when, text, decided_by=None):
        if decided_by is not None or idx is not None:
            targets = resolve_bodies(decided_by or "", names)
            for m in REFER.finditer(text):
                targets += [s for s in resolve_bodies(m.group(1), names) if s not in targets]
            for s in targets:
                if s != board_file:
                    rows.append(("referral", s, s, mid, idx, line_no, board_file, None, when, (decided_by or text)[:300]))
        for key, raw in addresses(text):
            rows.append(("address", key, key, mid, idx, line_no, board_file, topic_for(key), when, raw))
        for m in ARTICLE.finditer(text):
            tm = _tm_for(tms, when)
            if tm:
                for num in re.findall(r"\d{1,2}", m.group(0)):
                    rows.append(("article", f"{tm}:{int(num)}", f"Article {int(num)}", mid, idx, line_no, board_file, None, when, m.group(0)))
        for key, raw in case_keys(text):
            rows.append(("case", key, key, mid, idx, line_no, board_file, None, when, raw))

    def file_slug(meeting_board: str) -> str:
        """meetings' board slug -> its board file (golf-committee -> golf-course-committee)."""
        return board_files.get(meeting_board, meeting_board)

    for r in conn.execute(
            """SELECT s.meeting_id, m.meeting_date, b.slug AS board, x.it, (x.n - 1)::int AS idx
                 FROM meeting_summaries s JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id
                 CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
                WHERE s.town_slug=%s AND x.it->'editor_removed' IS NULL""", (town_slug,)).fetchall():
        it, d = r["it"], r["it"].get("decision") or {}
        text = " ".join(str(x) for x in (it.get("title"), it.get("summary"), d.get("outcome"), d.get("next_step")) if x)
        scan(r["meeting_id"], r["idx"], None, file_slug(r["board"]), r["meeting_date"], text, d.get("decided_by_body") or "")
    for r in conn.execute(
            """SELECT DISTINCT ON (m.id) m.id, m.meeting_date, b.slug AS board, d.body FROM meetings m
                 JOIN boards b ON b.id=m.board_id JOIN documents d ON d.meeting_id=m.id AND d.kind='agenda'
                WHERE m.town_slug=%s AND m.meeting_date >= current_date - 7 AND m.status <> 'canceled'
                  AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)
                ORDER BY m.id, coalesce(d.published_at, d.fetched_at) DESC""", (town_slug,)).fetchall():
        for no, line in agenda_lines(r["body"]):
            scan(r["id"], None, no, file_slug(r["board"]), r["meeting_date"], line)

    # an address named at many boards is where they meet (17 Common Street, the Town House), not a matter
    boards_at: dict[str, set] = {}
    for row in rows:
        if row[0] == "address":
            boards_at.setdefault(row[1], set()).add(row[6])
    venues = {k for k, v in boards_at.items() if len(v) >= VENUE_BOARDS}
    rows = [row for row in rows if not (row[0] == "address" and row[1] in venues)]
    conn.execute("DELETE FROM entity_links WHERE town_slug=%s", (town_slug,))
    seen = set()
    with conn.cursor() as cur:
        uniq = []
        for row in rows:
            k = row[:2] + row[3:6]
            if k not in seen:
                seen.add(k)
                uniq.append((town_slug, *row))
        cur.executemany(
            """INSERT INTO entity_links (town_slug, kind, key, label, meeting_id, item_idx, line_no, board_slug, topic_id,
                                         event_date, quote) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""", uniq)
    from . import board_mentions
    mentions = board_mentions.build(conn, town_slug, names, file_slug)
    conn.commit()
    counts: dict[str, int] = {}
    for row in uniq:
        counts[row[1]] = counts.get(row[1], 0) + 1
    counts["board mention"] = sum(mentions.values())
    return counts
