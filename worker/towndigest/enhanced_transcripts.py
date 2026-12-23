"""Enhanced transcripts: meeting audio transcribed by Whisper (with speaker labels) on a Mac, outside Docker.

The worker only hands work out and takes it back; the speech-to-text runs in tools/mac-transcribe (Apple GPU):

  towndigest transcribe --town X --export DIR (--meeting ID ... | --board SLUG [--since D]) [--redo]
      -> DIR/transcribe-job-<meeting>-<video>.json   (video, meeting, vocabulary prompt, people)
  tools/mac-transcribe/.venv/bin/python tools/mac-transcribe/transcribe.py DIR/transcribe-job-*.json
      -> DIR/transcribe-out-<meeting>-<video>.json   (turns with speaker, words, talk time)
  towndigest transcribe --compare DIR/transcribe-out-*.json      (side by side with the YouTube captions)
  towndigest transcribe --town X --import DIR/transcribe-out-*.json [--names NAMES.json]

Import stores a second transcript document on the meeting (source `enhanced-transcript`, external key
`whisper:<video_id>`, meta.caption_kind = 'whisper') and marks the YouTube captions it replaces with
meta.superseded_by. Readers skip superseded transcripts (summaries, search passages, the meeting page), and the
meeting's summary input changes, so the next summarize run redoes it from the better text. The full output (words,
turns, speaker embeddings) is kept in DATA_DIR/enhanced-transcripts/<video_id>.json.

Speaker labels from the diarizer are SPEAKER_00, SPEAKER_01, ...; a names file ({"SPEAKER_00": "Kathryn Cook"})
puts names on them, and an object adds a role ({"SPEAKER_07": {"name": "Bob Smith", "role": "Engineer for the
applicant", "role_kind": "applicant"}}). Names already given are kept when the same video is imported again.
Every named speaker also gets the role they had at that meeting, from the rosters in effect on the meeting date
(speaker_roles; `towndigest transcribe --roles` redoes them).
"""
from __future__ import annotations

import json
import re
import shutil
from datetime import date
from pathlib import Path

import yaml
from psycopg.types.json import Jsonb

from . import db, meeting_range, speaker_roles
from .textutil import sha256
from .transcripts import fmt_ts, watch_url

SOURCE_ID = "enhanced-transcript"
PROMPT_MAX = 450          # characters; a longer prompt leaked into the text in testing (Dec 15, 2026 pilot)

# Words that start capitalised in agendas without being names worth teaching the model.
AGENDA_STOP = set("""
a an and the of to for on in at by with from or as is be may vote votes meeting meetings board boards town select
call order public comment comments scheduled appointments appointment reports report chair chair's members members'
administrator consent agenda approve approval open session minutes annual license licenses renewals renewal renew other
matters review draft adjournment upcoming revised notation strikethrough indicates deletion bold italicized items
additions those wishing watch participate remotely can do so accessing link joint update hearing consider amending
rescinding current policy presentation acceptance donation contract expiration date plan budget department
accomplishments vacancy fill committee commission page ma pm am new old business discussion possible action executive
january february march april may june july august september october november december monday tuesday wednesday
thursday friday saturday sunday fy fiscal year room virtual-meetings
""".split())
NAME_RE = re.compile(r"\b([A-Z][a-zA-Z'’.-]+(?:\s+(?:[A-Z][a-zA-Z'’.-]+|of|de|van)){0,3})")


# ---------------- the queue: meetings an editor flagged ----------------

