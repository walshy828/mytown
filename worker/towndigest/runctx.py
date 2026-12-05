"""Per-run context shared by adapters: DB connection, HTTP client, window and the run log."""
from __future__ import annotations

import logging
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import psycopg

from .config import Town
from .http import PoliteClient

log = logging.getLogger(__name__)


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
