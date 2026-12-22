"""Meeting video -> transcript with speakers, run natively on an Apple Silicon Mac (outside Docker).

    tools/mac-transcribe/mac-transcribe JOB.json [JOB.json ...] [--out DIR] [--no-diarize] [--model REPO]

A JOB file comes from the worker (local or inside Docker):
    towndigest transcribe --town X --export DIR --meeting ID

Steps, each kept in DIR/work/<video_id>/ so a rerun skips what is done:
  1. audio      yt-dlp (bestaudio) -> 16 kHz mono via ffmpeg
  2. words      mlx-whisper on the Apple GPU, in ~2-minute chunks cut at quiet points; every chunk gets the
                vocabulary as its prompt (Whisper's prompt otherwise only steers the first 30 seconds)
  3. speakers   pyannote speaker-diarization-community-1 (needs HF_TOKEN and its conditions accepted)
  4. merge      each word gets the speaker whose turn overlaps it most; consecutive words -> turns
  5. compare    offline compare-<meeting>-<video>.md using youtube_lines bundled in the job
  6. match      local voice-library matching, optional small AI pass, ranked video review clips (review-*.md),
                and an interactive terminal matcher (press 'p' for instant local audio, 'v' for YouTube at &t=)

Writes DIR/transcribe-out-<meeting>-<video>.json and DIR/names-<meeting>-<video>.json, which the worker imports:
    towndigest transcribe --town X --import DIR/transcribe-out-*.json --names auto
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np

SR = 16_000
CHUNK_S = 120          # target chunk length: Whisper reads the prompt once per call, so short calls keep it in play
SEARCH_S = 8           # look this far either side of the target for the quietest moment
DEFAULT_MODEL = "mlx-community/whisper-large-v3-turbo"
DIARIZER = "pyannote/speaker-diarization-community-1"


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", file=sys.stderr, flush=True)


def load_env(repo_root: Path) -> None:
    """Load unset variables (HF_TOKEN, API keys) from the repo's .env (never printed)."""
    env = repo_root / ".env"
    if not env.exists():
        return
    for ln in env.read_text().splitlines():
        ln = ln.strip()
        if not ln or ln.startswith("#") or "=" not in ln:
            continue
        k, v = ln.split("=", 1)
        v = v.strip()
        if v[:1] in "\"'" and v[:1] and v.find(v[0], 1) > 0:
            v = v[1:v.find(v[0], 1)]  # quoted: keep what's inside the quotes
        else:
            v = v.split(" #", 1)[0].strip()  # unquoted: drop an inline "# comment"
        os.environ.setdefault(k.strip(), v)


# ---------- 1. audio ----------

def get_audio(job: dict, work: Path, audio_dir: Path | None) -> np.ndarray:
    pcm = work / "audio16k.f32"
    if pcm.exists() and pcm.stat().st_size > 0:
        return np.fromfile(pcm, dtype=np.float32)
    pcm.unlink(missing_ok=True)       # an empty cache is left by an interrupted run
    src = None
    for d in [audio_dir, work] if audio_dir else [work]:
        hits = sorted(d.glob(f"{job['video_id']}.*")) if d and d.exists() else []
        src = next((h for h in hits if h.suffix in (".m4a", ".webm", ".opus", ".mp3", ".wav")), None)
        if src:
            break
    if src is None:
        log(f"downloading audio of {job['url']}")
        subprocess.run([str(Path(sys.executable).parent / "yt-dlp"), "-q", "--no-progress", "--js-runtimes", "node",
                        "-f", "bestaudio", "-x", "--audio-format", "m4a",
                        "-o", str(work / "%(id)s.%(ext)s"), job["url"]], check=True)
        src = next(work.glob(f"{job['video_id']}.m4a"))
    log(f"decoding {src.name} to 16 kHz mono")
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"]
    res = subprocess.run(cmd, capture_output=True)
    if res.returncode != 0 or not res.stdout:
        # a cut-off download is unreadable (ffmpeg: "moov atom not found"); drop it so the next run fetches it again
        src.unlink(missing_ok=True)
        raise RuntimeError(f"could not decode {src.name} ({res.stderr.decode(errors='replace').strip()[:200]}); "
                           "removed it, rerun with --skip-done to download it again")
    audio = np.frombuffer(res.stdout, dtype=np.float32).copy()
    tmp = pcm.with_suffix(".part")
    audio.tofile(tmp)
    tmp.replace(pcm)
    return audio