def flag(conn, town_slug: str, meeting_id: int, *, author: str, note: str | None = None) -> dict:
    """Put a meeting in the enhanced-transcript queue (from the meeting page). Needs a YouTube transcript to work from."""
    m = conn.execute("SELECT id FROM meetings WHERE id=%s AND town_slug=%s", (meeting_id, town_slug)).fetchone()
    if not m:
        raise ValueError(f"meeting {meeting_id} not found")
    if not candidates(conn, town_slug, meeting_ids=[meeting_id], redo=True):
        raise ValueError("this meeting has no video transcript to enhance")
    note = (note or "").strip()[:300] or None
    conn.execute("""INSERT INTO transcription_flags (meeting_id, town_slug, flagged_by, note) VALUES (%s,%s,%s,%s)
                      ON CONFLICT (meeting_id) DO UPDATE SET flagged_by=EXCLUDED.flagged_by, note=EXCLUDED.note,
                        flagged_at=now(), done_at=NULL""", (meeting_id, town_slug, author or "editor", note))
    conn.commit()
    return {"meeting_id": meeting_id, "flagged": True}


def unflag(conn, town_slug: str, meeting_id: int) -> dict:
    conn.execute("DELETE FROM transcription_flags WHERE meeting_id=%s AND town_slug=%s", (meeting_id, town_slug))
    conn.commit()
    return {"meeting_id": meeting_id, "flagged": False}


# ---------------- export ----------------

def _plain_name(name: str) -> str:
    """'Kathryn M. Cook' -> 'Kathryn Cook'; 'Andrew R. Dennington, II' -> 'Andrew Dennington'."""
    name = re.sub(r",?\s+(II|III|IV|Jr\.?|Sr\.?)$", "", name.strip())
    return " ".join(w for w in name.split() if not re.fullmatch(r"[A-Z]\.?", w))


def agenda_names(text: str, limit: int = 30) -> list[str]:
    """Proper-noun phrases from an agenda (people, firms, places), minus agenda boilerplate."""
    out: list[str] = []
    for m in NAME_RE.finditer(text or ""):
        words = [w.strip(".’'") for w in m.group(1).split()]
        while words and words[0].lower() in AGENDA_STOP:
            words.pop(0)
        while words and words[-1].lower() in AGENDA_STOP:
            words.pop()
        if not words or all(w.lower() in AGENDA_STOP for w in words):
            continue
        if len(words) < 2 or any("’" in w or "'" in w or "-" in w for w in words):
            continue                                 # single words are mostly headings; skip possessives, URL bits
        phrase = _plain_name(" ".join(words))
        if re.search(r"\b(Street|St|Road|Rd|Avenue|Drive|Lane)$", phrase):
            continue                                 # the meeting place's address, mostly
        if phrase not in out:
            out.append(phrase)
        if len(out) >= limit:
            break
    return out


def town_vocabulary(towns_dir: Path, town_slug: str) -> list[str]:
    p = towns_dir / town_slug / "vocabulary.yaml"
    if not p.exists():
        return []
    data = yaml.safe_load(p.read_text()) or {}
    return [str(w) for group in data.values() for w in (group or [])]


def _and(xs: list[str]) -> str:
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def build_prompt(town_name: str, board: str, when: date, people: list[dict], agenda: list[str],
                 vocab: list[str]) -> str:
    """One or two plain sentences. Whisper copies the spelling and style of its prompt; in the Dec 15, 2026 pilot a
    comma list of words was repeated back in loops ("Southborough, Southborough, ...") and a list of names invited
    made-up speaker tags ("John Stivers, M.D.:"). A sentence did neither."""
    chair = [p["name"] for p in people if p.get("role") == "Chair"]
    rest = [p["name"] for p in people if p.get("role") != "Chair"]
    s = f"The {town_name} {board} meeting on {when:%B %-d, %Y}"
    if chair and rest:
        s += f", with Chair {chair[0]} and members {_and(rest)}"
    elif people:
        s += f", with members {_and([p['name'] for p in people])}"
    s += "."
    seen = {w.lower() for p in people for w in p["name"].split()} | {town_name.lower()}
    vocab_l = {v.lower() for v in vocab}
    extra = [a for a in agenda if not all(w.lower() in seen for w in a.split()) and a.lower() not in vocab_l]
    vocab = [v for v in vocab if v.lower() != town_name.lower()]
    extra = [a for a in extra if not any(a != b and a.lower() in b.lower() for b in extra)]   # "Housing Authority"
    topics = extra[:4] + vocab[:4]                # short: a long list gets repeated back in loops
    out = s
    for n in range(len(topics), 0, -1):          # as many as fit, agenda names first
        cand = s + f" They discussed {_and(topics[:n])}."
        if len(cand) <= PROMPT_MAX:
            out = cand
            break
    return out


