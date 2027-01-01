"""What AI-written text is behind the record, and the nightly alert for the pages where that matters
(docs/freshness-and-connections-design.md §6).

The `ai_freshness` view (migration 0051) covers meeting summaries, previews and the topic layers; board profiles
are added here (the section in force: `board_sections`, migration 0053, unless the board file has a human one;
profile `as_of` against the board's summarized meetings). The web has the same rule for board profiles (web/src/lib/freshness.ts); keep in step.

Alert: a topic in the Five, or one whose next decision date is within ALERT_DECISION_DAYS, whose page, story or
decision path has had material new evidence for more than ALERT_AFTER_DAYS. Sent to the logs topic only when the
list changes from the last alert (app_settings key `freshness_alert`), so it doesn't repeat every night.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from psycopg.types.json import Jsonb

FIVE = 5
ALERT_AFTER_DAYS = 7
ALERT_DECISION_DAYS = 7
PROFILE_AFTER_MEETINGS = 3          # boards-design.md: re-export a profile after 3+ new summarized meetings


def board_rows(conn, towns_dir: Path, town_slug: str) -> list[dict]:
    """Board profiles written before 3+ of the board's summarized meetings (agent-written only)."""
    from .board_profiles import current, load_all

    out = []
    for b in load_all(towns_dir, town_slug):
        p = current(conn, town_slug, b, "profile") or {}
        boards = b.get("meeting_boards") or []
        if not p or p.get("by") == "human" or not p.get("as_of") or not boards:
            continue
        r = conn.execute(
            """SELECT count(*)::int AS n, min(m.meeting_date) AS since FROM meetings m JOIN boards bo ON bo.id=m.board_id
                 LEFT JOIN joint_meetings jm ON jm.meeting_id=m.id
                 JOIN meeting_summaries s ON s.meeting_id=coalesce(jm.held_with, m.id)
                WHERE m.town_slug=%s AND bo.slug = ANY(%s) AND m.meeting_date > %s""",
            (town_slug, boards, p["as_of"])).fetchone()
        if r["n"] >= PROFILE_AFTER_MEETINGS:
            out.append({"kind": "board_profile", "key": b["slug"], "title": b.get("name") or b["slug"],
                        "href": f"/boards/{b['slug']}", "written_at": str(p["as_of"]), "behind": r["n"],
                        "since": str(r["since"]), "detail": f"{r['n']} summarized meetings since", "rank": None,
                        "next_date": None})
    return out


def ledger(conn, town_slug: str, towns_dir: Path | None = None) -> list[dict]:
    rows = [dict(r) for r in conn.execute(
        "SELECT kind, key, title, href, written_at, behind, since, detail, rank, next_date FROM ai_freshness "
        "WHERE town_slug=%s ORDER BY rank NULLS LAST, since", (town_slug,)).fetchall()]
    if towns_dir is not None:
        rows += board_rows(conn, towns_dir, town_slug)
    return rows


def urgent(rows: list[dict], *, now: datetime | None = None, today: date | None = None) -> list[dict]:
    """Topic layers that matter now and have been behind for a while."""
    now = now or datetime.now(timezone.utc)
    today = today or now.date()
    soon = (today + timedelta(days=ALERT_DECISION_DAYS)).isoformat()
    out = []
    for r in rows:
        if r["kind"] not in ("dossier", "story", "roadmap") or r["since"] is None:
            continue
        five = r["rank"] is not None and r["rank"] <= FIVE
        deciding = bool(r["next_date"]) and today.isoformat() <= r["next_date"][:10] <= soon
        if (five or deciding) and now - r["since"] > timedelta(days=ALERT_AFTER_DAYS):
            out.append({**r, "why": f"in the Five (#{r['rank']})" if five else f"decision due {r['next_date'][:10]}"})
    return out


WORD = {"dossier": "page", "story": "story", "roadmap": "decision path"}


def alert(settings, town, conn, *, now: datetime | None = None) -> dict:
    """Send the alert when the list of urgent rows changed since the last one. Returns what was found and sent."""
    from . import notify

    rows = urgent(ledger(conn, town.slug), now=now)
    keys = sorted(f"{r['kind']}:{r['key']}" for r in rows)
    prev = conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key='freshness_alert'",
                        (town.slug,)).fetchone()
    if prev and sorted(prev["value"].get("keys") or []) == keys:
        return {"urgent": len(rows), "sent": False}
    conn.execute("""INSERT INTO app_settings (town_slug, key, value) VALUES (%s, 'freshness_alert', %s)
                    ON CONFLICT (town_slug, key) DO UPDATE SET value=EXCLUDED.value""",
                 (town.slug, Jsonb({"keys": keys, "at": (now or datetime.now(timezone.utc)).isoformat()})))
    conn.commit()
    if not rows:
        return {"urgent": 0, "sent": False}
    lines = [f"- {r['title']} ({r['why']}): {WORD[r['kind']]} behind by {r['detail']}" for r in rows[:12]]
    notify.send(settings, settings.ntfy_topic_logs,
                "\n".join(lines) + "\n\nRefresh the town data to rewrite them (Admin → What's behind lists them).",
                title=f"{town.name}: {len(rows)} topic section{'s' if len(rows) != 1 else ''} behind the record",
                tags=["hourglass"])
    return {"urgent": len(rows), "sent": True}


