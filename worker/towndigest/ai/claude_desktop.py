"""Claude Desktop hand-off: summaries made outside the app, in the same format.

Export (written on every summarize run):
  DATA_DIR/<town>/for-claude/
    README.md                     instructions Claude Desktop follows
    schemas/meeting_summary.schema.json, schemas/weekly_digest.schema.json
    pending_meetings.json         meetings that need a summary, with paths to their raw text
Import (read on every summarize run):
  DATA_DIR/<town>/inbox/summaries/*.json
    {"type": "meeting_summary", "meeting_id": 123, "summary": {...MeetingSummary...}}
    {"type": "weekly_digest", "week": "2026-W49", "end": "2026-12-05", "digest": {...WeeklyDigest...}}
  Valid files move to imported/, invalid ones to rejected/ with a .error.txt explaining why.
"""
from __future__ import annotations

import json
import shutil
from datetime import date, timedelta

from pydantic import ValidationError

from ..config import Settings, Town
from .digest import store_digest, week_range
from .schemas import MeetingSummary, WeeklyDigest, strict_schema
from .summarize import input_hash, meetings_needing_summary

README = """\
# {town} Town Dashboard — instructions for Claude Desktop

You can write meeting summaries and weekly digests for the dashboard. The app imports them
on its next run (daily at the ingest time, or when someone clicks Run now).

## Meeting summaries
1. Open `pending_meetings.json`. Each entry lists a meeting (id, board, date) and the raw text files
   for it under `../raw/` (agenda, minutes, transcript, packet).
2. Read the files for one meeting. Transcripts are automatic captions: names and numbers are often
   wrong, so check them against the agenda or minutes.
3. Write `../inbox/summaries/meeting-<id>.json`:
   `{{"type": "meeting_summary", "meeting_id": <id>, "summary": {{ ... }}}}`
   where `summary` matches `schemas/meeting_summary.schema.json` exactly (every field present; use
   null or [] when unknown).

## Weekly digest
Write `../inbox/summaries/digest-<YYYY-Www>.json`:
`{{"type": "weekly_digest", "week": "2026-W49", "end": "2026-12-05", "digest": {{ ... }}}}`
matching `schemas/weekly_digest.schema.json`. `end` is the last day of the 7-day week covered.

## Style
Plain English for residents. Neutral: report what each side said; never give voting advice.
Mark estimates. Don't invent votes, amounts, dates or names. Every item should say which meeting it
came from (meeting_ids) and, for meetings, the transcript timestamps (h:mm:ss).
"""


def export_for_claude(conn, settings: Settings, town: Town, *, today: date, since_days: int = 21) -> int:
    root = settings.data_dir / town.slug / "for-claude"
    (root / "schemas").mkdir(parents=True, exist_ok=True)
    (settings.data_dir / town.slug / "inbox" / "summaries").mkdir(parents=True, exist_ok=True)
    (root / "README.md").write_text(README.format(town=town.name))
    (root / "schemas" / "meeting_summary.schema.json").write_text(json.dumps(strict_schema(MeetingSummary), indent=2))
    (root / "schemas" / "weekly_digest.schema.json").write_text(json.dumps(strict_schema(WeeklyDigest), indent=2))
    pending = meetings_needing_summary(conn, town.slug, today - timedelta(days=since_days), today, "claude_desktop")
    out = []
    for m in pending:
        files = conn.execute(
            "SELECT kind, text_path, url FROM documents WHERE meeting_id=%s AND text_path IS NOT NULL ORDER BY kind",
            (m["id"],)).fetchall()
        out.append({"meeting_id": m["id"], "board": m["board"], "date": str(m["meeting_date"]),
                    "files": [{"kind": f["kind"], "path": "../" + f["text_path"].split("/", 1)[1], "source_url": f["url"]}
                              for f in files]})
    (root / "pending_meetings.json").write_text(json.dumps(out, indent=2))
    return len(out)


def import_from_claude(conn, settings: Settings, town: Town) -> dict:
    inbox = settings.data_dir / town.slug / "inbox" / "summaries"
    inbox.mkdir(parents=True, exist_ok=True)
    imported, rejected = [], []
    for path in sorted(inbox.glob("*.json")):
        try:
            obj = json.loads(path.read_text())
            kind = obj.get("type")
            if kind == "meeting_summary":
                _import_meeting(conn, town, obj)
            elif kind == "weekly_digest":
                _import_digest(conn, settings, town, obj)
            else:
                raise ValueError("'type' must be meeting_summary or weekly_digest")
            conn.commit()
            _move(path, inbox / "imported")
            imported.append(path.name)
        except (ValueError, KeyError, ValidationError, json.JSONDecodeError) as e:
            conn.rollback()
            dest = _move(path, inbox / "rejected")
            dest.with_suffix(".error.txt").write_text(f"{type(e).__name__}: {e}\n")
            rejected.append({"file": path.name, "error": str(e)[:300]})
    return {"imported": imported, "rejected": rejected}


def _import_meeting(conn, town: Town, obj: dict) -> None:
    from .summarize import store_summary

    mid = int(obj["meeting_id"])
    row = conn.execute(
        """SELECT (SELECT json_agg(json_build_object('kind', d.kind, 'hash', d.content_hash) ORDER BY d.kind, d.id)
                     FROM documents d WHERE d.meeting_id = m.id) AS docs
             FROM meetings m WHERE m.id=%s AND m.town_slug=%s""", (mid, town.slug)).fetchone()
    if row is None:
        raise ValueError(f"meeting {mid} not found for {town.slug}")
    summary = MeetingSummary.model_validate(obj["summary"])
    store_summary(conn, mid, town.slug, summary, source="claude_desktop", provider="claude_desktop",
                  model=obj.get("model"), input_hash=input_hash(row["docs"] or []))


def _import_digest(conn, settings: Settings, town: Town, obj: dict) -> None:
    digest = WeeklyDigest.model_validate(obj["digest"])
    end = date.fromisoformat(obj["end"])
    start, end = week_range(end)
    store_digest(conn, settings, town, digest, week=obj["week"], start=start, end=end, gather_result=None,
                 source="claude_desktop", provider="claude_desktop", model=obj.get("model"))


def _move(path, folder):
    folder.mkdir(exist_ok=True)
    dest = folder / path.name
    if dest.exists():
        dest = folder / f"{path.stem}-{int(path.stat().st_mtime)}{path.suffix}"
    shutil.move(str(path), dest)
    return dest
