"""What AI-written text is behind the record, and the nightly alert for the pages where that matters
(docs/freshness-and-connections-design.md §6).

The `ai_freshness` view (migration 0051) covers meeting summaries, previews and the topic layers; board profiles
live in the board files, so they are added here from `towns/<slug>/boards/*.yaml` (profile `as_of` against the
board's summarized meetings). The web has the same rule for board profiles (web/src/lib/freshness.ts); keep in step.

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
    from .board_profiles import load_all

    out = []
    for b in load_all(towns_dir, town_slug):
        p = b.get("profile") or {}
        boards = b.get("meeting_boards") or []
        if not p or p.get("by") == "human" or not p.get("as_of") or not boards:
            continue
        r = conn.execute(
            """SELECT count(*)::int AS n, min(m.meeting_date) AS since FROM meetings m JOIN boards bo ON bo.id=m.board_id
                 JOIN meeting_summaries s ON s.meeting_id=m.id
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
                "\n".join(lines) + "\n\nRefresh the town data to rewrite them (Admin → Pipeline lists what's behind).",
                title=f"{town.name}: {len(rows)} topic section{'s' if len(rows) != 1 else ''} behind the record",
                tags=["hourglass"])
    return {"urgent": len(rows), "sent": True}
