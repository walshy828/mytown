"""Strategic goals and Town Meeting articles from towns/<slug>/goals.yaml.

The file is the source of truth: each sync replaces the town's rows. The goal ids are also given to the
AI meeting summaries (see ai/summarize.py) so summary items can be tagged with the goals they advance.
"""
from __future__ import annotations

from pathlib import Path

import yaml
from psycopg.types.json import Jsonb


def goals_path(towns_dir: Path, slug: str) -> Path:
    return towns_dir / slug / "goals.yaml"


def load_goals(towns_dir: Path, slug: str) -> dict | None:
    p = goals_path(towns_dir, slug)
    return yaml.safe_load(p.read_text()) if p.is_file() else None


PRIORITIES = {"high", "medium", "low"}
STATUSES = {"not_started", "on_track", "at_risk", "behind", "done", "deferred"}


def flatten(data: dict) -> tuple[list[dict], list[dict], list[dict]]:
    """(plans, goals, articles) as flat rows. Raises ValueError on duplicate ids or unknown references."""
    plans, goals, articles = [], [], []
    for pi, plan in enumerate(data.get("plans") or []):
        plans.append({**{k: plan.get(k) for k in ("title", "body", "fiscal_year", "source_url", "note_as_of", "members")},
                      "plan_id": plan["id"], "ord": pi})
        for ai, area in enumerate(plan.get("areas") or []):
            for gi, g in enumerate(area.get("goals") or []):
                goals.append({
                    "goal_id": g["id"], "plan_id": plan["id"], "area": area["title"], "area_ord": ai, "ord": gi,
                    "parent_id": g.get("parent"), "title": g["title"],
                    "sb_liaison": g.get("sb_liaison"), "dept_liaison": g.get("dept_liaison"), "comment": g.get("comment"),
                    "timeline": g.get("timeline") or (f"FY{plan['fiscal_year'] % 100}" if plan.get("fiscal_year") else None),
                    "search": g.get("search"), "note": " ".join((g.get("note") or "").split()) or None,
                    "sources": [{**s, "date": str(s["date"])} for s in g.get("sources") or []],
                    "links": g.get("links") or [], "documents": g.get("documents") or [],
                    "priority": g.get("priority"), "status": g.get("status"),
                    "status_note": " ".join((g.get("status_note") or "").split()) or None,
                    "status_as_of": str(g["status_as_of"]) if g.get("status_as_of") else None,
                })
                row = goals[-1]
                if row["priority"] not in PRIORITIES | {None}:
                    raise ValueError(f"goal {row['goal_id']}: priority must be one of {sorted(PRIORITIES)}, got {row['priority']!r}")
                if row["status"] not in STATUSES | {None}:
                    raise ValueError(f"goal {row['goal_id']}: status must be one of {sorted(STATUSES)}, got {row['status']!r}")
    ids = [g["goal_id"] for g in goals]
    if dupes := sorted({i for i in ids if ids.count(i) > 1}):
        raise ValueError(f"duplicate goal ids: {dupes}")
    known = set(ids)
    for g in goals:
        if g["parent_id"] and g["parent_id"] not in known:
            raise ValueError(f"goal {g['goal_id']}: unknown parent {g['parent_id']!r}")
    for tm in data.get("town_meetings") or []:
        for a in tm.get("articles") or []:
            if bad := [i for i in a.get("goal_ids") or [] if i not in known]:
                raise ValueError(f"{tm['id']} article {a['num']}: unknown goal ids {bad}")
            articles.append({
                "meeting_key": tm["id"], "meeting_title": tm["title"], "meeting_date": str(tm["date"]),
                "warrant_url": tm.get("warrant_url"), "results_url": tm.get("results_url"),
                "num": a["num"], "title": a["title"], "proposed_by": a.get("proposed_by"),
                "sb_rec": a.get("sb"), "advisory_rec": a.get("advisory"), "result": a.get("result") or "unknown",
                "result_note": a.get("result_note"), "goal_ids": a.get("goal_ids") or [],
            })
    return plans, goals, articles


def sync_goals(conn, town_slug: str, data: dict | None) -> int:
    """Replace the town's goal plans, goals and warrant articles. Returns the number of goals."""
    plans, goals, articles = flatten(data or {})
    conn.execute("DELETE FROM warrant_articles WHERE town_slug=%s", (town_slug,))
    conn.execute("DELETE FROM goal_plans WHERE town_slug=%s", (town_slug,))  # cascades to goals
    for p in plans:
        conn.execute(
            """INSERT INTO goal_plans (town_slug, plan_id, title, body, fiscal_year, source_url, note_as_of, members, ord)
               VALUES (%(t)s, %(plan_id)s, %(title)s, %(body)s, %(fiscal_year)s, %(source_url)s, %(note_as_of)s, %(members)s, %(ord)s)""",
            {**p, "t": town_slug})
    for g in goals:
        conn.execute(
            """INSERT INTO goals (town_slug, goal_id, plan_id, area, area_ord, ord, parent_id, title, sb_liaison, dept_liaison,
                                  comment, timeline, search, note, sources, links, documents,
                                  priority, status, status_note, status_as_of)
               VALUES (%(t)s, %(goal_id)s, %(plan_id)s, %(area)s, %(area_ord)s, %(ord)s, %(parent_id)s, %(title)s, %(sb_liaison)s,
                       %(dept_liaison)s, %(comment)s, %(timeline)s, %(search)s, %(note)s, %(sources)s, %(links)s, %(documents)s,
                       %(priority)s, %(status)s, %(status_note)s, %(status_as_of)s)""",
            {**g, "t": town_slug, "sources": Jsonb(g["sources"]), "links": Jsonb(g["links"]), "documents": Jsonb(g["documents"])})
    for a in articles:
        conn.execute(
            """INSERT INTO warrant_articles (town_slug, meeting_key, meeting_title, meeting_date, warrant_url, results_url, num, title,
                                             proposed_by, sb_rec, advisory_rec, result, result_note, goal_ids)
               VALUES (%(t)s, %(meeting_key)s, %(meeting_title)s, %(meeting_date)s, %(warrant_url)s, %(results_url)s, %(num)s, %(title)s,
                       %(proposed_by)s, %(sb_rec)s, %(advisory_rec)s, %(result)s, %(result_note)s, %(goal_ids)s)""",
            {**a, "t": town_slug})
    return len(goals)


def goal_lines(conn, town_slug: str) -> list[str]:
    """Compact "id: title" lines for AI prompts (leaf goals only; parents are headings)."""
    rows = conn.execute(
        """SELECT g.goal_id, g.title, p.title AS plan FROM goals g JOIN goal_plans p USING (town_slug, plan_id)
            WHERE g.town_slug=%s AND NOT EXISTS (SELECT 1 FROM goals c WHERE c.town_slug=g.town_slug AND c.parent_id=g.goal_id)
            ORDER BY p.ord, g.area_ord, g.ord""", (town_slug,)).fetchall()
    return [f"{r['goal_id']}: {r['title']}" for r in rows]