def candidates(conn, town_slug: str, *, meeting_ids: list[int] | None = None, boards: list[str] | None = None,
               since: date | None = None, redo: bool = False, include_body: bool = False,
               flagged_only: bool = False) -> list[dict]:
    where = ["d.town_slug=%s", "d.kind='transcript'", "d.source_id<>%s", "d.meta ? 'video_id'"]
    args: list = [town_slug, SOURCE_ID]
    if meeting_ids:
        where.append("d.meeting_id = ANY(%s)")
        args.append(meeting_ids)
    if boards:
        where.append("b.slug = ANY(%s)")
        args.append(boards)
    if since:
        where.append("m.meeting_date >= %s")
        args.append(since)
    if flagged_only:
        where.append("EXISTS (SELECT 1 FROM transcription_flags f WHERE f.meeting_id=d.meeting_id AND f.done_at IS NULL)")
    if not redo:
        where.append("""NOT EXISTS (SELECT 1 FROM documents e WHERE e.town_slug=d.town_slug
                          AND e.external_key = 'whisper:' || (d.meta->>'video_id'))""")
    body_col = ", d.body" if include_body else ""
    return conn.execute(
        f"""SELECT d.id AS doc_id, d.title, d.url, d.meta{body_col}, m.id AS meeting_id, m.meeting_date, m.board_id,
                   b.name AS board, b.slug AS board_slug,
                   EXISTS (SELECT 1 FROM documents e WHERE e.town_slug=d.town_slug
                           AND e.external_key = 'whisper:' || (d.meta->>'video_id')) AS enhanced,
                   EXISTS (SELECT 1 FROM transcription_flags f WHERE f.meeting_id=d.meeting_id
                           AND f.done_at IS NULL) AS flagged
              FROM documents d JOIN meetings m ON m.id=d.meeting_id JOIN boards b ON b.id=m.board_id
             WHERE {' AND '.join(where)} ORDER BY m.meeting_date DESC, d.id""", args).fetchall()


def _known_roles_map(conn, town_slug: str, board_id: int, when: date, names: list[str]) -> dict[str, str]:
    """Name -> role description for everyone in the roster or voice library, so the Mac knows who still needs a role."""
    seats = speaker_roles.seats_on(conn, town_slug, when, board_id)
    out: dict[str, str] = {}
    for raw in names:
        clean = raw.split(" (")[0].strip()
        if not clean or clean in out:
            continue
        r = speaker_roles.resolve(clean, seats, board_id)
        if r:
            out[clean] = r["role"]
    return out


