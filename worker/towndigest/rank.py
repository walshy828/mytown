"""Topic priority scores, the same formula as web/src/lib/priority.ts (keep the two in step).

  activity = Σ over accepted mentions of  board weight × category weight × tax weight × source weight × 0.5^(age/30)
  raw      = activity × (1 + 0.5·money)
  base     = 100 × raw / max raw among active topics (sleeping and closed ones rank after them; view topic_rest)
  score    = min(100, base + admin boost in effect + reader interest); a featured topic is always in the top five.
  interest = min(10, 10 × log2(1 + readers_14d / median) / 3), only with at least 25 unique readers in 14 days.
"""
from __future__ import annotations

import math
import re
from datetime import date

from .curation import headline_pins, usd_ignore_key
from .headline_number import pick as headline_pick

HALF_LIFE_DAYS = 30
TOP_N = 5
CATEGORY_WEIGHT = {"must_know": 2, "money": 1.5, "attention": 1.2, "nice": 0.7}
SOURCE_WEIGHT = {"meeting_item": 1, "card": 0.5, "sweep": 0.5, "admin": 1}
TAX_WEIGHT = {"high": 1.5, "medium": 1.2}
INTEREST_MIN_READERS = 25
INTEREST_MAX = 10
SELECT_BOARD = re.compile(r"^(select[ -]board|town[ -]meeting)", re.I)


def board_weight(board: str, priority: int) -> float:
    if SELECT_BOARD.match(board or ""):
        return 3
    if priority <= 1:
        return 2
    if priority == 2:
        return 1.5
    return 1


def money_factor(usd: float | None) -> float:
    if not usd or usd < 10_000:
        return 0
    return min(1, (math.log10(usd) - 4) / 3)


def interest_points(readers: int, median: float) -> int:
    if readers < INTEREST_MIN_READERS or median <= 0:
        return 0
    return min(INTEREST_MAX, math.floor(10 * math.log2(1 + readers / median) / 3 + 0.5))   # Math.round, as the site


def heat(score: float) -> str:
    return "hot" if score >= 50 else "warm" if score >= 20 else "steady" if score >= 8 else "quiet"


# Only evidence from the last ~13 months sets a topic's "biggest dollar figure" (old annual reports carry old totals).
# Keep in step with FIGURE_MAX_AGE_DAYS in web/src/lib/priority.ts.
FIGURE_MAX_AGE_DAYS = 400