# ---------------- tonight's slice: a daily token allowance, not a weekly spike (design doc §7) ----------------

COOLDOWN_DAYS = 7          # a topic page is rewritten at most once a week...
COOLDOWN_FIVE_DAYS = 7     # ...the Five too: boards meet weekly at most (a decision within 7 days still jumps the queue)
STARVE_DAYS = 21           # behind this long: up one tier, so low-ranked topics don't wait forever
DEFAULT_ALLOWANCE = {"daily_tokens": 120_000, "auto_tiers": ["high"]}
EST_PER_EVIDENCE = 90      # tokens per evidence record in a dossier task (ai/topic_passes.evidence, capped)
FULL_EVERY_DAYS = 30       # between full rewrites, new meeting items alone get the partial pass (ai/latest.py)
EST_LATEST = 4_000         # tokens for one partial pass: a few items in, The latest + next step out


def allowance(conn, town_slug: str) -> dict:
    """app_settings `ai_allowance`: daily_tokens and the tiers spent without asking (CLAUDE.md: ask before medium/low)."""
    r = conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key='ai_allowance'", (town_slug,)).fetchone()
    return {**DEFAULT_ALLOWANCE, **((r and r["value"]) or {})}


def set_allowance(conn, town_slug: str, *, daily_tokens: int | None = None, auto_tiers: list[str] | None = None) -> dict:
    cur = allowance(conn, town_slug)
    if daily_tokens is not None:
        cur["daily_tokens"] = max(0, int(daily_tokens))
    if auto_tiers is not None:
        cur["auto_tiers"] = [t for t in auto_tiers if t in ("high", "medium", "low")]
    conn.execute("""INSERT INTO app_settings (town_slug, key, value) VALUES (%s, 'ai_allowance', %s)
                    ON CONFLICT (town_slug, key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()""",
                 (town_slug, Jsonb(cur)))
    conn.commit()
    return cur


def _estimate(conn, town_slug: str, topic_id: str, data: dict, layers: list[str]) -> int:
    """Rough tokens (in + out) for rewriting the given layers of one topic."""
    from .ai.budget import OUT_DEFAULT, TASK_OVERHEAD, tok
    from .ai.topic_passes import EVIDENCE_CAP

    n = conn.execute("SELECT count(*)::int AS n FROM topic_mentions WHERE town_slug=%s AND topic_id=%s AND status='accepted'",
                     (town_slug, topic_id)).fetchone()["n"]
    page = tok(len(str({k: v for k, v in (data or {}).items() if k not in ("story", "roadmap")})))
    dossier = min(n, EVIDENCE_CAP) * EST_PER_EVIDENCE + page + TASK_OVERHEAD["dossiers"] + OUT_DEFAULT["dossiers"]
    if layers == ["latest"]:
        return EST_LATEST
    total = dossier if "dossier" in layers else 0
    if "roadmap" in layers:
        total += min(n, 160) * 60 + TASK_OVERHEAD["roadmaps"] + OUT_DEFAULT["roadmaps"]
    if "story" in layers:
        total += dossier + 3000      # the story reads items with their discussion notes: about a dossier's size
    return total


