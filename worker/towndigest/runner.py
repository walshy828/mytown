"""Run collectors for a town and record the run (the manifest) in Postgres."""
from __future__ import annotations

import json
import logging
import threading
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from psycopg.types.json import Jsonb

from . import db, notify
from .adapters import registry
from .config import Settings, Town
from .http import FetchError, PoliteClient
from .runctx import Progress, RunContext, is_notice

log = logging.getLogger(__name__)

# One run per town at a time (scheduler, API and CLI share this process lock).
_locks: dict[str, threading.Lock] = {}


class AlreadyRunning(RuntimeError):
    pass


PAUSE_HOURS = 12
_REFUSED = ("UNEXPECTED_EOF", "SSL_ERROR_SYSCALL", "Connection reset", "ConnectError", "handshake")


def is_refused(e: Exception) -> bool:
    """Connection dropped during the TLS handshake: a block, not a broken page."""
    return any(s in str(e) for s in _REFUSED)


def _local(iso: str, town: Town) -> str:
    return datetime.fromisoformat(iso).astimezone(ZoneInfo(town.timezone)).strftime("%a %b %-d, %-I:%M %p")


def run_town(settings: Settings, town: Town, *, trigger: str = "cli", sources: list[str] | None = None,
             since_days: int | None = None, ahead_days: int | None = None, since: date | None = None,
             until: date | None = None, label: str | None = None, http=None, today=None, youtube=None,
             lock_key: str | None = None, drain: bool = False, schedule: str | None = None) -> dict:
    """Collect from the town's enabled sources (or only `sources`) and record the run.

    The window is `since_days` back and `ahead_days` ahead of today (defaults: the Agenda Center's lookback and
    lookahead). Giving `since`/`until` dates instead makes a custom run: sources keep to exactly those dates
    rather than widening them with their own look-back settings.
    `lock_key` lets a long run (the document catalog) hold its own lock instead of the town's, so the
    nightly collection still runs beside it."""
    lock = _locks.setdefault(lock_key or town.slug, threading.Lock())
    if not lock.acquire(blocking=False):
        raise AlreadyRunning(f"{town.slug}: a run is already in progress")
    try:
        return _run(settings, town, trigger, sources, since_days, ahead_days, since, until, label,
                    http, today, youtube, drain, schedule)
    finally:
        lock.release()