def build_jobs(conn, town_slug: str, town_name: str, towns_dir: Path, **filters) -> list[dict]:
    """Build self-contained transcribe-job v2 payloads for tools/mac-transcribe."""
    from . import speaker_voices

    vocab = town_vocabulary(towns_dir, town_slug)
    jobs = []
    for r in candidates(conn, town_slug, include_body=True, **filters):
        people = [{"name": _plain_name(p["name"]), "role": p["role"]}       # who sat on the board that day
                  for p in speaker_roles.board_seats(conn, town_slug, r["board_id"], r["meeting_date"])]
        agenda = conn.execute(
            "SELECT body FROM documents WHERE meeting_id=%s AND kind='agenda' ORDER BY id DESC LIMIT 1",
            (r["meeting_id"],)).fetchone()
        prompt = build_prompt(town_name, r["board"], r["meeting_date"], people,
                              agenda_names(agenda["body"]) if agenda else [], vocab)
        vid = r["meta"]["video_id"]
        voice_lib = speaker_voices.library(conn, town_slug, exclude_video=vid)
        roster = speaker_voices.board_people(conn, town_slug, r["meeting_id"])
        known_roles = _known_roles_map(conn, town_slug, r["board_id"], r["meeting_date"],
                                        [p["name"] for p in people] + roster + list(voice_lib))
        yt_lines = [[s, t] for s, t in _ts_lines(r.get("body") or "")]
        jobs.append({
            "kind": "transcribe-job", "version": 2,
            "town_slug": town_slug,
            "meeting_id": r["meeting_id"], "board": r["board"], "board_slug": r["board_slug"],
            "date": r["meeting_date"].isoformat(), "title": r["title"],
            "video_id": vid, "url": watch_url(vid), "youtube_doc_id": r["doc_id"],
            "duration_s": r["meta"].get("duration_s"),
            "people": people, "prompt": prompt,
            "content_range": meeting_range.get(conn, r["meeting_id"]),   # {start, end, by, reason} in seconds, or None
            "roster": roster, "known_roles": known_roles,
            "voice_library": voice_lib,
            "youtube_lines": yt_lines,
            "min_speakers": None, "max_speakers": None,
        })
    return jobs


def export_jobs(conn, town_slug: str, town_name: str, towns_dir: Path, out_dir: Path, **filters) -> list[dict]:
    """Write self-contained transcribe-job-<meeting>-<video>.json bundles for tools/mac-transcribe."""
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for job in build_jobs(conn, town_slug, town_name, towns_dir, **filters):
        path = out_dir / f"transcribe-job-{job['meeting_id']}-{job['video_id']}.json"
        path.write_text(json.dumps(job, indent=2))
        written.append({**job, "path": str(path)})
    return written


# ---------------- import ----------------

def speaker_labels(out: dict, names: dict) -> dict[str, dict]:
    """SPEAKER_xx -> {label, name, seconds, turns}; unnamed speakers are numbered by first appearance. Roles are added
    by speaker_roles.assign."""
    order = sorted(out.get("speakers", {}).items(), key=lambda kv: kv[1].get("first_s", 0))
    res = {}
    for i, (spk, st) in enumerate(order, 1):
        name = speaker_roles.entry_name(names.get(spk)) or None
        res[spk] = {"label": name or f"Speaker {i}", "name": name, "seconds": st.get("seconds"),
                    "turns": st.get("turns")}
    return res


def render_body(out: dict, labels: dict[str, dict]) -> str:
    lines = []
    for s in out["segments"]:
        who = labels.get(s.get("spk") or "", {}).get("label")
        lines.append(f"[{fmt_ts(int(s['s'] * 1000))}] " + (f"{who}: " if who else "") + s["text"])
    return "\n".join(lines)


def validate_out(out: dict, label: str = "transcribe-out") -> dict:
    if not isinstance(out, dict) or out.get("kind") != "transcribe-out":
        raise ValueError(f"{label}: not a transcribe-out payload")
    for k in ("meeting_id", "video_id", "segments", "engine"):
        if k not in out:
            raise ValueError(f"{label}: missing {k}")
    if not out["segments"]:
        raise ValueError(f"{label}: no speech found")
    return out


def load_out(path: Path) -> dict:
    return validate_out(json.loads(path.read_text()), path.name)