def cut_points(audio: np.ndarray) -> list[tuple[int, int]]:
    """[(start, end)] sample ranges of about CHUNK_S seconds, each cut at the quietest 0.5 s near the target."""
    n, out, start = len(audio), [], 0
    win = SR // 2
    while start < n:
        target = start + CHUNK_S * SR
        if target >= n - 30 * SR:          # don't leave a stub under 30 seconds
            out.append((start, n))
            break
        lo, hi = target - SEARCH_S * SR, target + SEARCH_S * SR
        seg = audio[lo:hi]
        k = len(seg) // win
        energy = (seg[: k * win].reshape(k, win) ** 2).mean(axis=1)
        cut = lo + int(np.argmin(energy)) * win + win // 2
        out.append((start, cut))
        start = cut
    return out


# ---------- 2. words ----------

TAG_RE = re.compile(r"[A-Z][\w.'-]+(?: [A-Z][\w.'-]+){1,3}, (?:M\.D\.|Ph\.D\.|Jr\.|Sr\.|Esq\.)[:,]?")


def problems(text: str) -> list[str]:
    """Signs Whisper went wrong in a chunk: the same word over and over, a phrase looping, or a made-up name tag
    ("Kathryn Baxter, Ph.D.:"), all seen in the Dec 15, 2026 pilot."""
    out = []
    toks = re.findall(r"\w+", text.lower())
    run = best = 1
    for a, b in zip(toks, toks[1:]):
        run = run + 1 if a == b else 1
        best = max(best, run)
    if best >= 4:
        out.append(f"word repeated {best}x")
    # a loop repeats a phrase close together; "a lot of" six times across two minutes is just speech
    for i in range(0, max(1, len(toks) - 40), 10):
        win = toks[i:i + 40]
        grams = Counter(tuple(win[j:j + 3]) for j in range(len(win) - 2))
        if grams and (g := grams.most_common(1)[0])[1] >= 5 and len(set(g[0])) > 1:
            out.append(f"phrase '{' '.join(g[0])}' {g[1]}x within 40 words")
            break
    if TAG_RE.search(text):
        out.append("name tag " + TAG_RE.search(text).group(0))
    return out


def _decode(clip: np.ndarray, model: str, prompt: str | None) -> list[dict]:
    import mlx_whisper

    res = mlx_whisper.transcribe(clip, path_or_hf_repo=model, language="en", word_timestamps=True,
                                 initial_prompt=prompt, condition_on_previous_text=False, verbose=None)
    # Tested on the Dec 15, 2026 Select Board audio (M3): hallucination_silence_threshold made it 4x slower and
    # dropped real speech; carrying previous text pushed the prompt out and let it leak into the transcript.
    return [w for seg in res["segments"] for w in seg.get("words", [])]


def _strip_tags(ws: list[dict]) -> list[dict]:
    """Drop the words of a made-up name tag that survived both tries."""
    text = "".join(w["word"] for w in ws)
    for m in TAG_RE.finditer(text):
        pos, keep = 0, []
        for w in ws:
            a, b = pos, pos + len(w["word"])
            pos = b
            if not (a < m.end() and b > m.start()):
                keep.append(w)
        ws = keep
    return ws

