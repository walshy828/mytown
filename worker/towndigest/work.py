"""Agent hand-off files of every kind, in one place: export task files, validate and import what agents wrote.

Used by the CLI and the MCP server. Kinds and their files:
  summaries  summary-in-<meeting>.md   -> summary-out-<meeting>.json      (town-reader, Haiku)
  cards      card-in-<doc>-<part>.md   -> card-out-<doc>-<part>.json      (town-reader, Haiku)
  judge      judge-in-NNN.json         -> judge-out-NNN.json              (town-triage, Haiku)
  reconcile  reconcile-in-NNN.json     -> reconcile-out-NNN.json          (town-triage, Haiku)
  dossier    dossier-in-<topic>.md     -> dossier-out-<topic>.json        (town-writer, Sonnet)
  roadmap    roadmap-in-<topic>.md     -> roadmap-out-<topic>.json        (town-writer, Sonnet)
  story      story-in-<topic>.md       -> story-out-<topic>.json          (town-writer, Sonnet)
  latest     latest-in-<topic>.md      -> latest-out-<topic>.json         (town-reader, Haiku: The latest + next step only)
"""
from __future__ import annotations

import json
import re
from pathlib import Path

KINDS = {
    "summaries": ("summary-out-", "town-reader", "haiku"),
    "cards": ("card-out-", "town-reader", "haiku"),
    "judge": ("judge-out-", "town-triage", "haiku"),
    "reconcile": ("reconcile-out-", "town-triage", "haiku"),
    "dossier": ("dossier-out-", "town-writer", "sonnet"),
    "roadmap": ("roadmap-out-", "town-writer", "sonnet"),
    "story": ("story-out-", "town-writer", "sonnet"),
    "latest": ("latest-out-", "town-reader", "haiku"),
}
OUT_NAME = re.compile(r"(summary-out-\d+|card-out-\d+-\d+|judge-out-\d{3}|reconcile-out-\d{3}|dossier-out-[a-z0-9-]+|roadmap-out-[a-z0-9-]+|story-out-[a-z0-9-]+|latest-out-[a-z0-9-]+)\.json")


def kind_of(path: Path) -> str | None:
    return next((k for k, (prefix, _, _) in KINDS.items() if path.name.startswith(prefix)), None)


def validate(path: Path) -> tuple[list[str], list[str]]:
    """(problems, warnings) for one output file, checked against its input file in the same folder. No database."""
    from . import sweep
    from .ai import cards, handoff
    from .ai import topic_passes as tpass

    kind = kind_of(path)
    if not path.exists():
        return [f"no such file: {path}"], []
    if kind == "summaries":
        return handoff.validate_file(path)
    if kind == "cards":
        return cards.validate_file(path), []
    if kind == "judge":
        return sweep.validate_judge(path), []
    if kind == "reconcile":
        try:
            n = path.name.removeprefix("reconcile-out-")
            return tpass.check_reconcile(json.loads((path.parent / f"reconcile-in-{n}").read_text()),
                                         json.loads(path.read_text())), []
        except (ValueError, FileNotFoundError) as e:
            return [f"{type(e).__name__}: {e}"], []
    if kind == "dossier":
        return tpass.validate_dossier(path), []
    if kind == "roadmap":
        from .ai import roadmap

        return roadmap.validate_roadmap(path), []
    if kind == "story":
        from .ai import story

        return story.validate_story(path), []
    if kind == "latest":
        from .ai import latest

        return latest.validate_latest(path), []
    return ["expected a summary-out, card-out, judge-out, reconcile-out, dossier-out, roadmap-out, story-out or latest-out file"], []


def import_files(conn, town_slug: str, paths: list[Path], *, model: str | None = None) -> dict:
    """Store checked output files. Files with problems are rejected (whole file); the rest are stored."""
    from . import sweep
    from .ai import cards, handoff
    from .ai import topic_passes as tpass

    groups: dict[str, list[Path]] = {}
    out: dict = {}
    for p in paths:
        groups.setdefault(kind_of(p) or "skipped", []).append(p)
    if g := groups.get("summaries"):
        out["summaries"] = handoff.import_summaries(conn, town_slug, g, model=model or "claude-haiku")
    if g := groups.get("cards"):
        out["cards"] = cards.import_cards(conn, town_slug, g, model=model or "claude-haiku")
    if g := groups.get("judge"):
        out["judge"] = sweep.import_judge(conn, town_slug, g, model=model or "claude-haiku")
    for p in groups.get("reconcile", []):
        n = p.name.removeprefix("reconcile-out-")
        task, res = json.loads((p.parent / f"reconcile-in-{n}").read_text()), json.loads(p.read_text())
        if problems := tpass.check_reconcile(task, res):
            out.setdefault("rejected", []).append({"file": p.name, "error": "; ".join(problems[:8])})
        else:
            out.setdefault("reconcile", []).append(tpass.import_reconcile(conn, town_slug, task, res,
                                                                          model=model or "claude-haiku"))
    if g := groups.get("dossier"):
        out["dossier"] = tpass.import_dossiers(conn, town_slug, g)
    if g := groups.get("roadmap"):
        from .ai import roadmap

        out["roadmap"] = roadmap.import_roadmaps(conn, town_slug, g)
    if g := groups.get("story"):
        from .ai import story

        out["story"] = story.import_stories(conn, town_slug, g)
    if g := groups.get("latest"):
        from .ai import latest

        out["latest"] = latest.import_latest(conn, town_slug, g, model=model or "town-reader")
    if g := groups.get("skipped"):
        out["skipped"] = [p.name for p in g]
    return out


def export(conn, town, kind: str, out_dir: Path, *, meeting_ids=None, doc_ids=None, topic_ids=None, since=None,
           until=None, high_value: bool = False, redo: bool = False, limit: int | None = None) -> dict:
    """Write task files for one kind of work. Returns {"dir", "tasks", "files"}."""
    from . import sweep
    from .ai import cards, handoff
    from .ai import topic_passes as tpass

    if kind == "summaries":
        res = handoff.export_summaries(conn, town.slug, town.name, out_dir, meeting_ids=meeting_ids, since=since,
                                       until=until, redo=redo, limit=limit)
    elif kind == "cards":
        res = cards.export_cards(conn, town.slug, town.name, out_dir, doc_ids=doc_ids, high_value=high_value,
                                 limit=limit, redo=redo)
    elif kind == "judge":
        res = sweep.export_judge(conn, town.slug, out_dir, topic_ids=topic_ids, limit=limit)
    elif kind == "reconcile":
        res = tpass.export_reconcile(conn, town.slug, out_dir, limit=limit)
    elif kind == "dossier":
        res = tpass.export_dossiers(conn, town.slug, out_dir, topic_ids=topic_ids, limit=limit)
    elif kind == "roadmap":
        from .ai import roadmap

        res = roadmap.export_roadmaps(conn, town.slug, out_dir, topic_ids=topic_ids, redo=redo, limit=limit)
    elif kind == "story":
        from .ai import story

        res = story.export_stories(conn, town.slug, out_dir, topic_ids=topic_ids, redo=redo, limit=limit)
    elif kind == "latest":
        from .ai import latest

        res = latest.export_latest(conn, town.slug, out_dir, topic_ids=topic_ids, limit=limit)
    else:
        raise ValueError(f"kind must be one of {', '.join(KINDS)}")
    files = sorted(p.name for p in out_dir.glob("*-in-*")) if out_dir.exists() else []
    return {"dir": str(out_dir), "tasks": len(res), "files": files}