def queue(conn, town_slug: str, *, now: datetime | None = None, today: date | None = None) -> list[dict]:
    """Topics with a layer to rewrite, best first: jump-the-queue (a decision within 7 days with material evidence
    since, or editor additions; votes are too common to jump, they count as material evidence), then tier, then how long it has been behind. Each with its layers,
    a token estimate and whether the cool-down holds it back."""
    from .ai.budget import TIER_RANK, dossier_gate

    now = now or datetime.now(timezone.utc)
    today = today or now.date()
    gate = dossier_gate(conn, town_slug)
    rows = ledger(conn, town_slug)
    behind: dict[str, dict] = {}
    for r in rows:
        if r["kind"] in ("dossier", "story", "roadmap"):
            behind.setdefault(r["key"], {})[r["kind"]] = r
    out = []
    for tid in set(behind) | {t for t, g in gate.items() if g["due"]}:
        g = gate.get(tid)
        layers = [k for k in ("dossier", "roadmap", "story") if k in behind.get(tid, {})]
        if "dossier" in layers and not (g and g["due"]):
            layers.remove("dossier")          # the gate says wait for more evidence
        if g and g["due"] and "dossier" not in layers:
            layers.insert(0, "dossier")
        t = conn.execute("SELECT title, dossier_at, data FROM topics WHERE town_slug=%s AND topic_id=%s",
                         (town_slug, tid)).fetchone()
        if t is None or not layers:
            continue
        rm = (t["data"] or {}).get("roadmap") or {}
        if "dossier" in layers and rm and rm.get("by") != "human" and "roadmap" not in layers:
            layers.append("roadmap")          # a new page moves its decision path too (roadmap gate: older than the page)
        if (((t["data"] or {}).get("story") or {}).get("by") == "human") and "story" in layers:
            layers.remove("story")
        any_row = next(iter(behind.get(tid, {}).values()), None)
        rank = (g or {}).get("rank") or (any_row or {}).get("rank") or 999
        since = min((r["since"] for r in behind.get(tid, {}).values() if r["since"]), default=None)
        tier = (g or {}).get("tier") or ("high" if rank <= FIVE else "medium" if rank <= 15 else "low")
        if since and now - since > timedelta(days=STARVE_DAYS) and tier != "high":
            tier = "medium" if tier == "low" else "high"
        nd = ((t["data"] or {}).get("next_deadline") or {}).get("date") or ""
        jump = []
        if nd and today.isoformat() <= nd[:10] <= (today + timedelta(days=ALERT_DECISION_DAYS)).isoformat() and since:
            jump.append(f"decision due {nd[:10]}")
        if g and "editor additions" in " ".join(g["why"]):
            jump.append("editor additions")
        cool = COOLDOWN_FIVE_DAYS if rank <= FIVE else COOLDOWN_DAYS
        cooling = bool(t["dossier_at"] and now - t["dossier_at"] < timedelta(days=cool) and not jump)
        # Partial pass (design doc §7.4): only new meeting items, a story to update, and the page written within
        # FULL_EVERY_DAYS (or still cooling) -> refresh The latest + next step instead of rewriting everything.
        story = (t["data"] or {}).get("story") or {}
        items_only = bool(g and not g.get("never") and not g.get("editor") and (g.get("new") or {}).get("n")
                          and g["new"]["n"] == g["new"]["items"])
        recent = bool(t["dossier_at"] and now - t["dossier_at"] < timedelta(days=FULL_EVERY_DAYS))
        if story and story.get("by") != "human" and not jump and (cooling or (items_only and recent)) \
                and _latest_due(conn, town_slug, tid, story):
            layers, cooling = ["latest"], False
        out.append({"topic_id": tid, "title": t["title"], "rank": rank if rank < 999 else None, "tier": tier,
                    "layers": layers, "jump": jump, "cooling": cooling, "since": since,
                    "tokens": _estimate(conn, town_slug, tid, t["data"], layers),
                    "why": (g or {}).get("why") or [r["detail"] for r in behind.get(tid, {}).values()]})
    far = datetime.max.replace(tzinfo=timezone.utc)
    out.sort(key=lambda x: (not x["jump"], TIER_RANK[x["tier"]], x["rank"] or 999, x["since"] or far))
    return out


def _latest_due(conn, town_slug: str, topic_id: str, story: dict) -> bool:
    """A material meeting item newer than the story's Latest (written_at, or latest_at after a partial pass)."""
    at = max(x for x in (story.get("written_at"), story.get("latest_at"), "") if x is not None) or None
    return bool(conn.execute(
        """SELECT 1 FROM topic_mentions WHERE town_slug=%s AND topic_id=%s AND status='accepted' AND material
             AND source='meeting_item' AND created_at > coalesce(%s::timestamptz, '-infinity') LIMIT 1""",
        (town_slug, topic_id, at)).fetchone())


def tonight(conn, town_slug: str, *, now: datetime | None = None, store: bool = True) -> dict:
    """Tonight's slice of the queue: auto tiers (and anything that jumps the queue) up to the daily allowance.
    The rest waits; medium/low beyond the auto tiers are listed as `ask` (CLAUDE.md: ask before catch-up).
    Stored as app_settings `freshness_tonight` for `topics export --tonight` and Admin → Pipeline."""
    now = now or datetime.now(timezone.utc)
    allow = allowance(conn, town_slug)
    q = queue(conn, town_slug, now=now)
    picked, ask, waiting, spent = [], [], [], 0
    for x in q:
        if x["cooling"]:
            waiting.append({**x, "wait": "rewritten recently"})
        elif not x["jump"] and x["tier"] not in allow["auto_tiers"]:
            ask.append(x)
        elif spent + x["tokens"] > allow["daily_tokens"] and picked:   # the night's first pick always goes
            waiting.append({**x, "wait": "over tonight's allowance"})
        else:
            picked.append(x)
            spent += x["tokens"]
    slim = lambda xs: [{k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in x.items()} for x in xs]  # noqa: E731
    out = {"date": now.date().isoformat(), "allowance": allow, "tokens": spent, "topics": slim(picked),
           "ask": slim(ask[:30]), "waiting": slim(waiting[:30]), "queue": len(q)}
    if store:
        conn.execute("""INSERT INTO app_settings (town_slug, key, value) VALUES (%s, 'freshness_tonight', %s)
                        ON CONFLICT (town_slug, key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()""",
                     (town_slug, Jsonb(out)))
        conn.commit()
    return out


def tonight_topics(conn, town_slug: str, layer: str) -> list[str]:
    """Topic ids in the stored slice that need this layer (dossier, roadmap, story or latest); [] if none is stored."""
    r = conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key='freshness_tonight'", (town_slug,)).fetchone()
    return [t["topic_id"] for t in ((r and r["value"]) or {}).get("topics", []) if layer in t["layers"]]
