# Enhanced transcripts on a Mac (Whisper + speakers)

YouTube auto-captions misspell names ("neri" for Neary, "South Hill" for Southville) and don't say who is talking.
This tool re-transcribes chosen meetings from the audio on an Apple Silicon Mac, outside Docker. Docker on a Mac
can't use the GPU, and the Docker PC has none. The worker hands the work out and takes the result back.

```
worker (Mac venv, talks to Docker's Postgres on :5433)       this tool (Mac, Apple GPU)
  towndigest transcribe --export DIR  ── job.json ──▶  transcribe.py  ── out.json ──▶  towndigest transcribe --import
```

## One-time setup

1. Tools on the Mac: `brew install ffmpeg uv` (Node is also needed, for yt-dlp's YouTube step; it is already here).
2. Python environment for this tool (Python 3.13; MLX, PyTorch and pyannote are not on 3.15 yet):
   ```bash
   cd tools/mac-transcribe && uv sync --python 3.13
   ```
   The Whisper model (`mlx-community/whisper-large-v3-turbo`, about 1.6 GB) downloads on the first run.
3. Speaker labels use `pyannote/speaker-diarization-community-1`, a gated model:
   - Sign in at huggingface.co, open that model's page and accept its conditions.
   - Make a read token (Settings → Access Tokens) and add `HF_TOKEN=hf_...` to the repo's `.env`.
   Without it, run with `--no-diarize` (words only).
4. The worker's own venv (`worker/.venv`) already reads `.env` and reaches the Docker database at `localhost:5433`
   and the shared `./data` folder, so no `docker exec` is needed.

## Each time

### Option A: One command over HTTP from a Mac to a remote Docker server

If your worker runs in Docker on another host (set `WORKER_BIND=<tailscale-or-lan-ip>` and `WORKER_API_TOKEN` in `.env`),
the Mac pulls the job, runs on Apple GPU, matches speakers, and pushes the result + triggers re-summarization in one command:

```bash
# List eligible meetings on the server:
tools/mac-transcribe/mac-transcribe --server http://homelab:8077 --list --since 2026-12-01

# Only meetings an editor flagged on the meeting page (add --no-push to review them in Admin → Transcripts first):
tools/mac-transcribe/mac-transcribe --server http://homelab:8077 --flagged --list
tools/mac-transcribe/mac-transcribe --server http://homelab:8077 --flagged --no-push

# Pick interactively (or pass --meeting 1599): pulls bundle -> GPU transcribe -> match -> pushes back + summarizes:
tools/mac-transcribe/mac-transcribe --server http://homelab:8077 --pick
```

Set `MYTOWN_SERVER=http://homelab:8077` in `.env` (alongside `WORKER_API_TOKEN`) to omit `--server` and `--token`.

### Option B: 3-step file bundle flow (local or offline)

```bash
# 1. on the worker / Docker server: list candidates and export a self-contained job bundle
#    (includes voice library, roster, roles, and YouTube captions so the Mac runs offline)
worker/.venv/bin/towndigest transcribe --town southborough-ma --list --since 2026-12-01
worker/.venv/bin/towndigest transcribe --town southborough-ma --export data/enhanced-transcripts/batch --meeting 1599
#    (or inside Docker: docker compose exec worker towndigest transcribe --town southborough-ma --export /data/enhanced-transcripts/batch --meeting 1599)

# 2. on your Apple Silicon Mac (one command):
#    downloads audio, runs Whisper + pyannote on Apple GPU, writes compare-*.md,
#    matches voices locally, runs the small AI ID pass (if a key is in .env),
#    writes review-*.md with ranked YouTube timestamps, and walks you through any
#    remaining speakers interactively (press 'p' for instant local audio, 'v' for YouTube).
tools/mac-transcribe/mac-transcribe data/enhanced-transcripts/batch/transcribe-job-*.json

#    A batch runs each meeting's Whisper + pyannote in its own process (GPU memory is freed between them); add
#    --skip-done to keep going past a failure and to retry only the unfinished ones.
#    Useful flags: --match-only (skip Whisper/diarizer on rerun), --no-ai, --no-match (batch overnight),
#    --no-diarize, --audio-dir data/enhanced-transcripts/audio

# 3. back on the worker / Docker server: import output + names and re-summarize
worker/.venv/bin/towndigest transcribe --town southborough-ma --import data/enhanced-transcripts/batch/transcribe-out-*.json --names auto
worker/.venv/bin/towndigest summarize --town southborough-ma --since-days 7
worker/.venv/bin/towndigest topics chunk --town southborough-ma     # search passages from the new text
```

Undo: `towndigest transcribe --town southborough-ma --restore <video_id>` removes the Whisper copy and shows the
YouTube captions again (then rerun `topics chunk`).

## What import does

- Stores a second transcript on the meeting: source `enhanced-transcript`, key `whisper:<video_id>`,
  `meta.caption_kind = "whisper"`, `meta.speakers` (label, name, talk time, turns), engine and timing.
  Lines read `[h:mm:ss] Speaker 2: ...` or `[h:mm:ss] Kathryn Cook: ...`.
- Marks the YouTube captions `meta.superseded_by`. Summaries, search passages and the meeting page skip them; they
  stay in the database for comparison.
- Copies the full output (every word with its time and confidence, turns, speaker voice embeddings) to
  `data/enhanced-transcripts/<video_id>.json`.
- Re-importing keeps speaker names already given unless `--names` changes them.
- Gives every named speaker their role at that meeting (`meta.speakers[].role`, `role_kind`, `role_source`) from the
  rosters in effect on the meeting date; a names-file object `{"name", "role", "role_kind"}` sets one by hand
  (docs/manual-processes.md, step 4c).

## Vocabulary and the self-check

Each job's prompt is one sentence: the board's Chair and members (`board_members`), then "They discussed" up to four
proper names from the meeting's agenda and the first four words of `towns/<slug>/vocabulary.yaml`. Whisper only reads
a prompt for the window it is decoding, so the tool cuts the audio into ~2-minute chunks at quiet moments and prompts
every chunk.

Lessons from the Dec 15, 2026 Select Board pilot (4h15m, M3 16 GB):
- A comma list in the prompt got repeated back in loops ("Southborough, Southborough, ...") in 16 of 127 chunks, and
  a list of names invited made-up speaker tags ("Kathryn Baxter, Ph.D.:"). A sentence did neither.
- `hallucination_silence_threshold` made Whisper 4x slower and dropped real speech; carrying the previous text
  (`condition_on_previous_text`) pushed the prompt out. Both are off.
- So each chunk is checked (`problems()`: a word repeated 4+ times, a 3-word phrase 5+ times within 40 words, a "Name, Ph.D.:" tag);
  a failing chunk is decoded again without the prompt and the cleaner result kept. The output's `retries` lists them.
- Speed: words about 5x faster than real time (50 min for 4h15m), speakers about 9x (28 min). Speakers are kept in
  `work/<video_id>/speakers.json`, so redoing the words doesn't redo them.