def transcribe_words(audio: np.ndarray, job: dict, work: Path, model: str) -> tuple[list[dict], list[dict]]:
    """Words of the whole meeting, and a note per chunk that needed a second try."""
    done = work / "words.json"
    notes_path = work / "retries.json"
    if done.exists():
        return json.loads(done.read_text()), json.loads(notes_path.read_text()) if notes_path.exists() else []
    prompt = job.get("prompt") or None
    words: list[dict] = []
    notes: list[dict] = []
    chunks = cut_points(audio)
    for i, (a, b) in enumerate(chunks, 1):
        part = work / f"words-{i:03d}.json"
        if part.exists():
            d = json.loads(part.read_text())
            ws, note = (d["words"], d.get("note")) if isinstance(d, dict) else (d, None)
        else:
            t0 = time.time()
            raw = _decode(audio[a:b], model, prompt)
            bad = problems("".join(w["word"] for w in raw))
            note = None
            if bad:                                   # second try without the prompt; keep the cleaner one
                raw2 = _decode(audio[a:b], model, None)
                bad2 = problems("".join(w["word"] for w in raw2))
                note = {"chunk": i, "at_s": round(a / SR), "first": bad, "retry": bad2,
                        "kept": "retry" if len(bad2) < len(bad) else "first"}
                if note["kept"] == "retry":
                    raw, bad = raw2, bad2
                raw = _strip_tags(raw)
            off = a / SR
            ws = [{"s": round(w["start"] + off, 2), "e": round(w["end"] + off, 2), "w": w["word"],
                   "p": round(float(w.get("probability", 0)), 3)} for w in raw]
            part.write_text(json.dumps({"words": ws, "note": note}))
            log(f"chunk {i}/{len(chunks)}: {(b - a) / SR / 60:.1f} min of audio in {time.time() - t0:.0f} s, {len(ws)} words"
                + (f"; retried ({', '.join(note['first'])}) -> kept {note['kept']}" + (f", still {note['retry']}" if note['kept'] == 'retry' and note['retry'] else "") if note else ""))
        if note:
            notes.append(note)
        words.extend(ws)
    done.write_text(json.dumps(words))
    notes_path.write_text(json.dumps(notes))
    return words, notes


# ---------- 3. speakers ----------

def diarize(audio: np.ndarray, job: dict, work: Path) -> tuple[list[dict], dict]:
    done = work / "speakers.json"
    if done.exists():
        d = json.loads(done.read_text())
        return d["turns"], d["embeddings"]
    token = os.environ.get("HF_TOKEN")
    if not token:
        raise SystemExit("HF_TOKEN is not set (env or the repo's .env): needed for speaker labels. Use --no-diarize to skip.")
    import torch
    from pyannote.audio import Pipeline
    from pyannote.audio.pipelines.utils.hook import ProgressHook

    pipe = Pipeline.from_pretrained(DIARIZER, token=token)
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    pipe.to(torch.device(dev))
    kw = {}
    if job.get("min_speakers"):
        kw["min_speakers"] = job["min_speakers"]
    if job.get("max_speakers"):
        kw["max_speakers"] = job["max_speakers"]
    log(f"speaker diarization on {dev} {kw or ''}")
    t0 = time.time()
    with ProgressHook() as hook:
        out = pipe({"waveform": torch.from_numpy(audio).unsqueeze(0), "sample_rate": SR}, hook=hook, **kw)
    turns = [{"s": round(t.start, 2), "e": round(t.end, 2), "spk": spk}
             for t, spk in out.exclusive_speaker_diarization]
    emb = {}
    if out.speaker_embeddings is not None:
        for i, spk in enumerate(out.speaker_diarization.labels()):
            emb[spk] = [round(float(x), 5) for x in out.speaker_embeddings[i]]
    log(f"diarization: {len({t['spk'] for t in turns})} speakers, {len(turns)} turns in {time.time() - t0:.0f} s")
    done.write_text(json.dumps({"turns": turns, "embeddings": emb}))
    return turns, emb


def assign(words: list[dict], turns: list[dict]) -> None:
    """Give each word the speaker whose turn overlaps it most (else the nearest turn within 1 s)."""
    j = 0
    for w in words:
        while j < len(turns) and turns[j]["e"] < w["s"] - 1.0:
            j += 1
        best, best_ov, k = None, None, j
        while k < len(turns) and turns[k]["s"] <= w["e"] + 1.0:
            t = turns[k]
            ov = min(w["e"], t["e"]) - max(w["s"], t["s"])   # negative = gap to a nearby turn
            if best_ov is None or ov > best_ov:
                best, best_ov = t["spk"], ov
            k += 1
        w["spk"] = best


# ---------- 4. merge ----------

