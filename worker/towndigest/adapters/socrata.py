"""Shared bits for the Massachusetts open-data (Socrata) sources: a polite JSON query helper and the 'ran recently' check.

No key is needed; an optional app token in SOCRATA_APP_TOKEN raises the shared rate limit. Requests are spaced at least
one second apart and always filter and aggregate on the server, so payloads stay small.
"""
from __future__ import annotations

import os
import time
from datetime import datetime, timedelta, timezone

import httpx

from .. import db
from ..runctx import RunContext

USER_AGENT = "TownDashboard/0.1 (personal civic news reader)"
GAP_SECONDS = 1.0
_last = 0.0


def query(base: str, dataset: str, params: dict[str, str], timeout: float = 120.0) -> list[dict]:
    """GET <base>/resource/<dataset>.json with SoQL params; one request per GAP_SECONDS across the process."""
    global _last
    wait = GAP_SECONDS - (time.monotonic() - _last)
    if wait > 0:
        time.sleep(wait)
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    token = os.environ.get("SOCRATA_APP_TOKEN", "").strip()
    if token:
        headers["X-App-Token"] = token
    try:
        r = httpx.get(f"{base.rstrip('/')}/resource/{dataset}.json", params=params, headers=headers, timeout=timeout,
                      follow_redirects=True)
    finally:
        _last = time.monotonic()
    r.raise_for_status()
    data = r.json()
    if not isinstance(data, list):
        raise ValueError(f"unexpected answer from {dataset}: {str(data)[:200]}")
    return data


def num(v) -> float | None:
    try:
        return None if v in (None, "") else float(v)
    except (TypeError, ValueError):
        return None


def ran_recently(ctx: RunContext, source_id: str, days: int = 7) -> bool:
    """True when this source finished cleanly in the last `days` days and this isn't a custom (chosen-dates) run."""
    if ctx.explicit_window:
        return False
    last = db.get_state(ctx.conn, ctx.town.slug, source_id, "last_ok")
    if not last:
        return False
    try:
        return datetime.now(timezone.utc) - datetime.fromisoformat(last["at"]) < timedelta(days=days)
    except (KeyError, ValueError):
        return False


def stored_rows(ctx: RunContext, sql: str, params: tuple = ()) -> set[tuple]:
    """What a source has stored, to compare before and after a run that rewrites it."""
    return {tuple(r.values()) for r in ctx.conn.execute(sql, params).fetchall()}


def figures_changed(before: set[tuple], after: set[tuple]) -> int:
    """How many figures were added, revised or removed (a revised one counts once)."""
    return max(len(after - before), len(before - after))


def mark_ok(ctx: RunContext, source_id: str) -> None:
    db.set_state(ctx.conn, ctx.town.slug, source_id, "last_ok", {"at": datetime.now(timezone.utc).isoformat()})
    ctx.conn.commit()
