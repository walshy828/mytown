"""Under the radar: high stakes, low attention (docs/blind-spots-design.md, A; ROADMAP §12 step 4).

Every candidate gets two scores from counts and printed facts only, with the reasons attached:

  stakes (0-100)    what it would change: units, square feet, dollars, a permanent change (zoning, land, borrowing,
                    override, easement), what it touches (schools, water, traffic, taxes). Kind-specific.
  attention (0-100) how much the boards have taken it up: meetings with it on the record in the last 180 days, Select
                    Board / Town Meeting time, reader interest.
  radar             stakes × (1 − attention/100); a candidate needs stakes ≥ STAKES_MIN to be picked at all.

Kinds: development (a project topic), topic (any other topic with big, lasting stakes), capital (an item put off or
taken out in the last two fiscal years), gap (an open question for a board). Each week `pick` stores 1-3 cards, at most
one per kind, never a topic in the Five, nothing shown in the last 4 weeks unless it has new activity since; editors
pin or hide cards (`radar_overrides`). Shown on Home under the Five (web/src/lib/radar.ts).
"""
from __future__ import annotations

import math
import re
from datetime import date, timedelta

from psycopg.types.json import Jsonb

from .rank import TOP_N, topic_scores

STAKES_MIN = 40
MAX_CARDS = 3
REPEAT_WEEKS = 4
WINDOW_DAYS = 180
KINDS = ("development", "topic", "capital", "gap")

UNITS = re.compile(r"\b(\d{1,4})[- ](?:new )?(?:rental |residential |multifamily |multi-family |housing )?"
                   r"(apartments?|units?|homes|condominiums|townhouses|lots|dwelling units)\b", re.I)
SQFT = re.compile(r"\b(\d{1,3}(?:,\d{3})+|\d{4,7})[- ]?(?:sq\.? ?ft|square[- ]f(?:oo|ee)t)\b", re.I)
PERMANENT = [
    (re.compile(r"\b40B\b|comprehensive permit", re.I), "a 40B comprehensive permit"),
    (re.compile(r"MBTA Communities", re.I), "MBTA Communities zoning"),
    (re.compile(r"\bzoning (?:bylaw|change|amendment|map)|rezon", re.I), "a zoning change"),
    (re.compile(r"\b(?:land|parcel|property) (?:sale|purchase|acquisition)|\bsell (?:the|a) (?:land|parcel|building|property)", re.I), "a land sale or purchase"),
    (re.compile(r"\boverride\b|debt exclusion", re.I), "a tax override or debt exclusion"),
    (re.compile(r"\bborrow|\bbond(?:ing)?\b", re.I), "borrowing"),
    (re.compile(r"\beasement|preservation restriction|conservation restriction", re.I), "an easement or restriction"),
    (re.compile(r"\bspecial permit|site plan", re.I), "a special permit or site plan approval"),
]
AFFECTS = [
    (re.compile(r"\bschool|enrollment", re.I), "schools"),
    (re.compile(r"\bwater (?:supply|main|system|capacity)|\bsewer|septic|wastewater", re.I), "water or sewer"),
    (re.compile(r"\btraffic|intersection|Route 9|Route 85", re.I), "traffic"),
    (re.compile(r"\btax (?:rate|base|bill)|\blevy\b", re.I), "taxes"),
]
SB = ("select-board", "town-meeting")


def _money(usd: float | None) -> int:
    """$100K → 7, $1M → 14, $10M → 21, $100M → 28 (log scale)."""
    if not usd or usd < 50_000:
        return 0
    return min(30, round(7 * (math.log10(usd) - 4)))


def _usd(n: float) -> str:
    return f"${n / 1e6:.1f}M".replace(".0M", "M") if n >= 1e6 else f"${round(n / 1e3)}K" if n >= 1e4 else f"${n:,.0f}"