def topic_scores(conn, town_slug: str, *, today: date | None = None, as_of: bool = False) -> list[dict]:
    """Every visible topic, ranked, with the inputs that produced its score. as_of: score the topics as they stood
    on `today` (only evidence dated by then; for rebuilding history), not today's evidence seen from that day."""
    today = today or date.today()
    topics = conn.execute(
        """SELECT topic_id, title, status, data, first_seen, origin, featured, brief,
                  CASE WHEN boost_until IS NULL OR boost_until >= current_date THEN boost ELSE 0 END AS boost,
                  boost_reason, boost_until, usd_ignore
             FROM topics WHERE town_slug=%s AND NOT hidden""", (town_slug,)).fetchall()
    asleep = set() if as_of else {r["topic_id"] for r in conn.execute(
        "SELECT topic_id FROM topic_rest WHERE town_slug=%s AND asleep", (town_slug,)).fetchall()}
    by: dict[str, list[dict]] = {}
    for m in conn.execute(
            """SELECT topic_id, source, relevance, event_date, coalesce(board,'') AS board, coalesce(board_priority,3) AS priority,
                      meeting_id, document_id, coalesce(category,'nice') AS category, tax_level, max_usd
                 FROM topic_mentions WHERE town_slug=%s AND status='accepted' AND event_date IS NOT NULL
                  AND (NOT %s OR event_date <= %s)""",
            (town_slug, as_of, today)).fetchall():
        by.setdefault(m["topic_id"], []).append(m)
    readers = {r["topic_id"]: int(r["n"]) for r in conn.execute(
        """SELECT topic_id, sum(uniques) AS n FROM topic_views_daily WHERE town_slug=%s AND day > %s::date - 14
            AND (NOT %s OR day <= %s) GROUP BY 1""", (town_slug, today, as_of, today)).fetchall()} \
        if conn.execute("SELECT to_regclass('topic_views_daily') IS NOT NULL AS ok").fetchone()["ok"] else {}
    counts = sorted(n for n in readers.values() if n > 0)
    median = (counts[(len(counts) - 1) // 2] + counts[len(counts) // 2]) / 2 if counts else 0
    events = {r["topic_id"]: r for r in conn.execute(
        """SELECT topic_id, min(event_date) AS first, max(event_date) AS last FROM topic_events
            WHERE town_slug=%s AND (NOT %s OR event_date <= %s) GROUP BY 1""", (town_slug, as_of, today)).fetchall()}

    pins = headline_pins(conn, town_slug)
    rows = []
    for t in topics:
        ms = by.get(t["topic_id"], [])
        activity, m30, prev, biggest, tax, bodies = 0.0, 0, 0, None, None, {}
        for m in ms:
            age = max(0, (today - m["event_date"]).days)
            bw = board_weight(m["board"], m["priority"])
            sw = 0.2 if m["source"] == "sweep" and m["relevance"] == "mention" else SOURCE_WEIGHT.get(m["source"], 0.5)
            activity += bw * CATEGORY_WEIGHT.get(m["category"], 0.7) * TAX_WEIGHT.get(m["tax_level"] or "", 1) * sw \
                * 0.5 ** (age / HALF_LIFE_DAYS)
            if m["source"] == "meeting_item":
                bodies[m["board"]] = bodies.get(m["board"], 0) + 1
            if age <= 30:
                m30 += 1
            elif age <= 60:
                prev += 1
            ign = t["usd_ignore"] or []
            key = f"document:{m['document_id']}" if m["document_id"] else f"meeting:{m['meeting_id']}" if m["meeting_id"] else ""
            if m["max_usd"] and age <= FIGURE_MAX_AGE_DAYS and (biggest is None or m["max_usd"] > biggest) and key not in ign \
                    and usd_ignore_key(m["max_usd"]) not in ign:
                biggest = float(m["max_usd"])
            if m["tax_level"] == "high" or (m["tax_level"] == "medium" and not tax):
                tax = m["tax_level"]
        for k in (t["data"] or {}).get("key_numbers") or []:
            if k.get("unit") == "usd" and k.get("scope") != "related" and (biggest is None or k["value"] > biggest) \
                    and f"key:{k.get('label')}" not in (t["usd_ignore"] or []) \
                    and usd_ignore_key(k["value"]) not in (t["usd_ignore"] or []):
                biggest = float(k["value"])
        # The money weight follows the headline figure (headline_number.py) when it is a whole budget or project cost;
        # a request or income alone says too little of the stakes, so those topics keep the biggest figure.
        head, _also = headline_pick((t["data"] or {}).get("key_numbers") or [], t["usd_ignore"] or [], today, pins.get(t["topic_id"]))
        headline_usd = float(head["value"]) if head and head.get("role") in ("total", "cost") else None
        money = money_factor(headline_usd or biggest)
        raw = activity * (1 + 0.5 * money)
        ev = events.get(t["topic_id"])
        dates = sorted(m["event_date"] for m in ms)
        firsts = [d for d in (t["first_seen"] and t["first_seen"].date() if hasattr(t["first_seen"], "date") else t["first_seen"],
                              ev and ev["first"], dates[0] if dates else None) if d]
        lasts = [d for d in (ev and ev["last"], dates[-1] if dates else None) if d]
        first = min(firsts) if firsts else None
        first_age = (today - first).days if first else 999
        rows.append({
            "topic_id": t["topic_id"], "title": t["title"], "status": t["status"], "asleep": t["topic_id"] in asleep, "origin": t["origin"],
            "brief": t["brief"], "what_it_is": (t["data"] or {}).get("what_it_is") or t["brief"], "featured": t["featured"], "boost": int(t["boost"] or 0), "boost_reason": t["boost_reason"],
            "boost_until": str(t["boost_until"]) if t["boost_until"] else None,
            "readers_14d": readers.get(t["topic_id"], 0), "interest": interest_points(readers.get(t["topic_id"], 0), median),
            "raw": raw, "activity": round(activity, 3), "money": round(money, 2),
            "biggest_usd": biggest, "headline_usd": headline_usd, "tax_level": tax,
            "mentions": len(ms), "meetings": len({m["meeting_id"] for m in ms if m["meeting_id"]}),
            "documents": len({m["document_id"] for m in ms if m["document_id"]}),
            "mentions_30d": m30, "mentions_prev_30d": prev,
            "boards": [b for b, _ in sorted(bodies.items(), key=lambda kv: -board_weight(kv[0], 3) * kv[1])][:4],
            "first_date": str(first) if first else None, "last_date": str(max(lasts)) if lasts else None,
            "trend": "new" if first_age <= 30 else "rising" if m30 > prev * 1.25 else "falling" if m30 < prev * 0.75 else "flat",
        })
    rest = lambda r: 2 if r["status"] == "closed" else 1 if r["asleep"] else 0  # noqa: E731  after the active ones, whatever the score
    top = max([r["raw"] for r in rows if not rest(r)] or [0]) or 1
    for r in rows:
        r["base_score"] = min(100, round(100 * r["raw"] / top))
        r["score"] = min(100, r["base_score"] + r["boost"] + r["interest"])
        r["heat"] = heat(r["score"])
    rows.sort(key=lambda r: (rest(r), -r["score"], -r["raw"]))
    f = next((i for i, r in enumerate(rows) if r["featured"] and r["status"] != "closed"), None)
    if f is not None and f >= TOP_N:
        rows.insert(TOP_N - 1, rows.pop(f))
    for i, r in enumerate(rows, 1):
        r["rank"] = i
        r["raw"] = round(r["raw"], 3)
    return rows