def import_one(conn, town_slug: str, data_dir: Path, out: dict, *, names: dict | None = None,
               replace_roles: bool = False, src_path: Path | None = None, hints: dict | None = None,
               label: str = "transcribe-out") -> dict:
    """Import one validated `transcribe-out` dict (from CLI file or Worker HTTP API)."""
    out = validate_out(out, label)
    problems = speaker_roles.check_names(names or {})
    if problems:
        raise ValueError("; ".join(f"names file: {p}" for p in problems))
    given, given_roles = speaker_roles.split_names(names)
    vid, mid = out["video_id"], out["meeting_id"]
    m = conn.execute("SELECT id FROM meetings WHERE id=%s AND town_slug=%s", (mid, town_slug)).fetchone()
    if not m:
        raise ValueError(f"{label}: meeting {mid} not found")
    rng = meeting_range.get(conn, mid)       # the meeting's real start / end inside the video
    out = meeting_range.apply_to_out(out, rng)
    if not out["segments"]:
        raise ValueError(f"{label}: no speech inside the meeting's range")
    key = f"whisper:{vid}"
    prev = conn.execute("SELECT meta FROM documents WHERE town_slug=%s AND external_key=%s", (town_slug, key)).fetchone()
    prev_spk = (prev or {}).get("meta", {}).get("speakers") or {}
    kept = {k: v["name"] for k, v in prev_spk.items() if v.get("name")}
    final = {**kept, **given}
    # an editor's role from an earlier import stays while the speaker keeps the same name
    roles = {} if replace_roles else {   # replace_roles: `names` carries every hand-set role (speaker_edits)
        k: v for k, v in speaker_roles.editor_roles(prev_spk).items()
        if (final.get(k) or None) == (prev_spk[k].get("name") or None)}
    roles.update(given_roles)
    labels = speaker_labels(out, final)
    speaker_roles.assign(conn, town_slug, mid, labels, roles)
    merged_hints = hints if hints is not None else out.get("speaker_hints")
    for spk, lab in labels.items():
        h = (merged_hints or {}).get(spk) or (prev_spk.get(spk) or {}).get("hints")
        if h:
            lab["hints"] = h
    body = render_body(out, labels)

    store = data_dir / "enhanced-transcripts"
    store.mkdir(parents=True, exist_ok=True)
    dest = store / f"{vid}.json"
    if src_path is not None and hints is None:
        if src_path.resolve() != dest.resolve():
            shutil.copyfile(src_path, dest)
    else:
        if hints is not None:
            out = {**out, "speaker_hints": hints}
        dest.write_text(json.dumps(out))

    yt = conn.execute("SELECT id, title FROM documents WHERE town_slug=%s AND kind='transcript' AND meeting_id=%s "
                      "AND source_id<>%s AND meta->>'video_id'=%s ORDER BY id LIMIT 1",
                      (town_slug, mid, SOURCE_ID, vid)).fetchone()
    eng = out["engine"]
    diarized = bool(eng.get("diarizer"))
    title = (yt["title"] if yt else f"{out.get('board', '')} {out.get('date', '')}") + \
        (" (Whisper, speakers)" if diarized else " (Whisper)")
    meta = {
        "video_id": vid, "caption_kind": "whisper", "duration_s": out.get("duration_s"),
        "engine": eng, "timing": out.get("timing"), "diarized": diarized, "speakers": labels,
        "replaces": yt["id"] if yt else None, "created": out.get("created"),
        "note": ("Transcribed from the meeting audio by Whisper" + (" with automatic speaker labels" if diarized else "")
                 + "; check names and figures against the video."),
    }
    doc_id, status = db.upsert_document(
        conn, town_slug, source_id=SOURCE_ID, kind="transcript", external_key=key, url=watch_url(vid),
        content_hash=sha256(body), body=body, title=title, meeting_id=mid, content_type="text/plain",
        text_path=f"enhanced-transcripts/{vid}.json", meta=meta)
    # The names, or the run itself, can change without the text changing (upsert_document then keeps the old meta): always
    # refresh them, or a re-run with the same words would wait in the review queue forever.
    conn.execute("UPDATE documents SET meta = meta || %s WHERE id=%s",
                 (Jsonb({k: meta[k] for k in ("speakers", "created", "engine", "timing")}), doc_id))
    if yt:
        conn.execute("UPDATE documents SET meta = meta || %s WHERE id=%s",
                     (Jsonb({"superseded_by": doc_id}), yt["id"]))
        conn.execute("DELETE FROM doc_chunks WHERE document_id=%s", (yt["id"],))   # search uses the new text
        conn.execute("DELETE FROM doc_chunk_state WHERE document_id=%s", (yt["id"],))
    conn.execute("UPDATE transcription_flags SET done_at=now() WHERE meeting_id=%s AND done_at IS NULL", (mid,))
    conn.commit()
    from . import speaker_voices
    enrolled = speaker_voices.enroll(conn, town_slug, out, {k: v["name"] for k, v in labels.items()})
    return {"doc_id": doc_id, "voices_enrolled": len(enrolled), "status": status, "meeting_id": mid, "video_id": vid,
            "replaces": meta["replaces"], "turns": len(out["segments"]),
            "speakers": {v["label"]: v["seconds"] for v in labels.values()},
            "roles": [speaker_roles.describe(v) for v in labels.values() if v.get("role")]}


