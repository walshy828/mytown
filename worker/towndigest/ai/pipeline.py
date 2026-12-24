"""AI steps run after collection (summaries) and weekly (digest)."""
from __future__ import annotations

import logging
import os
from datetime import date, datetime
from zoneinfo import ZoneInfo

from .. import db, notify
from ..config import Settings, Town
from .claude_desktop import export_for_claude, import_from_claude
from .digest import run_digest
from .providers import AIError, get_provider
from ..topics import propose_unknown
from .summarize import summarize_pending

log = logging.getLogger(__name__)


def local_today(town: Town) -> date:
    return datetime.now(ZoneInfo(town.timezone)).date()


def summarize_step(settings: Settings, town: Town, *, since_days: int = 21, provider=None, today: date | None = None,
                   progress=None) -> dict:
    """Import Claude Desktop files, summarize changed meetings with the API provider (if configured),
    then refresh the Claude Desktop export with whatever still needs a summary."""
    today = today or local_today(town)
    out: dict = {}
    with db.connect(settings.database_url) as conn:
        if progress:
            progress.detail("importing Claude Desktop files")
        out["claude_desktop"] = import_from_claude(conn, settings, town)
        provider = provider or get_provider("meeting")
        if provider is None:
            out["api"] = "no API provider configured (set AI_PROVIDER and its key); Claude Desktop only"
        else:
            limit = int(os.environ.get("AI_MAX_MEETINGS_PER_RUN", "30"))
            out["api"] = summarize_pending(conn, provider, town.slug, town.name, today=today,
                                           since_days=since_days, limit=limit, progress=progress)
        propose_unknown(conn, town.slug)   # matters that keep coming back go to the review queue
        conn.commit()
        if progress:
            progress.detail("exporting what still needs a summary for Claude Desktop")
        out["pending_for_claude"] = export_for_claude(conn, settings, town, today=today, since_days=since_days)
    api = out["api"] if isinstance(out["api"], dict) else {}
    if api.get("errors"):
        notify.send(settings, settings.ntfy_topic_alerts,
                    "\n".join(f"- meeting {e['meeting_id']}: {e['error'][:160]}" for e in api["errors"][:6]),
                    title=f"{town.name} AI summaries: {len(api['errors'])} failed", priority=3, tags=["robot"])
    return out


def digest_step(settings: Settings, town: Town, *, end: date | None = None, provider=None, notify_push: bool = True) -> dict:
    provider = provider or get_provider("digest")
    if provider is None:
        return {"skipped": "no API provider configured; write the digest with Claude Desktop (see data/<town>/for-claude/README.md)"}
    with db.connect(settings.database_url) as conn:
        try:
            return run_digest(conn, settings, town, provider, end=end or local_today(town), notify_push=notify_push)
        except AIError as e:
            conn.rollback()
            notify.send(settings, settings.ntfy_topic_alerts, str(e)[:400], title=f"{town.name} digest failed", priority=4)
            raise
