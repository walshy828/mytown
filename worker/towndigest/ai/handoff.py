"""Meeting summaries (Pass B) handed to Claude agents, the same way document cards are:

  towndigest summarize --town X --export DIR [--meeting ID ...] [--since D --until D] [--redo] [--limit N]
      writes summary-in-<meeting>.md (instructions + the exact prompt the API path sends), the JSON schema,
      and summaries-manifest.json (input hash + caveats per meeting)
  the agent writes summary-out-<meeting>.json and checks it with
  towndigest summarize --validate DIR/summary-out-<meeting>.json
  towndigest summarize --town X --import DIR/summary-out-*.json
      stores summaries whose meeting documents haven't changed since export (then topic evidence is rebuilt)
"""
from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path

from pydantic import ValidationError

from ..goals import goal_lines
from ..topics import TOPIC_ID
from .cards import number_in_quote
from .prompts import MEETING_SYSTEM
from .schemas import MeetingSummary, strict_schema
from .summarize import (DOCS_JSON, build_meeting_prompt, input_hash, known_topics, meetings_needing_summary,
                        store_summary)

MANIFEST = "summaries-manifest.json"
TIME = re.compile(r"^\d{1,2}:\d{2}(:\d{2})?$")


def _current(conn, town_slug: str, meeting_ids: list[int]) -> list[dict]:
    return conn.execute(
        f"""SELECT m.id, m.meeting_date, b.name AS board, {DOCS_JSON} AS docs, s.input_hash
              FROM meetings m JOIN boards b ON b.id=m.board_id LEFT JOIN meeting_summaries s ON s.meeting_id=m.id
             WHERE m.town_slug=%s AND m.id = ANY(%s)
               AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind IN ('transcript','minutes','agenda'))
             ORDER BY m.meeting_date DESC""", (town_slug, meeting_ids)).fetchall()


def export_summaries(conn, town_slug: str, town_name: str, out_dir: Path, *, meeting_ids: list[int] | None = None,
                     since: date | None = None, until: date | None = None, redo: bool = False,
                     limit: int | None = None, today: date | None = None) -> list[dict]:
    today = today or date.today()
    if meeting_ids:
        todo = []
        for r in _current(conn, town_slug, meeting_ids):
            h = input_hash(r["docs"] or [])
            if redo or r["input_hash"] != h:
                todo.append({**r, "new_hash": h})
    else:
        todo = meetings_needing_summary(conn, town_slug, since or today - timedelta(days=21), until or today, "agent")
    todo = todo[:limit] if limit else todo
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "meeting_summary.schema.json").write_text(json.dumps(strict_schema(MeetingSummary), indent=1))
    mpath = out_dir / MANIFEST
    manifest = json.loads(mpath.read_text()) if mpath.exists() else {}
    topics = known_topics(conn, town_slug)
    (out_dir / SHARED).write_text(_shared(goal_lines(conn, town_slug)))
    written = []
    for m in todo:
        prompt, notes = build_meeting_prompt(conn, m["id"], town_name, topics, goals_in=SHARED)
        (out_dir / f"summary-in-{m['id']}.md").write_text(_instructions(m["id"]) + prompt)
        entry = {"meeting_id": m["id"], "board": m["board"], "date": str(m["meeting_date"]),
                 "input_hash": m["new_hash"], "notes": notes, "chars": len(prompt)}
        manifest[str(m["id"])] = entry
        written.append(entry)
    mpath.write_text(json.dumps(manifest, indent=1))
    return written


SHARED = "summaries-shared.md"   # instructions and TOWN GOALS, read once per agent instead of in every task file
VALIDATE = ("`cd /Users/dpw/Documents/Development/mytown/worker && .venv/bin/python -m towndigest.cli summarize --validate "
            "<this folder>/summary-out-<meeting>.json`")


def _shared(goals: list[str]) -> str:
    return ("# Meeting summaries: instructions for every task in this folder\n\n"
            "Read this file once, before your first summary-in task. Each task file then holds only its meeting.\n\n"
            "For each task summary-in-<meeting>.md write summary-out-<meeting>.json in this folder: one JSON object "
            "matching `meeting_summary.schema.json` (every field present; null or [] when unknown). Follow "
            "docs/ai-writing-guide.md (\"Meeting summary\" and \"Topics\"). Check it with\n"
            f"{VALIDATE}\nand fix what it reports with small edits (don't rewrite the whole file) until it prints OK.\n\n"
            "The documents have been tidied for reading: transcripts carry one [h:mm:ss] mark about every 45 seconds "
            "(use those marks in transcript_times), and running headers, page numbers and extra spaces are gone.\n\n"
            f"## Instructions\n\n{MEETING_SYSTEM}\n\n"
            "## TOWN GOALS (adopted by the Select Board; use these ids in goal_ids)\n\n" + ("\n".join(goals) or "none") + "\n")


def _instructions(mid: int) -> str:
    return (f"# Meeting summary task {mid}\n\n"
            f"Instructions and TOWN GOALS: `{SHARED}` in this folder (read it once, before your first task).\n"
            f"Write `summary-out-{mid}.json`, then run {VALIDATE.replace('<meeting>', str(mid))} until it prints OK.\n\n"
            "## Input\n\n")