def import_outputs(conn, town_slug: str, data_dir: Path, files: list[Path],
                   names: dict | None = None, replace_roles: bool = False) -> dict:
    """`names`: {"SPEAKER_00": "Kathryn Cook", "SPEAKER_07": {"name": "Bob Smith", "role": "Engineer for the
    applicant", "role_kind": "applicant"}}. Every speaker also gets the role they had at this meeting (speaker_roles)."""
    res: dict = {"imported": [], "rejected": []}
    problems = speaker_roles.check_names(names or {})
    if problems:
        res["rejected"] += [f"names file: {p}" for p in problems]
        return res
    for f in files:
        try:
            out = load_out(f)
            res["imported"].append(import_one(conn, town_slug, data_dir, out, names=names,
                                              replace_roles=replace_roles, src_path=f, label=f.name))
        except (ValueError, json.JSONDecodeError) as e:
            res["rejected"].append(str(e))
    return res


def restore_youtube(conn, town_slug: str, video_id: str) -> dict:
    """Undo an import: drop the Whisper document and show the YouTube captions again."""
    key = f"whisper:{video_id}"
    doc = db.get_document(conn, town_slug, key)
    if not doc:
        return {"removed": None}
    conn.execute("UPDATE documents SET meta = meta - 'superseded_by' WHERE town_slug=%s AND (meta->>'superseded_by')::bigint=%s",
                  (town_slug, doc["id"]))   # the next `topics chunk` indexes the YouTube captions again
    conn.execute("DELETE FROM doc_chunks WHERE document_id=%s", (doc["id"],))
    conn.execute("DELETE FROM doc_chunk_state WHERE document_id=%s", (doc["id"],))
    conn.execute("DELETE FROM documents WHERE id=%s", (doc["id"],))
    conn.commit()
    return {"removed": doc["id"]}


# ---------------- compare ----------------

def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", text.lower())


def _window(lines: list[tuple[int, str]], start: int, span: int) -> str:
    return " ".join(t for s, t in lines if start <= s < start + span)


def _ts_lines(body: str) -> list[tuple[int, str]]:
    out = []
    for ln in body.splitlines():
        m = re.match(r"^\[(\d+):(\d\d):(\d\d)\]\s?(.*)$", ln.strip())
        if m:
            out.append((int(m[1]) * 3600 + int(m[2]) * 60 + int(m[3]), m[4]))
    return out


