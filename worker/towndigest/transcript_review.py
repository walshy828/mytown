"""Review an enhanced transcript's speakers before it is imported (Admin → Transcripts).

The Mac tool writes `transcribe-out-<meeting>-<video>.json` (and a `names-<meeting>-<video>.json` template) into a folder
under DATA_DIR/enhanced-transcripts/. The admin page lists those files, shows each speaker's turns beside the meeting video,
and an editor puts names (and roles) in the names file; Import then does what
`towndigest transcribe --import FILE --names NAMES` does.

Only files under DATA_DIR/enhanced-transcripts/ that are named transcribe-out-<meeting>-<video>.json are ever read or
written; the web app passes the path relative to that folder.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
from pathlib import Path

from . import enhanced_transcripts as et
from . import speaker_roles, speaker_voices
from .speaker_edits import NAME_MAX, ROLE_MAX, _NAME_OK

_OUT = re.compile(r"^transcribe-out-(\d+)-([\w-]{6,20})\.json$")
_VIDEO = re.compile(r"^[\w-]{6,20}$")
TURN_GAP = 2.0            # seconds of another voice (or silence) that ends a turn
SNIPPET = 220
_cache: dict[str, tuple[float, dict]] = {}


def _root(data_dir: Path) -> Path:
    return data_dir / "enhanced-transcripts"


def resolve(data_dir: Path, rel: str) -> Path:
    """The output file a relative path names, or ValueError. No path may leave the enhanced-transcripts folder."""
    root = _root(data_dir).resolve()
    p = (root / rel).resolve()
    if root not in p.parents or not _OUT.match(p.name) or not p.is_file():
        raise ValueError("not a transcribe-out file in the enhanced-transcripts folder")
    return p


def names_path(out_path: Path) -> Path:
    m = _OUT.match(out_path.name)
    return out_path.with_name(f"names-{m[1]}-{m[2]}.json")


def read_names(out_path: Path) -> dict:
    p = names_path(out_path)
    if not p.exists():
        return {}
    try:
        d = json.loads(p.read_text())
    except json.JSONDecodeError as e:
        raise ValueError(f"{p.name} is not valid JSON: {e}") from e
    if not isinstance(d, dict):
        raise ValueError(f"{p.name} must be an object of SPEAKER_xx entries")
    return d


def _turns(segments: list[dict]) -> list[list]:
    """Consecutive segments of one voice joined into turns: [speaker, start_s, end_s, text]."""
    out: list[list] = []
    for s in segments:
        spk = s.get("spk") or ""
        if out and out[-1][0] == spk and s["s"] - out[-1][2] <= TURN_GAP:
            out[-1][2] = max(out[-1][2], s.get("e", s["s"]))
            out[-1][3] += " " + s["text"].strip()
        else:
            out.append([spk, s["s"], s.get("e", s["s"]), s["text"].strip()])
    for t in out:
        t[1], t[2] = round(t[1], 1), round(t[2], 1)
        if len(t[3]) > SNIPPET:
            t[3] = t[3][:SNIPPET].rsplit(" ", 1)[0] + "…"
    return out


def _load(path: Path) -> dict:
    """The slim view of one output file (its words and voice embeddings are dropped), cached until the file changes."""
    key, mtime = str(path), path.stat().st_mtime
    hit = _cache.get(key)
    if hit and hit[0] == mtime:
        return hit[1]
    out = et.load_out(path)
    slim = {
        "meeting_id": out["meeting_id"], "video_id": out["video_id"], "board": out.get("board"), "date": out.get("date"),
        "duration_s": out.get("duration_s"), "created": out.get("created"),
        "diarized": bool(out["engine"].get("diarizer")),
        "speakers": out.get("speakers") or {}, "hints": out.get("speaker_hints") or {},
        "emb": out.get("speaker_embeddings") or {}, "n_segments": len(out["segments"]),
        "turns": _turns(out["segments"]),
    }
    _cache[key] = (mtime, slim)
    return slim


def _state(conn, town_slug: str, slim: dict) -> str:
    d = conn.execute("SELECT meta->>'created' AS created FROM documents WHERE town_slug=%s AND external_key=%s",
                     (town_slug, f"whisper:{slim['video_id']}")).fetchone()
    if not d:
        return "new"
    return "imported" if d["created"] == slim["created"] else "newer"     # newer: a re-run since the last import


# ---------------- working files: what an imported transcript no longer needs ----------------

# Per-meeting files the Mac run and the speaker steps leave beside the output, and the folder of cached audio / words.
_PER_MEETING = ("transcribe-out", "transcribe-job", "names", "compare", "review", "speakers-in", "speakers-out")


def _size(p: Path) -> int:
    if p.is_file():
        return p.stat().st_size
    return sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) if p.is_dir() else 0


def working_files(path: Path, slim: dict) -> list[Path]:
    """Everything the Mac run left for this meeting+video next to `path`: the output, job, names, compare / review /
    speaker digest files, and work/<video_id>/ (the audio, 16 kHz PCM and word chunks that make a run resumable)."""
    mid, vid = slim["meeting_id"], slim["video_id"]
    found = [path.with_name(f"{k}-{mid}-{vid}.{ext}") for k in _PER_MEETING for ext in ("json", "md")]
    found.append(path.parent / "work" / vid)
    return [f for f in found if f.exists()]


def check_imported(conn, town_slug: str, data_dir: Path, path: Path, slim: dict) -> str | None:
    """Why this output's working files must stay (None = everything it holds is safely in the site).

    After an import the site keeps the full Whisper output in DATA_DIR/enhanced-transcripts/<video_id>.json (words,
    turns, voice fingerprints) and the transcript text, names and roles in the database; meeting-page corrections,
    range changes and voice enrolment all work from those. The files beside the run are only inputs to the import."""
    if _state(conn, town_slug, slim) != "imported":
        return "not imported yet, or a newer run than the imported one"
    stored = _root(data_dir) / f"{slim['video_id']}.json"
    if stored.resolve() == path.resolve():
        return "this is the stored copy itself"
    if not stored.is_file():
        return f"the site's stored copy ({stored.name}) is missing"
    try:
        keep = json.loads(stored.read_text())
    except (OSError, json.JSONDecodeError):
        return f"the site's stored copy ({stored.name}) can't be read"
    if keep.get("created") != slim["created"] or len(keep.get("segments") or []) != slim["n_segments"]:
        return "the site's stored copy is not the same run"
    if set(keep.get("speaker_embeddings") or {}) != set(slim["emb"]):
        return "the site's stored copy is missing voice fingerprints"
    return None


def orphans(conn, town_slug: str, data_dir: Path) -> list[dict]:
    """work/<video_id>/ folders whose transcribe-out file is gone, so no output row leads to them, and that are proven
    not needed: that video's transcript is imported and the site's stored copy is the same run. A folder with a job file
    beside it, or with anything newer than the stored copy, may be a run in progress (or an unfinished one) and is left out."""
    root = _root(data_dir)
    rows = []
    for d in sorted(root.rglob("work/*")):
        if not d.is_dir() or d.is_symlink() or "work" in d.relative_to(root).parts[:-2] or not _VIDEO.match(d.name):
            continue
        vid, beside = d.name, d.parent.parent
        if any(next(beside.glob(f"{k}-*-{vid}.json"), None) for k in ("transcribe-out", "transcribe-job")):
            continue
        doc = conn.execute("""SELECT d.meeting_id, d.meta->>'created' AS created, m.meeting_date::text AS date, b.name AS board
                                FROM documents d LEFT JOIN meetings m ON m.id=d.meeting_id LEFT JOIN boards b ON b.id=m.board_id
                               WHERE d.town_slug=%s AND d.external_key=%s""", (town_slug, f"whisper:{vid}")).fetchone()
        stored = root / f"{vid}.json"
        if not doc or not stored.is_file():
            continue
        try:
            keep = json.loads(stored.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        if not doc["created"] or keep.get("created") != doc["created"] or not keep.get("segments"):
            continue
        newest = max((f.stat().st_mtime for f in d.rglob("*") if f.is_file() and not f.name.startswith(".")), default=0)
        if newest > stored.stat().st_mtime:
            continue
        rows.append({"folder": str(d.relative_to(root)), "meeting_id": doc["meeting_id"], "video_id": vid,
                     "board": doc["board"], "date": doc["date"], "bytes": _size(d)})
    return rows


def cleanup(conn, town_slug: str, data_dir: Path, body: dict) -> dict:
    """Delete the working files of imported transcripts: one output (`file`) or every imported one (`all`, which also
    takes the folders `orphans` finds).
    Anything not proven imported and stored is left alone and reported."""
    root = _root(data_dir).resolve()
    if body.get("all"):
        rels = [str(p.relative_to(root)) for p in sorted(root.rglob("transcribe-out-*.json"))
                if "work" not in p.relative_to(root).parts and _OUT.match(p.name)]
    else:
        rels = [str(body.get("file") or "")]
    freed, removed, kept = 0, 0, []
    for rel in rels:
        try:
            p = resolve(data_dir, rel)
            slim = _load(p)
        except ValueError:
            if body.get("all"):
                continue
            raise
        why = check_imported(conn, town_slug, data_dir, p, slim)
        if why:
            kept.append({"file": rel, "why": why})
            continue
        for f in working_files(p, slim):
            f = f.resolve()
            if root not in f.parents:                  # never leave the enhanced-transcripts folder
                continue
            freed += _size(f)
            shutil.rmtree(f) if f.is_dir() else f.unlink()
            removed += 1
        _cache.pop(str(p), None)
    if body.get("all"):
        for o in orphans(conn, town_slug, data_dir):
            d = (root / o["folder"]).resolve()
            if root not in d.parents:
                continue
            shutil.rmtree(d)
            freed += o["bytes"]
            removed += 1
    return {"removed": removed, "freed_bytes": freed, "kept": kept}


def list_outputs(conn, town_slug: str, data_dir: Path) -> list[dict]:
    root = _root(data_dir)
    rows = []
    for p in sorted(root.rglob("transcribe-out-*.json"), key=lambda x: x.stat().st_mtime, reverse=True):
        if "work" in p.relative_to(root).parts or not _OUT.match(p.name):
            continue
        try:
            slim = _load(p)
            names = read_names(p)
        except ValueError as e:
            rows.append({"file": str(p.relative_to(root)), "error": str(e)})
            continue
        spk = slim["speakers"]
        named = [k for k in spk if speaker_roles.entry_name(names.get(k))]
        m = conn.execute("SELECT id FROM meetings WHERE id=%s AND town_slug=%s", (slim["meeting_id"], town_slug)).fetchone()
        if not m:
            continue
        unnamed_s = sum((spk[k].get("seconds") or 0) for k in spk if k not in named)
        state = _state(conn, town_slug, slim)
        cleanable = 0
        if state == "imported" and check_imported(conn, town_slug, data_dir, p, slim) is None:
            cleanable = sum(_size(f) for f in working_files(p, slim))
        rows.append({
            "file": str(p.relative_to(root)), "meeting_id": slim["meeting_id"], "video_id": slim["video_id"],
            "board": slim["board"], "date": slim["date"], "duration_s": slim["duration_s"],
            "speakers": len(spk), "named": len(named), "unnamed_s": round(unnamed_s),
            "state": state, "modified": p.stat().st_mtime, "cleanable_bytes": cleanable,
        })
    return rows


def people_for(conn, town_slug: str, meeting_id: int | None) -> dict:
    """Who usually sits at this board's table, to check spellings while naming voices: the board's members (board page,
    Town Clerk roster, minutes), then staff and regulars its minutes list as "also present" (and hand-kept school
    staff). Not for Town Meeting: it is mostly residents, so there is no usual cast."""
    m = speaker_roles.meeting_of(conn, meeting_id)
    if not m or not m["board_id"]:
        return {"town_meeting": False, "people": []}
    slug = (conn.execute("SELECT slug FROM boards WHERE id=%s", (m["board_id"],)).fetchone() or {}).get("slug") or ""
    if "town-meeting" in slug:
        return {"town_meeting": True, "people": []}
    seats = speaker_roles.seats_on(conn, town_slug, m["meeting_date"], m["board_id"])
    out: dict[tuple[str, str], dict] = {}

    def add(seat: dict, group: str, role: str | None, order: int) -> None:
        key = (seat["first"].lower(), seat["last"].lower())
        name = f"{seat['first']} {seat['last']}".strip()
        cur = out.get(key)
        if cur is None:
            out[key] = {"name": name, "role": role, "group": group, "sources": [seat["source"]], "absent": bool(seat.get("absent")),
                             "_o": order}
            return
        if seat["source"] not in cur["sources"]:
            cur["sources"].append(seat["source"])
        if not cur["role"] and role:
            cur["role"] = role
        if group == "member":
            cur["group"] = "member"
        cur["absent"] = cur["absent"] or bool(seat.get("absent"))

    for s in seats:
        if not s["first"] or not s["last"]:
            continue
        staff = speaker_roles._staff_title(s)
        if s.get("staff"):
            if "school" not in slug:                 # hand-kept school leaders only matter at school boards
                continue
            add(s, "staff", staff, 100 + (s["position"] or 0))
        elif s["board_id"] == m["board_id"] and s.get("also"):
            add(s, "staff", s.get("title"), 100 + (s["position"] or 0))
        elif s["board_id"] == m["board_id"] and staff:
            add(s, "staff", staff, 100 + (s["position"] or 0))
        elif s["board_id"] == m["board_id"]:
            add(s, "member", speaker_roles._norm_role(s["role"]), s["position"] or 0)
    people = sorted(out.values(), key=lambda x: (x["group"] != "member", (x["role"] or "") != "Chair", x["_o"], x["name"]))
    for x in people:
        x.pop("_o")
    return {"town_meeting": False, "people": people}


def match_voices(conn, town_slug: str, slim: dict) -> dict[str, dict]:
    """Voice matches against the library as it is NOW (the Mac run only had the library from when it pulled the job,
    so names given to the meetings imported since are missed there)."""
    out = {"speakers": slim["speakers"], "speaker_embeddings": slim["emb"]}
    return speaker_voices.match_speakers(out, speaker_voices.library(conn, town_slug, exclude_video=slim["video_id"]))


def apply_voice_matches(p: Path, slim: dict, matches: dict[str, dict]) -> list[str]:
    """Write strong matches into the names file for voices nobody has named yet; names already there stay."""
    names = read_names(p)
    filled = [spk for spk, r in matches.items()
              if r["verdict"] == "strong" and not speaker_roles.entry_name(names.get(spk))]
    if filled:
        speaker_voices.prefill_names(names_path(p), {"speakers": slim["speakers"], "meeting_id": slim["meeting_id"],
                                                     "video_id": slim["video_id"]}, {k: matches[k] for k in filled})
    return filled


def _fresh_hints(hints: dict | None, m: dict | None) -> dict | None:
    """The run's hints with the voice list replaced by a match against today's library."""
    if not m or m["verdict"] == "short":
        return hints
    voice = [{"name": n, "score": sc} for n, sc in m["best"] if sc >= speaker_voices.POSSIBLE]
    out = {**(hints or {}), "voice": voice}
    if m.get("note"):
        out["conflict"] = m["note"]
    return out


def review(conn, town_slug: str, data_dir: Path, rel: str) -> dict:
    """Everything the review page needs: each speaker (talk time, turns, hints, name now) and every turn."""
    p = resolve(data_dir, rel)
    slim = _load(p)
    matches = match_voices(conn, town_slug, slim)
    voice_filled = apply_voice_matches(p, slim, matches) if _state(conn, town_slug, slim) != "imported" else []
    names = read_names(p)
    order = sorted(slim["speakers"].items(), key=lambda kv: -(kv[1].get("seconds") or 0))
    speakers = []
    for spk, st in order:
        v = names.get(spk)
        speakers.append({
            "id": spk, "seconds": st.get("seconds") or 0, "turns": st.get("turns") or 0, "first_s": st.get("first_s") or 0,
            "name": speaker_roles.entry_name(v) or None,
            "role": v.get("role") if isinstance(v, dict) else None,
            "role_kind": v.get("role_kind") if isinstance(v, dict) else None,
            "hints": _fresh_hints(slim["hints"].get(spk), matches.get(spk)),
            "voice_filled": spk in voice_filled,
        })
    return {"file": rel, "meeting_id": slim["meeting_id"], "video_id": slim["video_id"], "board": slim["board"],
            "date": slim["date"], "duration_s": slim["duration_s"], "diarized": slim["diarized"],
            "state": _state(conn, town_slug, slim), "names_file": names_path(p).name, "speakers": speakers,
            "turns": slim["turns"], **people_for(conn, town_slug, slim["meeting_id"])}


def save_name(data_dir: Path, body: dict) -> dict:
    """Put one speaker's name (and optional role) in the names file beside the output; "" = not identified."""
    p = resolve(data_dir, str(body.get("file") or ""))
    slim = _load(p)
    spk = str(body.get("speaker") or "")
    if spk not in slim["speakers"]:
        raise ValueError(f"{spk} is not a speaker in this recording")
    name = re.sub(r"\s+", " ", str(body.get("name") or "")).strip()
    role = re.sub(r"\s+", " ", str(body.get("role") or "")).strip()
    kind = str(body.get("role_kind") or "") or None
    if len(name) > NAME_MAX or (name and not _NAME_OK.match(name)):
        raise ValueError(f"a name is letters, spaces, hyphens and apostrophes, at most {NAME_MAX} characters")
    if "(" in name:
        raise ValueError("put the role in the role field, not in brackets after the name")
    if len(role) > ROLE_MAX:
        raise ValueError(f"a role is at most {ROLE_MAX} characters")
    if role and kind not in speaker_roles.ROLE_KINDS:
        raise ValueError(f"role kind must be one of {', '.join(speaker_roles.ROLE_KINDS)}")
    names = read_names(p)
    for k in slim["speakers"]:
        names.setdefault(k, "")                  # a complete file, like the template the Mac tool writes
    names[spk] = {"name": name, "role": role, "role_kind": kind, "role_source": "editor"} if role and name else name
    problems = speaker_roles.check_names(names)
    if problems:
        raise ValueError("; ".join(problems))
    dest = names_path(p)
    fd, tmp = tempfile.mkstemp(dir=dest.parent, prefix=".names-", suffix=".tmp")
    with os.fdopen(fd, "w") as f:
        json.dump(dict(sorted(names.items())), f, indent=2)
    os.replace(tmp, dest)
    return {"file": str(body["file"]), "speaker": spk, "name": name or None, "names_file": dest.name,
            "named": sum(1 for v in names.values() if speaker_roles.entry_name(v))}


def import_file(conn, town_slug: str, data_dir: Path, body: dict) -> dict:
    """Import the output with its names file (blank entries are left out so they never wipe a name set elsewhere)."""
    p = resolve(data_dir, str(body.get("file") or ""))
    slim = _load(p)
    apply_voice_matches(p, slim, match_voices(conn, town_slug, slim))      # voices learned since the Mac run
    names = {k: v for k, v in read_names(p).items() if speaker_roles.entry_name(v)}
    res = et.import_outputs(conn, town_slug, data_dir, [p], names=names or None)
    if res["rejected"]:
        raise ValueError("; ".join(res["rejected"]))
    done = res["imported"][0]
    out = {**done, "named": len(names)}
    if body.get("cleanup"):          # one step: import, then delete this run's working files (checked first)
        out["cleanup"] = cleanup(conn, town_slug, data_dir, {"file": body["file"]})
    return out
