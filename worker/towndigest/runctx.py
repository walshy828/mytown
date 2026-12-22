"""Per-run context shared by adapters: DB connection, HTTP client, window, the run log and live progress."""
from __future__ import annotations

import logging
import time
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from .config import Town
from .http import PoliteClient

log = logging.getLogger(__name__)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Progress:
    """The run's live progress in runs.progress, for the admin page: which source it is on, what that source is
    doing, and how each finished source went. Written on its own autocommit connection, so an adapter's
    transaction (or its rollback) never holds it back. Detail lines are written at most every MIN_GAP seconds."""

    MIN_GAP = 1.0
    STOP_CHECK_GAP = 3.0

    def __init__(self, conn: psycopg.Connection | None, run_id: int, source_ids: list[str]):
        self.conn, self.run_id = conn, run_id
        self.state: dict = {"current": None, "detail": None, "done": 0, "total": len(source_ids),
                            "sources": [{"id": s, "status": "waiting"} for s in source_ids]}
        self._written = 0.0
        self._stop_checked = 0.0
        self._stop = False

    LOG_MAX = 80

    def log(self, message: str, level: str = "info") -> None:
        """One line in the run's on-screen log (the last LOG_MAX are kept). level: info | warn | error."""
        lines = self.state.setdefault("log", [])
        lines.append({"t": _now(), "level": level, "msg": message[:300]})
        del lines[:-self.LOG_MAX]
        self.flush()

    def attach(self) -> None:
        """Receive AI provider events (rate limits, retries, account switches) into this run's log and counters."""
        from .ai import events
        events.set_sink(self._on_event)

    def detach(self) -> None:
        from .ai import events
        events.set_sink(None)

    def _on_event(self, kind: str, message: str, **info) -> None:
        if kind == "call":      # a model request just went out: the page shows how long it has been waiting
            self.state["call"] = {"started_at": _now(), "who": info.get("who"), "size": info.get("size"),
                                  "attempt": info.get("attempt"), "attempts": info.get("attempts"),
                                  "timeout": info.get("timeout")}
            self.log(message, "info")
            self.flush(force=True)
            return
        if kind == "call_end":
            self.state["call"] = None
            self.flush(force=True)
            return
        stats = self.state.setdefault("stats", {"retries": 0, "quota": 0, "waits": 0})
        level = "warn"
        if kind == "wait":
            stats["waits"] += 1
            stats["retries"] += 1
            secs = float(info.get("seconds") or 0)
            self.state["call"] = None
            self.state["wait"] = {"until": datetime.fromtimestamp(time.time() + secs, timezone.utc).isoformat(), "why": message}
        elif kind == "retry":
            stats["retries"] += 1
        elif kind in ("quota", "auth"):
            stats["quota"] += 1
            level = "error"
        elif kind == "switch":
            level = "info"
        self.log(message, level)
        self.flush(force=kind in ("wait", "quota", "auth"))

    def queue(self, total: int, unit: str = "items", more: int = 0) -> None:
        """The current step has `total` things to do this run (and `more` that will wait for a later run)."""
        e = self._entry(self.state["current"]) if self.state.get("current") else None
        if e is not None:
            e.update(queue=total, processed=0, unit=unit, more=more or None)
        self.log(f"{total} {unit} to do" + (f"; {more} more wait for a later run" if more else ""))
        self.flush(force=True)

    def item(self, label: str) -> None:
        """Starting the next queued thing: shown as 'N of M: label'."""
        e = self._entry(self.state["current"]) if self.state.get("current") else None
        if e is None:
            return
        n = e.get("processed", 0) + 1
        e["item"], e["item_started_at"] = label, _now()
        self.state["wait"] = None
        self.state["call"] = None
        self.state["detail"] = f"{n} of {e.get('queue', '?')}: {label}"
        self.flush(force=True)

    def done_item(self, text: str | None = None, level: str = "info") -> None:
        e = self._entry(self.state["current"]) if self.state.get("current") else None
        if e is not None:
            e["processed"] = e.get("processed", 0) + 1
            if level == "error":
                e["item_errors"] = e.get("item_errors", 0) + 1
            e["item"] = None
        if text:
            self.log(text, level)
        self.flush(force=True)

    def _entry(self, source_id: str) -> dict:
        for e in self.state["sources"]:
            if e["id"] == source_id:
                return e
        e = {"id": source_id, "status": "waiting"}
        self.state["sources"].append(e)
        return e

    def start(self, source_id: str) -> None:
        self._entry(source_id).update(status="running", started_at=_now())
        self.state.update(current=source_id, detail=None, wait=None)
        self.log(f"Started {source_id}")
        self.flush(force=True)

    def finish(self, source_id: str, status: str, **info) -> None:
        e = self._entry(source_id)
        if "started_at" not in e and status not in ("waiting", "stopped"):
            e["started_at"] = _now()
        e.update(status=status, finished_at=_now(), **{k: v for k, v in info.items() if v is not None})
        self.state["done"] = sum(1 for x in self.state["sources"] if x["status"] not in ("waiting", "running"))
        if status != "waiting":
            self.log(f"Finished {source_id}: {status}" + (f". {info['note']}" if info.get("note") else ""),
                     "error" if status == "error" else "warn" if status == "notice" else "info")
        self.state.update(current=None, detail=None, wait=None)
        self.flush(force=True)

    def detail(self, text: str) -> None:
        self.state["detail"] = text
        self.flush()

    def flush(self, force: bool = False) -> None:
        if self.conn is None:
            return
        now = time.monotonic()
        if not force and now - self._written < self.MIN_GAP:
            return
        self._written = now
        self.state["updated_at"] = _now()     # lets the admin page tell a quiet run from a dead one
        try:
            self.conn.execute("UPDATE runs SET progress=%s WHERE id=%s", (Jsonb(self.state), self.run_id))
        except psycopg.Error:   # progress is a convenience: never let it break a run
            log.warning("could not save run progress", exc_info=True)

    def stop_requested(self) -> bool:
        """Has someone pressed Stop on this run? Asks the database at most every STOP_CHECK_GAP seconds."""
        if self._stop or self.conn is None:
            return self._stop
        now = time.monotonic()
        if now - self._stop_checked >= self.STOP_CHECK_GAP:
            self._stop_checked = now
            try:
                row = self.conn.execute("SELECT stop_requested FROM runs WHERE id=%s", (self.run_id,)).fetchone()
                self._stop = bool(row and row["stop_requested"])
            except psycopg.Error:
                log.warning("could not check for a stop request", exc_info=True)
        return self._stop


