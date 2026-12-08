"""towndigest CLI.

  towndigest migrate                       apply db/migrations and sync towns/*.yaml
  towndigest run --town southborough-ma [--sources agendacenter,vacancies] [--since-days 180] [--ahead-days 14]
  towndigest serve [--port 8077]           migrate, then scheduler + Run-now API (what Docker runs)
  towndigest towns                         list configured towns and their sources
  towndigest unpause --town X --source agendacenter   resume a source paused after connection refusals
  towndigest summarize --town X [--since-days 21]   AI summaries for changed meetings (+ Claude Desktop import/export)
  towndigest digest --town X [--end 2026-12-05] [--no-push]   weekly digest + topic updates (+ ntfy push)
  towndigest extract <file-or-url>         text of a PDF, OCR'ing scanned pages (JSON)
  towndigest extract --missing --town X [--dry-run]   re-read stored PDFs that came back (nearly) empty
"""
from __future__ import annotations

import argparse
import logging
import sys
import threading

from . import db
from .config import Settings, load_towns
from .runner import run_town, to_json


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="towndigest")
    p.add_argument("-v", "--verbose", action="store_true")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("migrate")
    sub.add_parser("towns")
    r = sub.add_parser("run")
    r.add_argument("--town", required=True)
    r.add_argument("--sources", default="")
    r.add_argument("--since-days", type=int)
    r.add_argument("--ahead-days", type=int)
    r.add_argument("--backfill", action="store_true", help="mark the run as a backfill")
    up = sub.add_parser("unpause", help="clear a source paused after the site refused connections")
    up.add_argument("--town", required=True)
    up.add_argument("--source", required=True)
    sm = sub.add_parser("summarize")
    sm.add_argument("--town", required=True)
    sm.add_argument("--since-days", type=int, default=21)
    dg = sub.add_parser("digest")
    dg.add_argument("--town", required=True)
    dg.add_argument("--end", help="last day of the week (YYYY-MM-DD); default today")
    dg.add_argument("--no-push", action="store_true")
    ex = sub.add_parser("extract", help="text of a PDF (OCR for scans), or re-read stored PDFs with missing text")
    ex.add_argument("target", nargs="?", help="a PDF file or URL")
    ex.add_argument("--town")
    ex.add_argument("--missing", action="store_true", help="re-read stored PDFs whose text looks missing")
    ex.add_argument("--doc", type=int, action="append", default=[], help="re-read this document id (repeatable)")
    ex.add_argument("--dry-run", action="store_true")
    ex.add_argument("--limit", type=int, default=200)
    ex.add_argument("--no-text", action="store_true", help="with a file/URL: print only the per-page summary")
    s = sub.add_parser("serve")
    s.add_argument("--port", type=int, default=8077)
    s.add_argument("--no-scheduler", action="store_true")
    a = p.parse_args(argv)

    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    settings = Settings.from_env()
    towns = load_towns(settings.towns_dir)

    if a.cmd == "towns":
        for t in towns.values():
            print(f"{t.slug}: {t.name}, {t.state} — ingest '{t.schedule.ingest_cron}' ({t.timezone})")
            for src in t.sources:
                print(f"   - {src.id} [{src.type}]{'' if src.enabled else ' (disabled)'}")
        return 0

    if a.cmd == "extract" and a.target:
        # Stand-alone: no database needed.
        from .extract import extract_target

        out = extract_target(a.target)
        if a.no_text:
            out.pop("text")
        print(to_json(out))
        return 0 if out.get("text_method") != "none" else 1

    _migrate(settings, towns)
    if a.cmd == "migrate":
        return 0

    if a.cmd == "run":
        town = towns.get(a.town)
        if town is None:
            print(f"unknown town {a.town!r}; have {list(towns)}", file=sys.stderr)
            return 2
        result = run_town(settings, town, trigger="backfill" if a.backfill else "cli",
                          sources=[x for x in a.sources.split(",") if x] or None,
                          since_days=a.since_days, ahead_days=a.ahead_days)
        print(to_json(result))
        return 0 if result["status"] == "ok" else 1

    if a.cmd == "unpause":
        with db.connect(settings.database_url) as conn:
            n = conn.execute("DELETE FROM source_state WHERE town_slug=%s AND source_id=%s AND key='paused_until'",
                             (a.town, a.source)).rowcount
        print(f"{a.source}: {'unpaused' if n else 'was not paused'}")
        return 0

    if a.cmd in ("summarize", "digest"):
        from datetime import date as _date

        from .ai.pipeline import digest_step, summarize_step

        town = towns.get(a.town)
        if town is None:
            print(f"unknown town {a.town!r}; have {list(towns)}", file=sys.stderr)
            return 2
        if a.cmd == "summarize":
            out = summarize_step(settings, town, since_days=a.since_days)
        else:
            out = digest_step(settings, town, end=_date.fromisoformat(a.end) if a.end else None, notify_push=not a.no_push)
        print(to_json(out))
        return 0

    if a.cmd == "extract":
        from .extract import find_unread, reextract
        from .http import PoliteClient

        town = towns.get(a.town or "")
        if town is None or not (a.missing or a.doc):
            print("extract needs a file/URL, or --town with --missing or --doc", file=sys.stderr)
            return 2
        with db.connect(settings.database_url) as conn:
            if a.doc:
                docs = conn.execute(
                    """SELECT id, kind, title, url, chars, body, meta, text_path, meeting_id FROM documents
                        WHERE town_slug=%s AND id = ANY(%s) ORDER BY id""", (town.slug, a.doc)).fetchall()
            else:
                docs = find_unread(conn, town.slug)[:a.limit]
            with PoliteClient(min_interval=town.http.min_interval_seconds, retries=town.http.retries) as http:
                results = reextract(conn, http, settings.data_dir, town.slug, docs, dry_run=a.dry_run)
        print(to_json({"candidates": len(docs), "results": results}))
        return 0 if all(r["status"] != "error" for r in results) else 1

    if a.cmd == "serve":
        from .api import serve
        from .scheduler import Scheduler

        sched = None if a.no_scheduler else Scheduler(settings, towns)
        if sched:
            threading.Thread(target=sched.run_forever, daemon=True, name="scheduler").start()
        serve(settings, towns, sched, port=a.port)
        return 0
    return 2


def _migrate(settings: Settings, towns) -> None:
    with db.connect(settings.database_url) as conn:
        applied = db.migrate(conn, settings.migrations_dir)
        if applied:
            logging.info("applied migrations: %s", ", ".join(applied))
        for t in towns.values():
            db.sync_town(conn, t, settings.towns_dir)


if __name__ == "__main__":
    raise SystemExit(main())
