"""A scored word match between meeting items and topics (no AI): enrich step `related`, after every daily collection.

Each topic's profile is the words of its name, brief, search terms and the items already filed there; an item is compared
with every profile (rare words and word pairs count most, a board that has taken the topic up before adds 15%). Measured
on the 846 items of the 120 days to 2026-12-24, scoring each against earlier meetings only: the topic it was filed under
came first for 75% of items on specific topics and in the first three for 90% (docs/topic-promotion-design.md). Good
enough to point at a topic, not to file anything, so the result is only:
- "Possibly related" on the topic page: the item is filed elsewhere, but this topic matches best by some margin;
- the first three matches as hints for the weekly filing check (filing.py), which settles it.
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict

LOOK_BACK_DAYS = 120
SHOW_SCORE = 0.15          # 79% of matches above this were right in the measurement
KEEP = 3
BOARD_LIFT = 1.15
_STOP = set("""the a an of to and in for on with at by from is are was were be as or it its that this will would has have had not no
 town southborough board meeting committee approved vote voted discussion update request review member said""".split())


def words(text: str | None) -> list[str]:
    w = [x[:-1] if len(x) > 4 and x.endswith("s") else x for x in re.findall(r"[a-z0-9]+", (text or "").lower())]
    w = [x for x in w if len(x) > 1 and x not in _STOP]
    return w + [f"{a}_{b}" for a, b in zip(w, w[1:])]


def _vec(counts: Counter, idf) -> dict[str, float]:
    v = {w: (1 + math.log(n)) * idf(w) for w, n in counts.items() if n > 0}
    size = math.sqrt(sum(x * x for x in v.values())) or 1
    return {w: x / size for w, x in v.items()}


def score_items(topics: list[dict], items: list[dict], wanted) -> list[tuple[dict, list[tuple[float, str]]]]:
    """[(item, [(score, topic_id), best first])] for the items `wanted` picks. An item's own meeting is left out of its
    topic's profile, or every item would match where it already is."""
    for i in items:
        i["_w"] = Counter(words(i["title"]) * 3 + words(i["summary"]))
    df: Counter = Counter()
    for i in items:
        df.update(i["_w"].keys())
    idf = lambda w: math.log(1 + len(items) / (1 + df[w]))  # noqa: E731
    prof = {t["topic_id"]: Counter(words(t["title"]) * 4 + words(t["brief"]) + words(" ".join(t["search_terms"] or [])) * 3) for t in topics}
    boards: dict[str, Counter] = defaultdict(Counter)
    by_meeting: dict[int, list[dict]] = defaultdict(list)
    for i in items:
        by_meeting[i["meeting_id"]].append(i)
        if i["topic_id"] in prof:
            prof[i["topic_id"]].update(i["_w"])
            boards[i["topic_id"]][i["board"]] += 1
    vecs = {k: _vec(v, idf) for k, v in prof.items()}
    out = []
    for ms in by_meeting.values():
        todo = [i for i in ms if wanted(i)]
        if not todo:
            continue
        here = dict(vecs)
        mine: Counter = Counter()
        for tid in {i["topic_id"] for i in ms if i["topic_id"] in prof}:
            p = Counter(prof[tid])
            for i in ms:
                if i["topic_id"] == tid:
                    p.subtract(i["_w"])
                    mine[tid] += 1
            here[tid] = _vec(p, idf)
        for i in todo:
            q = _vec(i["_w"], idf)
            got = sorted(((sum(x * p.get(w, 0) for w, x in q.items()) * (BOARD_LIFT if boards[k][i["board"]] - mine[k] > 0 else 1), k)
                          for k, p in here.items()), reverse=True)
            out.append((i, [(round(min(s, 1), 3), k) for s, k in got[:KEEP] if s > 0]))
    return out


def build(conn, town_slug: str) -> dict:
    topics = conn.execute(
        """SELECT topic_id, title, coalesce(brief, data->>'what_it_is') AS brief, search_terms, routine_board IS NOT NULL AS routine
             FROM topics WHERE town_slug=%s AND (routine_board IS NOT NULL OR NOT hidden) AND status <> 'closed'""", (town_slug,)).fetchall()
    items = conn.execute(
        """SELECT m.meeting_id, m.topic_id, m.title, m.board, it->>'summary' AS summary,
                  m.event_date >= current_date - %s AND m.found_by <> 'human' AS recent
             FROM topic_mentions m JOIN meeting_summaries s ON s.meeting_id=m.meeting_id
             CROSS JOIN LATERAL (SELECT s.summary->'items'->(split_part(m.ref, ':', 3)::int) AS it) x
            WHERE m.town_slug=%s AND m.source='meeting_item' AND m.status='accepted' AND coalesce(m.title, '') <> ''""",
        (LOOK_BACK_DAYS, town_slug)).fetchall()
    routine = {t["topic_id"] for t in topics if t["routine"]}
    rows, points = [], 0
    for i, got in score_items(topics, items, lambda i: i["recent"]):
        for place, (score, tid) in enumerate(got, 1):
            rows.append((town_slug, i["meeting_id"], i["title"], tid, place, score))
        points += bool(got and got[0][1] != i["topic_id"] and got[0][0] >= SHOW_SCORE and got[0][1] not in routine)
    conn.execute("DELETE FROM topic_related WHERE town_slug=%s", (town_slug,))
    with conn.cursor() as cur:
        cur.executemany("""INSERT INTO topic_related (town_slug, meeting_id, title, topic_id, place, score) VALUES (%s,%s,%s,%s,%s,%s)
                           ON CONFLICT DO NOTHING""", rows)
    conn.commit()
    return {"items": len({(r[1], r[2]) for r in rows}), "elsewhere": points}