def to_turns(words: list[dict], max_s: float = 45.0) -> list[dict]:
    """Consecutive words of one speaker -> a turn; long turns split at a sentence end after max_s."""
    out: list[dict] = []
    cur = None
    for w in words:
        spk = w.get("spk")
        brk = cur is None or spk != cur["spk"] or (
            w["s"] - cur["s"] > max_s and cur["text"].rstrip().endswith((".", "?", "!"))) or w["s"] - cur["e"] > 8
        if brk:
            if cur:
                out.append(cur)
            cur = {"s": w["s"], "e": w["e"], "spk": spk, "text": "", "p": []}
        cur["text"] += w["w"]
        cur["e"] = w["e"]
        cur["p"].append(w["p"])
    if cur:
        out.append(cur)
    for t in out:
        t["text"] = " ".join(t["text"].split())
        ps = t.pop("p")
        t["conf"] = round(sum(ps) / len(ps), 3) if ps else None
    return [t for t in out if t["text"]]


def run(job_path: Path, out_dir: Path, *, model: str, diarize_on: bool, audio_dir: Path | None) -> Path:
    job = json.loads(job_path.read_text())
    work = out_dir / "work" / job["video_id"]
    work.mkdir(parents=True, exist_ok=True)
    timing: dict[str, float] = {}

    t0 = time.time()
    audio = get_audio(job, work, audio_dir)
    timing["audio_s"] = round(time.time() - t0, 1)
    dur = full_dur = len(audio) / SR
    log(f"{job['board']} {job['date']}: {dur / 3600:.2f} h of audio")

    # The meeting's real start/end inside the video (music and room noise before a Town Meeting). Audio outside it is
    # never transcribed or diarized; times stay absolute to the video by adding `off` back.
    rng = job.get("content_range") or {}
    r0 = int(rng.get("start") or 0)
    r1 = min(int(rng["end"]), int(dur)) if rng.get("end") else None
    off = float(r0)
    if r0 or r1:
        key = f"{r0}-{r1 or ''}"
        rpath = work / "range.txt"
        if rpath.exists() and rpath.read_text() != key:      # cached words / speakers belong to another range
            for f in [*work.glob("words*.json"), work / "retries.json", work / "speakers.json"]:
                f.unlink(missing_ok=True)
        rpath.write_text(key)
        full = full_dur
        audio = audio[r0 * SR:(r1 * SR if r1 else None)]
        dur = len(audio) / SR
        log(f"meeting range {r0 // 60}:{r0 % 60:02d} to {(r1 or full) / 60:.1f} min ({rng.get('by') or 'set'}): "
            f"{dur / 60:.0f} of {full / 60:.0f} min kept")
    else:
        (work / "range.txt").unlink(missing_ok=True)

    t0 = time.time()
    words, retries = transcribe_words(audio, job, work, model)
    timing["words_s"] = round(time.time() - t0, 1)

    turns, emb = [], {}
    if off:
        retries = [{**n, "at_s": n.get("at_s", 0) + int(off)} for n in retries]
        words = [{**w, "s": round(w["s"] + off, 2), "e": round(w["e"] + off, 2)} for w in words]
    if diarize_on:
        t0 = time.time()
        turns, emb = diarize(audio, job, work)
        if off:
            turns = [{**t, "s": round(t["s"] + off, 2), "e": round(t["e"] + off, 2)} for t in turns]
        timing["speakers_s"] = round(time.time() - t0, 1)
        assign(words, turns)
        # words where the diarizer heard no voice are Whisper filling silence ("Thank you." every 30 s before the
        # Dec 15, 2026 meeting started: all 51 such words in the pilot)
        n0 = len(words)
        words = [w for w in words if w.get("spk")]
        timing["dropped_silence_words"] = n0 - len(words)

    # keep the first real timings: a rerun from the work files takes ~0 s and would hide them
    tpath = work / "timing.json"
    saved = json.loads(tpath.read_text()) if tpath.exists() else {}
    for k, v in timing.items():
        if k.endswith("_s") and v > (saved.get(k) or 0) and v > 5:
            saved[k] = v
    timing = {**timing, **{k: v for k, v in saved.items() if k.endswith("_s")}}
    tpath.write_text(json.dumps(saved))
    segs = to_turns(words)
    speakers: dict[str, dict] = {}
    for s in segs:
        if s["spk"] is None:
            continue
        sp = speakers.setdefault(s["spk"], {"seconds": 0.0, "turns": 0, "first_s": s["s"]})
        sp["seconds"] = round(sp["seconds"] + (s["e"] - s["s"]), 1)
        sp["turns"] += 1

    import importlib.metadata as md
    out = {
        "kind": "transcribe-out", "version": 1,
        "meeting_id": job["meeting_id"], "video_id": job["video_id"], "url": job["url"],
        "board": job["board"], "date": job["date"], "replaces_doc_id": job.get("youtube_doc_id"),
        "duration_s": round(full_dur, 1),
        "content_range": {"start": r0 or None, "end": r1} if (r0 or r1) else None,
        "engine": {"asr": "mlx-whisper", "asr_version": md.version("mlx-whisper"), "model": model,
                   "diarizer": DIARIZER if diarize_on else None,
                   "diarizer_version": md.version("pyannote.audio") if diarize_on else None,
                   "chunk_s": CHUNK_S, "prompted": bool(job.get("prompt"))},
        "timing": timing, "created": time.strftime("%Y-%m-%dT%H:%M:%S"), "retries": retries,
        "speakers": speakers, "speaker_embeddings": emb,
        "segments": segs,
        "words": words,
    }
    path = out_dir / f"transcribe-out-{job['meeting_id']}-{job['video_id']}.json"
    path.write_text(json.dumps(out))
    log(f"wrote {path.name}: {len(segs)} turns, {len(speakers)} speakers, timing {timing}")
    return path


