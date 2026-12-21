"""When one board's meeting names another, found by rules (docs/board-mentions-design.md, step 1). No AI.

From every meeting-summary item (title, summary, decision outcome and next step, `decided_by_body`) and every line of an
upcoming posted agenda, the sentences that name another body (links.resolve_bodies: board files' names, roster names,
the boards table's names and aliases; longest name wins). One row per item (or agenda line) per named board, with the
sentences that name it (at most 2) and a kind read off the wording:

  handed    the decision goes to it (`decided_by_body`, "refer / recommend / send ... to the X")
  waiting   "waiting on", "pending", "until the X", "depends on", "once the X"
  review    "review", "approval", "sign off", "weigh in", "input", "vote", "joint meeting"
  question  "asked", "question", "whether"
  concern   "concern", "unclear", "not consulted / informed", "coordinate", "confusion"
  member    "X member / chair / liaison / representative ..." (its own member spoke there)
  info      "reported", "presented", "according to", "data", "plan"
  mention   anything else

Appointments and resignations ("appointed to the X") are plain mentions. An agenda line is too short to read a kind
from: it is `handed` or `mention`. A board naming itself is not a mention, and Town Meeting is left out. Rows go to `board_mentions` (migration 0055);
the rebuild replaces only `by = 'rule'` rows. Pages: board pages ("Mentioned elsewhere"), /boards ("My boards").
"""
from __future__ import annotations

import re

from .links import REFER, TOWN_MEETING, _norm, resolve_bodies

SENTENCE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"“(])")
MEMBER = re.compile(r"^\s*(?:board\s+|committee\s+|commission\s+)?(?:members?|chair\w*|vice chair\w*|liaison|representatives?|rep)\b")
KINDS: list[tuple[str, re.Pattern]] = [
    ("waiting", re.compile(r"\b(?:wait(?:ing|s|ed)?\s+(?:on|for)|await\w*|pending|until\s+the|depends?\s+on|dependent\s+on|"
                           r"once\s+the|held\s+off|hold(?:ing)?\s+off|on\s+hold)\b", re.I)),
    ("review", re.compile(r"\b(?:review\w*|approv\w*|sign[- ]?off|weigh\s+in|input|feedback|endorse\w*|vot(?:e|es|ed|ing)|"
                          r"joint\s+meeting|meet\s+with|hear\s+from|bring\s+(?:it|this|them)\s+(?:back\s+)?to|go\s+before|"
                          r"needs?\s+(?:a|the|its)\s+(?:clear\s+)?(?:proposal|plan|decision|recommendation))\b", re.I)),
    ("question", re.compile(r"\b(?:ask(?:ed|s|ing)?|questions?|whether|wonder\w*)\b", re.I)),
    ("concern", re.compile(r"\b(?:concern\w*|worr\w*|frustrat\w*|confus\w*|unclear|not\s+(?:been\s+)?(?:consulted|informed|told|"
                           r"included|involved|notified)|didn[’']?t\s+know|unaware|out\s+of\s+the\s+loop|left\s+out|"
                           r"coordinat\w*|communicat\w*|duplicat\w*|overlap\w*)\b", re.I)),
    ("info", re.compile(r"\b(?:report(?:ed|s)?|shared|according\s+to|told|present(?:ed|s|ation)|data|information|"
                        r"plans?|updates?|study|survey|memo)\b", re.I)),
]
APPOINT = re.compile(r"\b(?:re)?appoint\w*|\bresign\w*|\bnominat\w*", re.I)    # a seat filled or left: named, not asked
BULLET = re.compile(r"^\s*(?:[o•▪◦*·\-–]|\(?\d{1,2}[.)]|\(?[a-zA-Z][.)])\s+")
ORDER = ["handed", "waiting", "review", "question", "concern", "member", "info", "mention"]
MAX_SENTENCES = 2