@dataclass
class RunContext:
    town: Town
    conn: psycopg.Connection
    http: PoliteClient
    data_dir: Path
    since: date
    until: date
    today: date
    youtube: object | None = None      # injected YouTube client (tests); None = real yt-dlp
    # True when someone chose the dates (a custom run): sources then keep to since..until exactly instead of
    # widening it with their own look-back settings.
    explicit_window: bool = False
    progress: Progress | None = None
    drain: bool = False                # a queue run: YouTube fetches queued videos instead of listing
    counts: Counter = field(default_factory=Counter)
    items: list[dict] = field(default_factory=list)
    errors: list[dict] = field(default_factory=list)

    def item(self, *, source_id: str, kind: str, status: str, title: str | None, url: str,
             meeting_date: date | None = None, board: str | None = None, path: str | None = None,
             chars: int | None = None) -> None:
        """Record a collected item. Only new/changed items go into the run manifest."""
        self.counts[f"{kind}:{status}"] += 1
        if status in ("new", "changed"):
            self.items.append({
                "source": source_id, "type": kind, "status": status, "title": title, "url": url,
                "meeting_date": meeting_date.isoformat() if meeting_date else None,
                "board": board, "path": path, "chars": chars,
            })
            log.info("%s %s %s", status, kind, title or url)

    def error(self, source_id: str, message: str, url: str | None = None) -> None:
        self.counts["errors"] += 1
        self.errors.append({"source": source_id, "error": message, "url": url})
        log.error("%s: %s %s", source_id, message, url or "")

    def notice(self, source_id: str, message: str, url: str | None = None) -> None:
        """Worth knowing, nothing broken: a file too large to read, a rate limit the source is waiting out.
        Listed with the run's errors (level "notice") but does not make the run partial or send an alert."""
        self.counts["notices"] += 1
        self.errors.append({"source": source_id, "error": message, "url": url, "level": "notice"})
        log.warning("%s: %s %s", source_id, message, url or "")

    def step(self, text: str) -> None:
        """What the current source is doing, in a few words (shown live on the admin page)."""
        if self.progress:
            self.progress.detail(text)

    def should_stop(self) -> bool:
        """True once someone pressed Stop on this run. Long loops check it and end early, keeping what they did."""
        return bool(self.progress and self.progress.stop_requested())


def is_notice(e: dict) -> bool:
    return e.get("level") == "notice"