def compare(conn, out_path: Path, *, samples: int = 6, span: int = 60, terms: list[str] | None = None) -> Path:
    """compare-<meeting>.md next to the output: the same minutes of the meeting in both transcripts, how often
    each prompt name is spelled right, and each speaker's talk time and first lines (to put names on them)."""
    out = load_out(out_path)
    job_path = out_path.with_name(out_path.name.replace("transcribe-out-", "transcribe-job-"))
    job = json.loads(job_path.read_text()) if job_path.exists() else {}
    yt = None
    if out.get("replaces_doc_id"):
        yt = conn.execute("SELECT id, body FROM documents WHERE id=%s", (out["replaces_doc_id"],)).fetchone()
    yt_lines = _ts_lines(yt["body"]) if yt else []
    labels = speaker_labels(out, {})
    wh_lines = _ts_lines(render_body(out, labels))
    dur = int(out.get("duration_s") or (wh_lines[-1][0] if wh_lines else 0))

    md = [f"# Transcript comparison: {out.get('board')} {out.get('date')} (meeting {out['meeting_id']})", ""]
    eng, tm = out["engine"], out.get("timing", {})
    md += [f"- Video: {out['url']} ({dur / 3600:.2f} h)",
           f"- Whisper: {eng.get('model')} (mlx-whisper {eng.get('asr_version')}), prompted: {eng.get('prompted')}; "
           f"speakers: {eng.get('diarizer') or 'off'}",
           f"- Time on this Mac: words {tm.get('words_s', 0) / 60:.1f} min, speakers {tm.get('speakers_s', 0) / 60:.1f} min "
           f"({(tm.get('words_s', 0) + tm.get('speakers_s', 0)) / max(dur, 1):.2f}x the meeting length)",
           f"- Words: YouTube {len(_words(' '.join(t for _, t in yt_lines))):,}, Whisper {sum(len(_words(s['text'])) for s in out['segments']):,}",
           ""]

    names = list(terms or [])
    for p in job.get("people", []):
        names += [p["name"], p["name"].split()[-1]]
    m = re.search(r"They discussed (.*)\.$", job.get("prompt", ""))
    names += re.split(r", | and ", m.group(1)) if m else []
    seen, uniq = set(), []
    for n in names:
        if n and n.lower() not in seen:
            seen.add(n.lower())
            uniq.append(n)
    if uniq:
        yt_text = " ".join(t for _, t in yt_lines).lower()
        wh_text = " ".join(s["text"] for s in out["segments"]).lower()
        md += ["## Names and terms (times spelled this way)", "", "| Term | YouTube | Whisper |", "|---|---:|---:|"]
        for n in uniq:
            pat = re.compile(r"\b" + re.escape(n.lower()) + r"\b")
            a, b = len(pat.findall(yt_text)), len(pat.findall(wh_text))
            if a or b:
                md.append(f"| {n} | {a} | {b} |")
        md.append("")

    if labels:
        md += ["## Speakers", "",
               "Put names on them in a names file (`{\"SPEAKER_00\": \"Kathryn Cook\"}`) and import with `--names`.", "",
               "| Speaker | Talk time | Turns | First lines |", "|---|---:|---:|---|"]
        firsts: dict[str, list[str]] = {}
        for s in out["segments"]:
            if s.get("spk") and len(firsts.setdefault(s["spk"], [])) < 3 and len(s["text"].split()) >= 8:
                firsts[s["spk"]].append(f"[{fmt_ts(int(s['s'] * 1000))}] {s['text'][:140]}")
        for spk, v in sorted(labels.items(), key=lambda kv: -(kv[1]["seconds"] or 0)):
            md.append(f"| {spk} ({v['label']}) | {int(v['seconds'] or 0) // 60} min | {v['turns']} | "
                      + "<br>".join(firsts.get(spk, [])).replace("|", "/") + " |")
        md.append("")

    md += ["## Side by side", ""]
    for i in range(samples):
        start = int(dur * (i + 0.5) / samples) // 60 * 60
        md += [f"### {fmt_ts(start * 1000)} (next {span} s)", "",
               f"**YouTube:** {_window(yt_lines, start, span) or '(nothing)'}", "",
               f"**Whisper:** {_window(wh_lines, start, span) or '(nothing)'}", ""]

    path = out_path.with_name(f"compare-{out['meeting_id']}-{out['video_id']}.md")
    path.write_text("\n".join(md))
    tmpl = out_path.with_name(f"names-{out['meeting_id']}-{out['video_id']}.json")
    if labels and not tmpl.exists():
        tmpl.write_text(json.dumps({spk: "" for spk in sorted(labels)}, indent=2))
    return path