def named_in(text: str, names: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """(slug, the normalized text right after the name) for each body named, longest names first, each slug once."""
    hay = f" {_norm(text)} "
    out: dict[str, str] = {}
    for n, slug in names:
        i = hay.find(f" {n} ")
        while i >= 0:
            out.setdefault(slug, hay[i + len(n) + 2:])
            hay = hay[:i] + " | " + hay[i + len(n) + 2:]
            i = hay.find(f" {n} ")
    return list(out.items())


def kind_of(sentence: str, after_name: str, referred: bool) -> str:
    if referred:
        return "handed"
    if MEMBER.match(after_name):
        return "member"
    if APPOINT.search(sentence):
        return "mention"
    for k, rx in KINDS:
        if rx.search(sentence):
            return k
    return "mention"


def sentences(text: str) -> list[str]:
    return [s.strip() for s in SENTENCE.split(text or "") if s.strip()]


def item_mentions(it: dict, own: str, names: list[tuple[str, str]]) -> dict[str, tuple[str, list[str]]]:
    """{named board: (kind, sentences)} for one summary item at board `own`."""
    d = it.get("decision") or {}
    parts = [it.get("summary"), d.get("outcome"), d.get("next_step")]
    referred = set(resolve_bodies(d.get("decided_by_body") or "", names))
    found: dict[str, tuple[str, list[str]]] = {}
    for part in parts:
        for s in sentences(str(part or "")):
            ref_here = {b for m in REFER.finditer(s) for b in resolve_bodies(m.group(1), names)}
            for slug, after in named_in(s, names):
                if slug in (own, TOWN_MEETING):
                    continue
                k = kind_of(s, after, slug in ref_here)
                old_k, old_s = found.get(slug, ("mention", []))
                best = k if ORDER.index(k) < ORDER.index(old_k) else old_k
                if s not in old_s and len(old_s) < MAX_SENTENCES:
                    old_s = [*old_s, s]
                found[slug] = (best, old_s)
    for slug in referred - {own, TOWN_MEETING}:
        k, ss = found.get(slug, ("handed", []))
        if not ss:
            ss = [x for x in (d.get("next_step"), d.get("outcome"), d.get("decided_by_body")) if x][:1]
        found[slug] = ("handed", ss)
    for slug, after in named_in(it.get("title") or "", names):      # the title adds its kind; its words only if alone
        if slug in (own, TOWN_MEETING):
            continue
        k = kind_of(it["title"], after, False)
        old_k, ss = found.get(slug, ("mention", [it["title"]]))
        found[slug] = (k if ORDER.index(k) < ORDER.index(old_k) else old_k, ss)
    return {s: v for s, v in found.items() if v[1]}


def _seconds(t) -> int | None:
    try:
        p = [int(x) for x in str(t).split(":")]
    except ValueError:
        return None
    return p[0] * 3600 + p[1] * 60 + p[2] if len(p) == 3 else p[0] * 60 + p[1] if len(p) == 2 else None


def build(conn, town_slug: str, names: list[tuple[str, str]], file_slug) -> dict:
    """Rebuild the rule rows of board_mentions. `file_slug` maps a meetings board slug to its board file."""
    from .agenda_links import agenda_lines

    rows: list[tuple] = []
    for r in conn.execute(
            """SELECT s.meeting_id, m.meeting_date, b.slug AS board, x.it, (x.n - 1)::int AS idx
                 FROM meeting_summaries s JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id
                 CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
                WHERE s.town_slug=%s AND x.it->'editor_removed' IS NULL""", (town_slug,)).fetchall():
        it = r["it"]
        times = it.get("transcript_times") or []
        start = _seconds(times[0]) if times else None
        for slug, (kind, ss) in item_mentions(it, file_slug(r["board"]), names).items():
            rows.append((slug, file_slug(r["board"]), r["meeting_id"], r["idx"], None, "summary", kind, " ".join(ss)[:600],
                         it.get("topic_id"), r["meeting_date"], start))
    for r in conn.execute(
            """SELECT DISTINCT ON (m.id) m.id, m.meeting_date, b.slug AS board, d.body FROM meetings m
                 JOIN boards b ON b.id=m.board_id JOIN documents d ON d.meeting_id=m.id AND d.kind='agenda'
                WHERE m.town_slug=%s AND m.meeting_date >= current_date - 7 AND m.status <> 'canceled'
                  AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)
                ORDER BY m.id, coalesce(d.published_at, d.fetched_at) DESC""", (town_slug,)).fetchall():
        own = file_slug(r["board"])
        for no, line in agenda_lines(r["body"]):
            line = BULLET.sub("", line).strip()
            ref_here = {b for m in REFER.finditer(line) for b in resolve_bodies(m.group(1), names)}
            for slug, after in named_in(line, names):
                if slug not in (own, TOWN_MEETING):
                    rows.append((slug, own, r["id"], None, no, "agenda", "handed" if slug in ref_here else "mention",
                                 line[:600], None, r["meeting_date"], None))
    conn.execute("DELETE FROM board_mentions WHERE town_slug=%s AND by='rule'", (town_slug,))
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO board_mentions (town_slug, board_slug, from_board, meeting_id, item_idx, line_no, source, kind,
                                           sentence, topic_id, event_date, start_s)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""", [(town_slug, *row) for row in rows])
    counts: dict[str, int] = {}
    for row in rows:
        counts[row[6]] = counts.get(row[6], 0) + 1
    return counts