def _job_and_out(path: Path, out_dir: Path | None, *, model: str, diarize_on: bool,
                 audio_dir: Path | None, match_only: bool) -> tuple[dict, Path, dict, Path]:
    """Return (job, out_path, out, work_dir), running Whisper/diarization unless `match_only` or given an out file."""
    data = json.loads(path.read_text())
    target_dir = out_dir or path.parent
    if data.get("kind") == "transcribe-out":
        job_path = path.with_name(path.name.replace("transcribe-out-", "transcribe-job-"))
        job = json.loads(job_path.read_text()) if job_path.exists() else {
            "kind": "transcribe-job", "meeting_id": data["meeting_id"], "video_id": data["video_id"],
            "board": data.get("board", ""), "date": data.get("date", ""), "url": data.get("url", ""),
        }
        out_path = path
        out = data
    elif match_only:
        job = data
        out_path = target_dir / f"transcribe-out-{job['meeting_id']}-{job['video_id']}.json"
        if not out_path.exists():
            raise SystemExit(f"--match-only: {out_path} does not exist yet")
        out = json.loads(out_path.read_text())
    else:
        job = data
        out_path = run(path, target_dir, model=model, diarize_on=diarize_on, audio_dir=audio_dir)
        out = json.loads(out_path.read_text())
    work = target_dir / "work" / out["video_id"]
    return job, out_path, out, work


def _run_in_child(path: Path, out_dir: Path | None, *, model: str, diarize_on: bool, audio_dir: Path | None) -> None:
    """Whisper + diarization for one job in its own process. In a batch, one process keeps the GPU memory of every
    meeting before it, and a 16 GB Mac runs out partway through; exiting is what gives all of it back."""
    cmd = [sys.executable, str(Path(__file__).resolve()), str(path), "--gpu-only", "--model", model]
    if out_dir:
        cmd += ["--out", str(out_dir)]
    if audio_dir:
        cmd += ["--audio-dir", str(audio_dir)]
    if not diarize_on:
        cmd.append("--no-diarize")
    code = subprocess.run(cmd).returncode
    if code:
        how = f"killed by signal {-code}" if code < 0 else f"exit code {code}"
        raise RuntimeError(f"transcription process failed ({how}); see the error above")