def _run(settings, town, trigger, sources, since_days, ahead_days, since, until, label, http_override, today,
         youtube, drain=False, schedule=None) -> dict:
    today = today or datetime.now(ZoneInfo(town.timezone)).date()
    agenda_opts = next((s.options for s in town.sources if s.type == "civicplus_agendacenter"), {})
    explicit = since is not None or until is not None
    if since is None:
        since = today - timedelta(days=since_days if since_days is not None else int(agenda_opts.get("lookback_days", 10)))
    if until is None:
        until = today + timedelta(days=ahead_days if ahead_days is not None else int(agenda_opts.get("lookahead_days", 14)))
    if since > until:
        raise ValueError(f"since {since} is after until {until}")
    selected = [s for s in town.sources if s.enabled and (not sources or s.id in sources)]
    adapters = registry()
    options = {"since": since.isoformat(), "until": until.isoformat(), "explicit_window": explicit,
               **({"label": label} if label else {}), **({"sources": sources} if sources else {}),
               **({"schedule": schedule} if schedule else {})}

    http_cm = http_override or PoliteClient(min_interval=town.http.min_interval_seconds, retries=town.http.retries)
    with db.connect(settings.database_url) as conn, db.connect(settings.database_url) as pconn, http_cm as http:
        pconn.autocommit = True     # progress and Stop checks, apart from the adapters' transactions
        db.sync_town(conn, town, settings.towns_dir)
        run_id = conn.execute(
            """INSERT INTO runs (town_slug, trigger, sources, window_since, window_until, options)
               VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""",
            (town.slug, trigger, [s.id for s in selected], since, until, Jsonb(options)),
        ).fetchone()["id"]
        conn.commit()

        progress = Progress(pconn, run_id, [s.id for s in selected])
        progress.flush(force=True)
        ctx = RunContext(town=town, conn=conn, http=http, data_dir=settings.data_dir, since=since, until=until,
                         today=today, youtube=youtube, explicit_window=explicit, progress=progress, drain=drain)
        stopped = False
        for src in selected:
            if stopped or progress.stop_requested():
                stopped = True
                progress.finish(src.id, "stopped", note="not run: the run was stopped")
                continue
            adapter = adapters.get(src.type)
            if adapter is None:
                ctx.error(src.id, f"no adapter for type {src.type!r} yet")
                progress.finish(src.id, "error", errors=1)
                continue
            paused = db.get_state(conn, town.slug, src.id, "paused_until")
            if paused and datetime.fromisoformat(paused["until"]) > datetime.now(timezone.utc):
                ctx.counts[f"{src.id}:paused"] += 1
                note = f"Paused until {_local(paused['until'], town)}: {paused['reason']}"
                ctx.notice(src.id, note)
                progress.finish(src.id, "paused", note=note)
                continue
            log.info("[%s] %s (%s) window %s..%s", town.slug, src.id, src.type, since, until)
            n_items, n_errs = len(ctx.items), len(ctx.errors)
            progress.start(src.id)
            try:
                adapter.collect(ctx, src)
                conn.commit()
                if paused:
                    conn.execute("DELETE FROM source_state WHERE town_slug=%s AND source_id=%s AND key='paused_until'",
                                 (town.slug, src.id))
                    conn.commit()
            except FetchError as e:
                conn.rollback()
                if is_refused(e):
                    # The site is dropping our connections (likely a firewall block). Retrying every run makes a
                    # block last longer, so pause this source and say so instead of hammering it.
                    until_ts = datetime.now(timezone.utc) + timedelta(hours=PAUSE_HOURS)
                    db.set_state(conn, town.slug, src.id, "paused_until",
                                 {"until": until_ts.isoformat(), "reason": "the site is refusing connections from this network"})
                    conn.commit()
                    ctx.error(src.id, f"The site is refusing connections from this network (likely a temporary firewall block). "
                                      f"Paused until {_local(until_ts.isoformat(), town)} so retries don't extend the block.")
                else:
                    ctx.error(src.id, str(e))
            except Exception as e:  # noqa: BLE001
                conn.rollback()
                log.exception("source %s failed", src.id)
                ctx.error(src.id, f"{type(e).__name__}: {e}")
            mine = ctx.errors[n_errs:]
            errs = sum(1 for e in mine if not is_notice(e))
            notes = len(mine) - errs
            if progress.stop_requested():
                stopped = True
            progress.finish(src.id, "error" if errs else "stopped" if stopped else "notice" if notes else "ok",
                            new=len(ctx.items) - n_items, errors=errs or None, notices=notes or None)

        real = [e for e in ctx.errors if not is_notice(e)]
        failed_sources = {e["source"] for e in real}
        ran = [e for e in progress.state["sources"] if e["status"] not in ("stopped", "paused")]
        if stopped:
            status = "stopped"
        elif not real:
            status = "ok"
        else:
            status = "partial" if ctx.items or len(failed_sources) < len(ran) else "failed"
        progress.state.update(current=None, detail=None)
        conn.execute(
            """UPDATE runs SET finished_at=now(), status=%s, counts=%s, items=%s, errors=%s, progress=%s WHERE id=%s""",
            (status, Jsonb(dict(ctx.counts)), Jsonb(ctx.items), Jsonb(ctx.errors), Jsonb(progress.state), run_id),
        )
        conn.commit()

    result = {"run_id": run_id, "town": town.slug, "status": status, "window": [str(since), str(until)],
              "new_items": len(ctx.items), "counts": dict(ctx.counts), "errors": real,
              "notices": [e for e in ctx.errors if is_notice(e)], "items": ctx.items}
    if not drain or result["errors"]:       # a queue run every 20 minutes would flood the log topic
        _notify(settings, town, result, ctx.items)
    result["topic_search"] = _topic_search(settings, town)
    return result


def _topic_search(settings: Settings, town: Town) -> dict:
    """After collecting: make new or changed documents searchable and match them against every topic's search terms.
    No AI here; the matches wait for the next refresh to be judged. Never fails the run."""
    from . import sweep

    try:
        with db.connect(settings.database_url) as conn:
            return sweep.index_new(conn, town.slug)
    except Exception as e:  # noqa: BLE001
        log.exception("topic search after collection failed")
        return {"error": str(e)[:300]}


def _notify(settings: Settings, town: Town, result: dict, items: list[dict]) -> None:
    kinds: dict[str, int] = {}
    for it in items:
        kinds[it["type"]] = kinds.get(it["type"], 0) + 1
    what = ", ".join(f"{n} {k}" for k, n in sorted(kinds.items())) or "nothing new"
    msg = f"{town.name}: {what}. Errors: {len(result['errors'])}. Run #{result['run_id']}."
    notify.send(settings, settings.ntfy_topic_logs, msg, title="Town Dashboard collect", tags=["inbox_tray"])
    if result["errors"]:
        lines = [f"- {e['source']}: {e['error'][:160]}" for e in result["errors"][:8]]
        notify.send(settings, settings.ntfy_topic_alerts, "\n".join(lines),
                    title=f"{town.name} collect: {result['status']}", priority=4, tags=["warning"])


def to_json(result: dict) -> str:
    return json.dumps(result, indent=2, default=str)


def date_or_none(s: str | None) -> date | None:
    return date.fromisoformat(s) if s else None