def _load(path: Path) -> tuple[str, MeetingSummary]:
    m = re.fullmatch(r"summary-out-(\d+)\.json", path.name)
    if not m:
        raise ValueError("file name must be summary-out-<meeting id>.json")
    obj = json.loads(path.read_text())
    if isinstance(obj, dict) and "summary" in obj and "headline" not in obj:
        obj = obj["summary"]
    return m.group(1), MeetingSummary.model_validate(obj)


def check_summary(s: MeetingSummary, goal_ids: set[str] | None, source_text: str | None) -> tuple[list[str], list[str]]:
    """(problems, warnings). Problems block the import; warnings are for the agent to look at."""
    problems, warnings = [], []
    for i, it in enumerate(s.items, 1):
        where = f"item {i} '{it.title[:50]}'"
        if not TOPIC_ID.match(it.topic_id):
            problems.append(f"{where}: topic_id {it.topic_id!r} must be lowercase kebab-case")
        if goal_ids is not None and (bad := [g for g in it.goal_ids if g not in goal_ids]):
            problems.append(f"{where}: unknown goal ids {bad} (use only ids listed under TOWN GOALS)")
        if bad := [t for t in it.transcript_times if not TIME.match(t)]:
            problems.append(f"{where}: transcript_times {bad} must look like h:mm:ss")
        if it.decision.decide_by and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", it.decision.decide_by):
            problems.append(f"{where}: decide_by {it.decision.decide_by!r} must be YYYY-MM-DD")
        if source_text is not None:
            for a in it.amounts:
                if not a.is_estimate and not number_in_quote(a.amount_usd, source_text):
                    warnings.append(f"{where}: ${a.amount_usd:,.0f} ({a.label}) isn't printed in the documents; "
                                    "check it, or mark it is_estimate if it was said aloud differently")
    from .headlines import check_headline, facts
    if not s.news_headline.strip():
        warnings.append("news_headline is empty: write a short newspaper headline (see the schema)")
    else:
        problems += [f"news_headline: {p}" for p in check_headline(s.news_headline, facts(0, "", "", s.model_dump(mode="json")))]
    for d in s.deadlines:
        if d.date and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d.date):
            problems.append(f"deadline '{d.what[:40]}': date {d.date!r} must be YYYY-MM-DD")
    return problems, warnings


def _input_goals(text: str) -> set[str]:
    block = text.split("TOWN GOALS", 1)[1].split("=====", 1)[0] if "TOWN GOALS" in text else ""
    return {m.group(1) for m in re.finditer(r"^([\w.-]+): ", block, re.M)}


def validate_file(path: Path) -> tuple[list[str], list[str]]:
    """Check a summary-out file against its summary-in input (same folder), without the database."""
    try:
        mid, s = _load(path)
    except (ValueError, ValidationError, json.JSONDecodeError) as e:
        return [f"{type(e).__name__}: {e}"], []
    src = path.parent / f"summary-in-{mid}.md"
    if not src.exists():
        return [f"no summary-in-{mid}.md next to it"], []
    text = src.read_text().split("## Input", 1)[-1]
    goals = _input_goals(text)
    if not goals and (shared := path.parent / SHARED).exists():
        block = shared.read_text().split("## TOWN GOALS", 1)[-1]
        goals = {m.group(1) for m in re.finditer(r"^([\w.-]+): ", block, re.M)}
    return check_summary(s, goals, text)


def import_summaries(conn, town_slug: str, paths: list[Path], *, model: str | None = "claude-haiku") -> dict:
    goal_ids = {r["goal_id"] for r in conn.execute("SELECT goal_id FROM goals WHERE town_slug=%s", (town_slug,))}
    done, rejected = [], []
    for path in paths:
        try:
            mid, s = _load(path)
            entry = json.loads((path.parent / MANIFEST).read_text())[mid]
            cur = _current(conn, town_slug, [int(mid)])
            if not cur:
                raise ValueError(f"meeting {mid} not found for {town_slug}")
            if input_hash(cur[0]["docs"] or []) != entry["input_hash"]:
                raise ValueError("the meeting's documents changed since export; export it again")
            problems, _ = check_summary(s, goal_ids, None)
            if problems:
                raise ValueError("; ".join(problems[:10]))
            s.caveats.extend(n for n in entry.get("notes") or [] if n not in s.caveats)
            store_summary(conn, int(mid), town_slug, s, source="agent", provider="claude", model=model,
                          input_hash=entry["input_hash"])
            from .usage import record
            record(conn, town_slug, "summaries", str(mid), source="agent", model=model, in_chars=entry.get("chars"),
                   out=s.model_dump(mode="json"))
            conn.commit()
            done.append(mid)
        except (KeyError, ValueError, ValidationError, json.JSONDecodeError, FileNotFoundError) as e:
            conn.rollback()
            rejected.append({"file": path.name, "error": f"{type(e).__name__}: {str(e)[:500]}"})
    return {"imported": done, "rejected": rejected}