def _print_candidates(cands: list[dict]) -> None:
    if not cands:
        print("No matching meetings found.")
        return
    for i, c in enumerate(cands, 1):
        hrs = (c.get("duration_s") or 0) / 3600
        tag = (" [enhanced]" if c.get("enhanced") else "") + (" [flagged]" if c.get("flagged") else "")
        print(f"  {i:>2}) {c['meeting_id']:>5}  {c['date']}  {c['board_slug']:22} {hrs:4.1f}h  {c['video_id']}{tag}  {c['title']}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("jobs", nargs="*", type=Path, help="transcribe-job-*.json (or transcribe-out-*.json with --match-only)")
    ap.add_argument("--out", type=Path, help="output folder (default: the job file's folder, or data/enhanced-transcripts/remote)")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--no-diarize", action="store_true", help="words only, no speaker labels")
    ap.add_argument("--audio-dir", type=Path, help="look here for an already downloaded <video_id>.m4a first")
    ap.add_argument("--no-ai", action="store_true", help="skip the optional small AI pass (still writes speakers-in-*.md)")
    ap.add_argument("--ai-provider", default="auto", choices=["auto", "gemini", "claude", "openai", "openai_compat", "ollama", "none"],
                    help="AI provider for the compact speaker digest (default: auto-detect from .env)")
    ap.add_argument("--min-confidence", default="high", choices=["high", "medium"],
                    help="minimum AI confidence to auto-apply into blank slots (default: high)")
    ap.add_argument("--no-match", action="store_true", help="skip interactive speaker matching prompt")
    ap.add_argument("--skip-done", action="store_true",
                    help="skip jobs whose transcribe-out-<meeting>-<video>.json already exists (use with --no-match for an unattended batch)")
    ap.add_argument("--match-only", action="store_true", help="skip transcription; run matching/review on existing transcribe-out")
    ap.add_argument("--server", help="remote Worker API base URL (or MYTOWN_SERVER), e.g. http://homelab:8077")
    ap.add_argument("--token", help="Worker API token (default: WORKER_API_TOKEN from env/.env)")
    ap.add_argument("--town", help="town slug for --server (default: MYTOWN_TOWN or southborough-ma)")
    ap.add_argument("--list", action="store_true", help="with --server: list eligible meetings and exit")
    ap.add_argument("--pick", action="store_true", help="with --server: pick a meeting interactively from the list")
    ap.add_argument("--meeting", type=int, action="append", default=[], help="with --server: meeting id to pull (repeatable)")
    ap.add_argument("--board", action="append", default=[], help="with --server: board slug to pull (repeatable)")
    ap.add_argument("--since", help="with --server: meetings on or after YYYY-MM-DD")
    ap.add_argument("--redo", action="store_true", help="with --server: include meetings already enhanced")
    ap.add_argument("--flagged", action="store_true",
                    help="with --server: only meetings flagged for an enhanced transcript on the meeting page "
                         "(without --list or --pick, pulls and transcribes all of them)")
    ap.add_argument("--no-push", action="store_true", help="with --server: keep output locally instead of pushing back")
    ap.add_argument("--no-summarize", action="store_true", help="with --server: skip triggering re-summarize after push")
    ap.add_argument("--gpu-only", action="store_true", help=argparse.SUPPRESS)  # the per-job child of a batch
    a = ap.parse_args()
    repo_root = Path(__file__).resolve().parents[2]
    load_env(repo_root)
    if a.gpu_only:
        jp = a.jobs[0]
        try:
            _job_and_out(jp, a.out, model=a.model, diarize_on=not a.no_diarize, audio_dir=a.audio_dir, match_only=False)
        except Exception as e:
            log(f"ERROR {jp.name}: {e}")
            return 1
        return 0

    here = str(Path(__file__).resolve().parent)
    if here not in sys.path:
        sys.path.insert(0, here)
    import speakers as spk_mod

    server = a.server or os.environ.get("MYTOWN_SERVER")
    token = a.token or os.environ.get("WORKER_API_TOKEN") or ""
    town = a.town or os.environ.get("MYTOWN_TOWN") or "southborough-ma"
    job_paths = list(a.jobs)

    if server:
        if not token:
            raise SystemExit("--server requires --token or WORKER_API_TOKEN in .env")
        if a.list:
            cands = spk_mod.fetch_candidates(server, token, town, meetings=a.meeting or None,
                                             boards=a.board or None, since=a.since, redo=a.redo, flagged=a.flagged)
            _print_candidates(cands)
            return 0
        if a.pick or (not job_paths and not a.meeting and not a.board and not a.flagged):
            cands = spk_mod.fetch_candidates(server, token, town, boards=a.board or None, since=a.since, redo=a.redo,
                                             flagged=a.flagged)
            _print_candidates(cands)
            if not cands:
                return 0
            choice = input("Pick row number(s) or meeting id(s) (e.g. 1 or 1599): ").strip()
            if not choice:
                return 0
            for tok in re.split(r"[\s,]+", choice):
                if tok.isdigit():
                    idx = int(tok)
                    if 1 <= idx <= len(cands):
                        a.meeting.append(cands[idx - 1]["meeting_id"])
                    else:
                        a.meeting.append(idx)
        if not job_paths:
            dest_dir = a.out or (repo_root / "data" / "enhanced-transcripts" / "remote")
            job_paths = spk_mod.fetch_jobs(server, token, town, dest_dir, meetings=a.meeting or None,
                                           boards=a.board or None, since=a.since, redo=a.redo, flagged=a.flagged)
            if not job_paths:
                print("No jobs exported for those filters.")
                return 0
            log(f"fetched {len(job_paths)} job(s) from {server} into {dest_dir}")

    if not job_paths:
        ap.error("pass one or more JOB.json files, or use --server")

    results = []
    failed = []
    if a.skip_done and not a.match_only:
        todo = []
        for jp in job_paths:
            try:
                j = json.loads(jp.read_text())
            except Exception:
                todo.append(jp)
                continue
            if j.get("kind") != "transcribe-out" and (
                    (a.out or jp.parent) / f"transcribe-out-{j.get('meeting_id')}-{j.get('video_id')}.json").exists():
                log(f"skip (already done): {jp.name}")
                continue
            todo.append(jp)
        job_paths = todo
        if not job_paths:
            print("Nothing new to transcribe.")
            return 0
    # Run all GPU transcription jobs first so multi-meeting batches don't block waiting on interactive input.
    batch = len(job_paths) > 1
    for jp in job_paths:
        try:
            match_only = a.match_only
            if batch and not match_only and json.loads(jp.read_text()).get("kind") != "transcribe-out":
                _run_in_child(jp, a.out, model=a.model, diarize_on=not a.no_diarize, audio_dir=a.audio_dir)
                match_only = True               # the child wrote the output: just load it
            job, out_path, out, work = _job_and_out(
                jp, a.out, model=a.model, diarize_on=not a.no_diarize, audio_dir=a.audio_dir, match_only=match_only,
            )
        except Exception as e:  # keep an unattended batch going
            if not a.skip_done:
                raise
            log(f"FAILED {jp.name}: {e}")
            failed.append(jp.name)
            continue
        cmp_path = spk_mod.write_compare(job, out, out_path)
        log(f"wrote {cmp_path.name}")
        if out.get("speakers"):
            ai_prov = "none" if a.no_ai else a.ai_provider
            info = spk_mod.resolve_speakers_locally(
                job, out, out_path, ai_provider=ai_prov, min_confidence=a.min_confidence, log=log,
            )
            log(f"wrote {info['review_path'].name} and {info['names_path'].name}")
        else:
            info = None
        results.append((job, out_path, out, work, info))

    if not a.no_match and sys.stdin.isatty():
        for _job, out_path, out, work, info in results:
            if info and out.get("speakers"):
                spk_mod.interactive_match(out, info, work / "audio16k.f32")

    town = next((j.get("town_slug") for j, *_ in results if j.get("town_slug")), town)
    if server and not a.no_push:
        do_push = True
        if not a.no_match and sys.stdin.isatty():
            ans = input(f"\nPush {len(results)} transcript(s) to {server} now? [Y/n]: ").strip().lower()
            do_push = ans in ("", "y", "yes")
        if do_push:
            for _job, out_path, _out, _work, info in results:
                npath = info["names_path"] if info else None
                resp = spk_mod.push_result(server, token, town, out_path, npath, summarize=not a.no_summarize)
                log(f"pushed {out_path.name} -> {resp}")
            return 0

    if failed:
        print(f"\n{len(failed)} job(s) failed (rerun with --skip-done to retry only those): " + ", ".join(failed))
    print("\nNext step (on the server / Docker host or local worker):")
    for _job, out_path, _out, _work, info in results:
        names_flag = " --names auto" if info else ""
        print(f"  towndigest transcribe --town {town} --import {out_path}{names_flag}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
