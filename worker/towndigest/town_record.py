"""The voting record, for questions: Town Meeting articles (both boards' latest recommendation, the result, the money,
the debate) and town election results. Read only, no AI. Used by the MCP server; the web twin is lib/town-record.ts."""
from __future__ import annotations

from pathlib import Path

import yaml

from .town_meeting import SOURCE_RANK

PASSED = {"passed", "passed_amended", "consent"}
RESULTS = {"passed": PASSED, "failed": {"failed"},
           "not_voted": {"postponed_indefinitely", "tabled", "referred", "passed_over", "withdrawn_motion"}}
BOARDS = ("select-board", "advisory")
NOTE = ("Vote counts are for - against - abstaining on the article. 'Passed' does not mean taxes went up: money can come "
        "from reserves, fees, grants or the Community Preservation Act (see each money line's source).")


def _money(conn, town: str) -> dict[tuple, list[dict]]:
    out: dict[tuple, list[dict]] = {}
    for r in conn.execute("SELECT tm_key, num, what, use, source, amount FROM tm_money WHERE town_slug=%s ORDER BY line", (town,)):
        out.setdefault((r["tm_key"], r["num"]), []).append(
            {"what": r["what"], "use": r["use"], "source": r["source"], "amount_usd": float(r["amount"])})
    return out


def rows(conn, town: str) -> list[dict]:
    """Every article, newest meeting first."""
    arts = conn.execute(
        """SELECT a.tm_key, a.num, a.title, a.kind, a.proposed_by, a.petition, a.consent, a.topic_id, m.meeting_date,
                  c.bottom_line, c.area_id
             FROM tm_articles a JOIN town_meetings m USING (town_slug, tm_key)
             LEFT JOIN tm_article_cards c USING (town_slug, tm_key, num)
            WHERE a.town_slug=%s ORDER BY m.meeting_date DESC, a.num""", (town,)).fetchall()
    recs: dict[tuple, dict] = {}
    for r in sorted(conn.execute(
            "SELECT tm_key, num, body, position, yes, no, abstain, source_kind FROM tm_recommendations WHERE town_slug=%s",
            (town,)).fetchall(), key=lambda r: SOURCE_RANK.index(r["source_kind"])):
        recs[(r["tm_key"], r["num"], r["body"])] = r
    outs: dict[tuple, dict] = {}
    for o in conn.execute("""SELECT tm_key, num, action, method, yes, no, abstain, certified, note FROM tm_outcomes
                              WHERE town_slug=%s ORDER BY certified, seq""", (town,)):
        outs[(o["tm_key"], o["num"])] = o  # certified last, so it wins
    money, res = _money(conn, town), []
    for a in arts:
        k = (a["tm_key"], a["num"])
        o = outs.get(k)
        boards = {}
        for b in BOARDS:
            r = recs.get((*k, b))
            if r:
                boards[b] = r["position"] + (f" {r['yes']}-{r['no']}-{r['abstain'] or 0}" if r["yes"] is not None else "")
        lines = money.get(k, [])
        res.append({"meeting": a["tm_key"], "date": a["meeting_date"], "article": a["num"], "title": a["title"],
                    "bottom_line": a["bottom_line"], "area": a["area_id"], "kind": a["kind"], "proposed_by": a["proposed_by"], "citizens_petition": a["petition"],
                    "consent": a["consent"] or (bool(o) and o["action"] == "consent"), "topic_id": a["topic_id"],
                    "recommendations": boards, "result": o["action"] if o else None,
                    "count": f"{o['yes']}-{o['no']}" if o and o["yes"] is not None else None,
                    "certified": bool(o and o["certified"]), "note": o["note"] if o else None,
                    "amount_usd": sum(x["amount_usd"] for x in lines) or None, "money": lines})
    return res


def search(conn, town: str, *, text: str | None = None, year_from: int | None = None, year_to: int | None = None,
           kind: str | None = None, result: str | None = None, select_board: str | None = None,
           advisory: str | None = None, source: str | None = None, min_amount: float | None = None,
           hide_routine: bool = False, limit: int = 40) -> dict:
    words = (text or "").lower().split()

    def keep(r: dict) -> bool:
        y = r["date"].year
        return (all(w in f"{r['title']} {r['bottom_line'] or ''} {r['proposed_by'] or ''}".lower() for w in words)
                and (year_from is None or y >= year_from) and (year_to is None or y <= year_to)
                and (kind is None or r["kind"] == kind)
                and (result is None or r["result"] in RESULTS[result])
                and (select_board is None or r["recommendations"].get("select-board", "").split(" ")[0] == select_board)
                and (advisory is None or r["recommendations"].get("advisory", "").split(" ")[0] == advisory)
                and (source is None or any(x["source"] == source for x in r["money"]))
                and (min_amount is None or (r["amount_usd"] or 0) >= min_amount)
                and not (hide_routine and (r["kind"] == "routine" or r["consent"])))

    hit = [r for r in rows(conn, town) if keep(r)]
    return {"matching": len(hit), "shown": min(limit, len(hit)),
            "passed": sum(r["result"] in PASSED for r in hit), "failed": sum(r["result"] == "failed" for r in hit),
            "dollars_named": round(sum(r["amount_usd"] or 0 for r in hit)), "note": NOTE, "articles": hit[:limit]}


def article(conn, town: str, meeting: str, num: int) -> dict | None:
    a = next((r for r in rows(conn, town) if r["meeting"] == meeting and r["article"] == num), None)
    if not a:
        return None
    extra = conn.execute("""SELECT a.warrant_text, a.warrant_summary, a.vote_required, m.title AS meeting_title
                              FROM tm_articles a JOIN town_meetings m USING (town_slug, tm_key)
                             WHERE a.town_slug=%s AND a.tm_key=%s AND a.num=%s""", (town, meeting, num)).fetchone()
    debate = conn.execute("""SELECT time, meeting_id, name, role, speaking_as, as_body, stance, motion, point, quote FROM tm_debate
                              WHERE town_slug=%s AND tm_key=%s AND num=%s ORDER BY seq""", (town, meeting, num)).fetchall()
    card = conn.execute("""SELECT what, vote_story, points AS for_and_against, by AS written_by FROM tm_article_cards
                            WHERE town_slug=%s AND tm_key=%s AND num=%s""", (town, meeting, num)).fetchone()
    return {**a, **extra, "summary_card": card, "debate": debate, "note_on_reading": NOTE}


def elections(towns_dir: Path, town: str, *, year: int | None = None, office: str | None = None,
              questions_only: bool = False) -> dict:
    path = Path(towns_dir) / town / "elections.yaml"
    out = []
    for e in yaml.safe_load(path.read_text()) if path.is_file() else []:
        if year and str(e["date"])[:4] != str(year):
            continue
        contests = [] if questions_only else [
            c for c in e.get("contests") or [] if not office or office.lower() in c["office"].lower()]
        qs = [] if office else e.get("questions") or []
        if contests or qs:
            out.append({"date": str(e["date"]), "kind": e.get("kind"), "ballots_cast": e.get("ballots_cast"),
                        "registered_voters": e.get("registered_voters"), "results_document": e.get("doc"),
                        "contests": contests, "questions": qs})
    return {"elections": sorted(out, key=lambda e: e["date"], reverse=True)}