def stakes_from_text(text: str, biggest_usd: float | None, key_numbers: list[dict]) -> tuple[int, list[str]]:
    pts, why = 0, []
    units = max([int(m.group(1)) for m in UNITS.finditer(text) if not m.group(2).lower().startswith("lot")]
                + [int(k["value"]) for k in key_numbers if k.get("unit") == "count"
                   and re.search(r"apartment|unit|home|dwelling", k.get("label") or "", re.I)
                   and not re.search(r"parking|space|per unit|bedroom", k.get("label") or "", re.I) and k.get("value")] or [0])
    if units >= 4:
        pts += min(40, 10 + units // 2)
        why.append(f"{units} homes")
    sqft = max([int(m.group(1).replace(",", "")) for m in SQFT.finditer(text)] or [0])
    if sqft >= 10_000:
        pts += min(30, round(10 * (math.log10(sqft) - 3)))
        why.append(f"{sqft:,} square feet")
    if m := _money(biggest_usd):
        pts += m
        why.append(f"{_usd(biggest_usd)} at stake")
    perm = [label for rx, label in PERMANENT if rx.search(text)]
    if perm:
        pts += min(30, 15 * len(perm))
        why.extend(perm[:2])
    aff = [label for rx, label in AFFECTS if rx.search(text)]
    if aff:
        pts += min(15, 5 * len(aff))
        why.append("affects " + " and ".join(aff[:2]))
    return min(100, pts), why


def _activity(conn, town_slug: str, today: date) -> dict[str, dict]:
    """Per topic, from accepted evidence with a meeting in the last WINDOW_DAYS: meetings, boards, Select Board / Town
    Meeting meetings, the latest date."""
    out: dict[str, dict] = {}
    for r in conn.execute(
            """SELECT tm.topic_id, m.id AS meeting_id, m.meeting_date, b.slug, b.name
                 FROM topic_mentions tm JOIN meetings m ON m.id = tm.meeting_id JOIN boards b ON b.id = m.board_id
                WHERE tm.town_slug=%s AND tm.status='accepted' AND m.meeting_date BETWEEN %s AND %s""",
            (town_slug, today - timedelta(days=WINDOW_DAYS), today)):
        a = out.setdefault(r["topic_id"], {"meetings": set(), "boards": {}, "sb": set(), "last": None})
        a["meetings"].add(r["meeting_id"])
        a["boards"][r["name"]] = a["boards"].get(r["name"], 0) + 1
        if r["slug"] in SB:
            a["sb"].add(r["meeting_id"])
        a["last"] = max(filter(None, [a["last"], r["meeting_date"]]))
    return out


def attention_for(a: dict | None, interest: int) -> tuple[int, str]:
    if not a:
        return min(100, interest * 2), "No board has had it on the record in the last six months"
    n, sb = len(a["meetings"]), len(a["sb"])
    score = min(100, 8 * n + 20 * sb + 2 * interest)
    boards = [b for b, _ in sorted(a["boards"].items(), key=lambda kv: -kv[1])][:2]
    line = f"{n} meeting{'s' if n != 1 else ''} in the last six months ({', '.join(boards)})"
    line += "; on the Select Board or Town Meeting record" if sb else "; not on a Select Board or Town Meeting record in that time"
    return score, line


def _why_sentence(t: dict) -> tuple[str | None, list[dict]]:
    """The topic's first why-it-matters sentence (else what-it-is), with its cites from data.sources."""
    data = t.get("data") or {}
    for field in ("why_it_matters", "what_it_is"):
        text = (data.get(field) or "").strip()
        if not text:
            continue
        first = re.split(r"(?<=[.!?])\s+(?=[A-Z])", text)[0]
        cites = next((s.get("cites") or [] for s in data.get("sources") or []
                      if s.get("field") == field and (s.get("text") or "").strip() == first), [])
        return first, cites
    return None, []


def candidates(conn, town_slug: str, *, today: date | None = None) -> list[dict]:
    today = today or date.today()
    scores = topic_scores(conn, town_slug, today=today)
    five = {r["topic_id"] for r in scores if r["status"] != "closed" and r["rank"] <= TOP_N}
    by_id = {r["topic_id"]: r for r in scores}
    acts = _activity(conn, town_slug, today)
    gaps_by_topic: dict[str, dict] = {}
    gaps = conn.execute(
        """SELECT gap_key, what, missing, known, who, who_label, ask, topic_id, page FROM gaps
            WHERE town_slug=%s AND status='open' ORDER BY origin='editor' DESC, gap_key""", (town_slug,)).fetchall()
    for g in gaps:
        if g["topic_id"]:
            gaps_by_topic.setdefault(g["topic_id"], g)
    out: list[dict] = []

    topics = conn.execute(
        """SELECT topic_id, title, area_id, data, brief, parent_topic_id FROM topics
            WHERE town_slug=%s AND coalesce(status,'') NOT IN ('closed','hidden','merged')""", (town_slug,)).fetchall()
    parent_of = {t["topic_id"]: t["parent_topic_id"] for t in topics}
    for child, parent in parent_of.items():  # a policy topic's activity includes its projects'
        if parent and child in acts:
            a = acts.setdefault(parent, {"meetings": set(), "boards": {}, "sb": set(), "last": None})
            a["meetings"] |= acts[child]["meetings"]
            a["sb"] |= acts[child]["sb"]
            for b, n in acts[child]["boards"].items():
                a["boards"][b] = a["boards"].get(b, 0) + n
            a["last"] = max(filter(None, [a["last"], acts[child]["last"]]))
    moving = {r["topic_id"] for r in conn.execute(
        """SELECT DISTINCT topic_id FROM topic_mentions WHERE town_slug=%s AND status='accepted' AND event_date >= %s""",
        (town_slug, today - timedelta(days=WINDOW_DAYS)))}
    for t in topics:
        s = by_id.get(t["topic_id"])
        if not s or t["topic_id"] in five or t["topic_id"] not in moving | set(acts):
            continue  # under the radar means moving quietly, not finished or dormant
        data = t["data"] or {}
        text = " ".join(filter(None, [t["title"], data.get("what_it_is"), data.get("why_it_matters"), t["brief"]]))
        stakes, why = stakes_from_text(text, s.get("biggest_usd"), data.get("key_numbers") or [])
        project = t["area_id"] == "development" and re.search(r"\d+ [A-Z][a-z]+ (?:Road|Rd|Street|St|Drive|Avenue|Lane)", t["title"])
        if not project and not any(w.startswith(("a zoning", "a land", "a tax", "borrowing", "a 40B", "MBTA")) for w in why):
            continue  # a non-project topic needs a lasting change to count as high stakes
        att, line = attention_for(acts.get(t["topic_id"]), s.get("interest") or 0)
        sentence, cites = _why_sentence(t)
        if not sentence:
            continue
        g = gaps_by_topic.get(t["topic_id"])
        a = acts.get(t["topic_id"])
        out.append({
            "ref": f"topic:{t['topic_id']}", "kind": "development" if project else "topic", "title": t["title"],
            "href": f"/topics/{t['topic_id']}", "stakes": stakes, "stakes_reasons": why, "attention": att,
            "attention_line": line, "why": sentence, "cites": cites[:3], "topic_id": t["topic_id"],
            "family": t["parent_topic_id"] or t["topic_id"],
            "gap": {"what": g["what"], "href": f"/topics/{t['topic_id']}#unanswered"} if g else None,
            "last_activity": str(a["last"]) if a and a["last"] else None,
        })

    # capital: put off, taken out or not funded in the latest two fiscal years with items on record
    fys = [r["fiscal_year"] for r in conn.execute(
        "SELECT DISTINCT fiscal_year FROM capital_requests WHERE town_slug=%s AND stage='voted' ORDER BY 1 DESC LIMIT 2",
        (town_slug,))]
    if fys:
        rows = conn.execute(
            """SELECT c.*, d.title AS doc_title FROM capital_requests c JOIN documents d ON d.id=c.document_id
                WHERE c.town_slug=%s AND c.fiscal_year >= %s AND c.stage IN ('deferred','removed','not_funded')""",
            (town_slug, min(fys))).fetchall()
        for r in rows:
            later = conn.execute(
                """SELECT 1 FROM capital_requests WHERE town_slug=%s AND item_key=%s AND fiscal_year > %s LIMIT 1""",
                (town_slug, r["item_key"], r["fiscal_year"])).fetchone() if r["item_key"] else None
            if later:
                continue
            asked = r["amount"] or (conn.execute(
                """SELECT max(amount) AS a FROM capital_requests WHERE town_slug=%s AND fiscal_year=%s AND lower(item)=lower(%s)""",
                (town_slug, r["fiscal_year"], r["item"])).fetchone() or {}).get("a")
            text = f"{r['item']} {r['note'] or ''}"
            stakes, why = stakes_from_text(text, float(asked) if asked else None, [])
            if re.search(r"truck|vehicle|engine|ambulance|plow|remediation|roof|boiler", text, re.I):
                stakes, why = min(100, stakes + 30), why + ["a replacement or repair put off can cost more later"]
            stakes = max(stakes, STAKES_MIN if r["stage"] == "deferred" else 0)
            label = {"deferred": "Put off", "removed": "Taken out", "not_funded": "Not funded"}[r["stage"]]
            fy = f"FY{str(r['fiscal_year'])[2:]}"
            out.append({
                "ref": f"capital:{r['id']}", "kind": "capital",
                "title": r["item"] if r["department"].lower() in r["item"].lower() else f"{r['item']} ({r['department']})",
                "href": f"/capital?fy={r['fiscal_year']}#year", "stakes": stakes, "stakes_reasons": why,
                "attention": 10, "attention_line": f"{label} in {fy}; not in a later capital article yet",
                "why": r["note"] or f"{label} in {fy}.",
                "cites": [{"doc": r["document_id"], "page": r["page"], "q": r["quote"][:120]}], "topic_id": None,
                "gap": None, "last_activity": None, "family": None,
            })

    # gaps: open questions for a board, stakes from their topic (or 50 for capital-page questions)
    cand_stakes = {c["topic_id"]: c["stakes"] for c in out if c["topic_id"]}
    for g in gaps:
        stakes = cand_stakes.get(g["topic_id"]) or (50 if g["page"] == "capital" else 0)
        if g["topic_id"] in five:
            continue
        out.append({
            "ref": f"gap:{g['gap_key']}", "kind": "gap", "title": g["what"],
            "href": f"/topics/{g['topic_id']}#unanswered" if g["topic_id"] else f"/{g['page'] or 'capital'}",
            "stakes": stakes, "stakes_reasons": ["an open question about " + ("a topic with high stakes" if g["topic_id"] in cand_stakes
                                                  else "the capital plan" if g["page"] == "capital" else "a board's records")],
            "family": parent_of.get(g["topic_id"]) or g["topic_id"],
            "attention": 0, "attention_line": f"Not answered in the records yet; {g['who_label'] or 'the board'} could answer it",
            "why": g["missing"] or g["what"], "cites": [k["cite"] for k in (g["known"] or []) if k.get("cite")][:2],
            "topic_id": g["topic_id"], "gap": None,
            "ask": g["ask"], "who_label": g["who_label"], "last_activity": None,
        })
    for c in out:
        c["radar"] = round(c["stakes"] * (1 - c["attention"] / 100))
    out.sort(key=lambda c: -c["radar"])
    return out


def week_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def pick(cands: list[dict], recent: dict[str, str], overrides: dict[str, str]) -> list[dict]:
    """recent: ref -> the week it was last shown (ISO) in the last REPEAT_WEEKS weeks; overrides: ref -> pin|hide."""
    chosen: list[dict] = [c for c in cands if overrides.get(c["ref"]) == "pin"][:MAX_CARDS]
    kinds = {c["kind"] for c in chosen}
    families = {c["family"] for c in chosen if c.get("family")}
    for c in cands:
        if len(chosen) >= MAX_CARDS:
            break
        if c in chosen or overrides.get(c["ref"]) == "hide" or c["stakes"] < STAKES_MIN or c["kind"] in kinds:
            continue
        if c.get("family") and c["family"] in families:
            continue  # a project and its policy topic, or a topic and its own gap, would repeat each other
        shown = recent.get(c["ref"])
        if shown and not (c.get("last_activity") and c["last_activity"] > shown):
            continue
        chosen.append(c)
        kinds.add(c["kind"])
        if c.get("family"):
            families.add(c["family"])
    return chosen


def build(conn, town_slug: str, *, today: date | None = None, force: bool = False) -> dict:
    today = today or date.today()
    week = week_of(today)
    if not force and conn.execute("SELECT 1 FROM radar_picks WHERE town_slug=%s AND week_start=%s",
                                  (town_slug, week)).fetchone():
        return {"week": str(week), "built": False}
    cands = candidates(conn, town_slug, today=today)
    recent: dict[str, str] = {}
    for r in conn.execute("""SELECT week_start, items FROM radar_picks WHERE town_slug=%s AND week_start < %s
                              AND week_start >= %s ORDER BY week_start""",
                          (town_slug, week, week - timedelta(weeks=REPEAT_WEEKS))):
        for it in r["items"]:
            recent[it["ref"]] = str(r["week_start"])
    overrides = {r["ref"]: r["action"] for r in conn.execute(
        "SELECT ref, action FROM radar_overrides WHERE town_slug=%s AND revoked_at IS NULL", (town_slug,))}
    items = pick(cands, recent, overrides)
    conn.execute(
        """INSERT INTO radar_picks (town_slug, week_start, items, candidates) VALUES (%s,%s,%s,%s)
           ON CONFLICT (town_slug, week_start) DO UPDATE SET items=EXCLUDED.items, candidates=EXCLUDED.candidates, built_at=now()""",
        (town_slug, week, Jsonb(items), Jsonb(cands[:40])))
    conn.commit()
    return {"week": str(week), "built": True, "cards": [f"{c['kind']}: {c['title']} (stakes {c['stakes']}, attention {c['attention']})" for c in items],
            "candidates": len(cands)}


def override(conn, town_slug: str, ref: str, action: str | None, *, author: str, reason: str | None = None) -> dict:
    """action pin|hide sets it; None clears it."""
    conn.execute("UPDATE radar_overrides SET revoked_at=now() WHERE town_slug=%s AND ref=%s AND revoked_at IS NULL",
                 (town_slug, ref))
    if action:
        if action not in ("pin", "hide"):
            raise ValueError("action must be pin or hide")
        conn.execute("INSERT INTO radar_overrides (town_slug, ref, action, reason, author) VALUES (%s,%s,%s,%s,%s)",
                     (town_slug, ref, action, reason, author))
    conn.commit()
    return {"ref": ref, "action": action}
