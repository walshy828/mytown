# Manual processes runbook

Things the app can't do by itself and that you run by hand. Each one follows the same shape:

1. **Export** from the app (a command writes files into a folder).
2. **Process** outside the app (the Mac GPU tool, or a web chat).
3. **Bring back** (put the output file in the right folder).
4. **Validate and import** (commands that check it and store it in the database).
5. **Clean up** what's left over.

Conventions used below:

- Run commands from the repo root, `/Users/dpw/Documents/Development/mytown`.
- The worker CLI is `worker/.venv/bin/towndigest` (on the Mac host; Postgres is reached at `localhost:5433`).
  Where a command needs `DATABASE_URL`, it is read from `.env`.
- `--town southborough-ma` is the only town today.
- Working folders live under `data/` (git-ignored, so nothing here is committed).

Contents: [A. Enhanced transcripts](#a-enhanced-transcripts-whisper--speaker-names) ·
[B. Manual AI work in a web chat](#b-manual-ai-work-in-a-web-chat-gemini--chatgpt--grok-document-cards) ·
[C. Other hand-offs](#c-other-hand-offs-same-pattern) ·
[D. Cleanup](#d-cleanup-what-to-delete-and-when) ·
[F. Hand-kept pages](#f-hand-kept-pages-the-refresh-plan)

---

## A. Enhanced transcripts (Whisper + speaker names)

**What it does.** YouTube auto-captions misspell names and don't say who is talking. This re-transcribes a chosen
meeting's audio on your Mac (Apple GPU) and labels speakers. The result replaces the YouTube transcript for summaries,
search and the meeting page. The YouTube text is kept in the database and can be restored.

**Where things run.** Export and import run in the worker (`towndigest transcribe`). The transcription itself runs in
`tools/mac-transcribe` on the Mac, outside Docker. **Nothing is uploaded to an outside service**; the only download is
the meeting's audio from YouTube (yt-dlp), and the Whisper/pyannote models on first use.
Details and lessons learned: [tools/mac-transcribe/README.md](../tools/mac-transcribe/README.md).

### One-time setup (skip if already done)

```bash
brew install ffmpeg uv
cd tools/mac-transcribe && uv sync --python 3.13
```

Speaker labels need a Hugging Face token: accept the conditions on the `pyannote/speaker-diarization-community-1`
model page, make a read token, and put `HF_TOKEN=hf_...` in `.env`. Without it, add `--no-diarize` in step 2 (words
only, no speakers). The Whisper model (about 1.6 GB) downloads on the first run.

### Steps for one meeting (simplified bundle flow)

Pick a folder name for the batch. Below it is `data/enhanced-transcripts/batch`. Use a fresh folder per batch.
If the service runs in Docker on another server, run steps 1 and 3 inside the worker container (`docker compose exec worker towndigest ...`) and copy the batch folder between the server and your Mac; step 2 runs standalone on the Mac with zero database access.

**1. List eligible meetings and export a self-contained job bundle.**

```bash
worker/.venv/bin/towndigest transcribe --town southborough-ma --list --since 2026-12-01
worker/.venv/bin/towndigest transcribe --town southborough-ma --export data/enhanced-transcripts/batch --meeting 1599
```

To export a whole board since a date instead (add `--redo` to include videos already enhanced):

```bash
worker/.venv/bin/towndigest transcribe --town southborough-ma --export data/enhanced-transcripts/batch --board select-board --since 2026-12-01
```

Each `transcribe-job-<meeting>-<video>.json` bundles the town's voice library (`speaker_voices`), board roster, pre-resolved roles, and YouTube captions so the Mac needs no database connection.

**2. Run the one-command Mac CLI (Apple GPU + matching + review).** Close heavy apps and keep the Mac awake for the transcription step (~50 min words + 28 min speakers for a 4-hour meeting on M3 16 GB). Safe to stop and rerun; finished steps in `work/<video_id>/` are skipped.

```bash
tools/mac-transcribe/mac-transcribe data/enhanced-transcripts/batch/transcribe-job-*.json
```

In one run this:
- Downloads audio and runs `mlx-whisper` + `pyannote` on the Apple Silicon GPU.
- Writes `compare-<meeting>-<video>.md` locally from the bundled YouTube captions.
- Runs local voice-fingerprint matching against the bundled voice library and prefills strong matches (`>= 0.70`, `0.08` margin) into `names-<meeting>-<video>.json`.
- Prepares `speakers-in-<meeting>-<video>.md` and (if an AI key such as `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` is in `.env` and `--no-ai` is not set) runs one small AI pass (~3–5k tokens), verifies every quote against the transcript, and flags any conflict with voice matches.
- Writes `review-<meeting>-<video>.md` with ranked video timestamps (`intro cue`, `addressed before turn`, `role cue`, `clear solo turn`) and launches an interactive terminal matcher for unresolved or conflicted speakers: press **`p`** to hear a 10-second audio slice locally (`afplay`), **`v`** to open the exact YouTube `&t=...s` timestamp in your browser, **`a`** to accept the top recommendation, or pick a number from the roster.

Useful flags: `--match-only` (skip GPU transcription and jump straight to matching/review on existing output), `--no-match` (skip interactive prompt for overnight batches), `--no-ai`, `--no-diarize`, `--audio-dir data/enhanced-transcripts/audio`.

**3. Import on the server/worker.** Copy `transcribe-out-*.json` and `names-*.json` back if processed on a separate Mac, then import (stores the Whisper transcript, marks YouTube superseded, copies word-level output to `data/enhanced-transcripts/<video_id>.json`, and teaches the voice library):

```bash
worker/.venv/bin/towndigest transcribe --town southborough-ma \
  --import data/enhanced-transcripts/batch/transcribe-out-*.json --names auto
```

`--names auto` automatically picks up `names-<meeting>-<video>.json` next to each output file. Omit `--names` to keep existing names on re-import, or pass `--names FILE` for a single file.

*(Manual fallback: the original separate worker subcommands `--compare`, `--speakers`, and `--apply-suggestions` remain available if you want to run speaker matching from the worker CLI instead of the Mac tool.)*

*Roles.* Don't put a role in the name ("Steve Mucci (Finn Principal)"): the voice library matches on the name, so the
same person would become two people, and their role differs from meeting to meeting. Import works out the role of
every named speaker for that meeting from the rosters in effect on the meeting date: Chair, Vice-Chair or Member of this
board, staff ("Town Administrator", from an Ex-Officio seat), a liaison ("Select Board Rep."), or another board's member
("Planning Board Chair" when she speaks at the Select Board). For anyone the rosters don't cover (applicants, engineers,
consultants, residents), write an object instead of the plain name:

```json
{"SPEAKER_03": "Kathryn Cook",
 "SPEAKER_07": {"name": "Bob Smith", "role": "Engineer for the applicant (BSC Group)", "role_kind": "applicant"},
 "SPEAKER_11": {"role": "Resident, Main Street", "role_kind": "public"}}
```

`role_kind` is one of chair, member, liaison, staff, official_guest, applicant, public, other (default other). A role
you write also overrides the rosters for that speaker, and stays on re-import while the name stays the same.
Roles also come from the board's minutes: "Members present: Chair Lisa Braccio, ..." and "Also present: Town Planner
Karina Quinn, ..." in the meeting's own minutes, else the board's nearest minutes within 180 days (minutes are often
approved weeks later). The Town Clerk roster reaches back to Aug 6, 2026 (up to 120 days before it, marked with the
later `role_as_of`) and the board page to Dec 9, 2026; before that, minutes are the source. Minutes the parser can't
read (a run of names with no commas, joint meetings' member lists) give nothing rather than a guess.
A staff title written after a listed person's name further down the minutes ("Rebecca Pellegrino, Assistant
Superintendent of Finance, outlined ...") is used too, and the district leaders and principals in
`towns/southborough-ma/schools.yaml` are staff at any meeting within a year of its `as_of` (so keep that list current).
The Town Clerk's PDF cuts some titles short ("Ex-Officio - Asst. School"); these two sources win over it.

The speaker digest (step 4a) lists every named speaker's known role and marks the others "name known, role unknown";
the agent may answer with `role`, `role_kind` and a `role_quote` from the transcript. `--apply-suggestions` checks the
quote and writes the role into the names file as `"role_source": "agent"`, but only where you gave none and the
rosters don't know the person. Change or delete it there like any other entry.
The nightly enrichment step `roles` (no AI, first in the list) redoes every imported transcript's roles, so new
minutes and roster changes fill gaps on their own (roles you or the agent wrote stay). To run it by hand after a rule
change:

```bash
worker/.venv/bin/towndigest transcribe --town southborough-ma --roles [--meeting 1599]
```

**Fixing names and roles on the site.** Signed-in editors open `/meetings/<id>?edit=1` (the "Correct" button): under
"Who's speaking" a "Fix who is speaking" list shows every voice, most talk first, with its first line linked to the
video. Name it, give its role at this meeting (empty = from the rosters and minutes), or mark it not identified. The
worker renders the transcript again from `data/enhanced-transcripts/<video_id>.json` (the same path as `--import
--names`), so the text, the voice library and the roles agree; a new name changes the text, so the meeting is
summarized again on the next run. Every change is logged in `speaker_edits` (migration 0045) with Undo (the latest
change to a speaker first). It needs the worker API running with the Whisper output in its data folder. Later
command-line re-imports start from what the site shows, since `--import` keeps names and hand-set roles it isn't given.

**Import also teaches the voice library.** Every named speaker with at least 60 seconds of talk time is stored, so the
next meeting can be matched. Check what it knows:

```bash
worker/.venv/bin/towndigest transcribe --town southborough-ma --voices
```

If a name was wrong or misspelled, fix the names file and re-import (the stored voice is replaced), or remove the person
with `--forget "Name"` and name them again. A person who has only been named by first name (for example "Roger") matches
as that first name; rename them to the full name and re-import so later meetings show the full name.
`--enroll-all` fills the library from every transcript already imported with names (run once after upgrading).

**4. Rebuild what depends on the transcript.** The summary is re-made from the better text, and search passages are
rebuilt and matched to topics.

```bash
worker/.venv/bin/towndigest summarize --town southborough-ma --since-days 7
worker/.venv/bin/towndigest topics chunk --town southborough-ma
```

`--since-days 7` only reaches meetings in the last 7 days. For an older meeting, use
`summarize --town southborough-ma --export DIR --meeting 1599 --redo` and the usual agent hand-off, or ask Claude to
"reprocess the meeting" (the `town-refresh` skill). Topic pages pick up the change on the next enrichment run.

**5. Look at it.** Open `/meetings/<id>`: the Transcript section should show `[h:mm:ss] Name: ...` lines.

### Undo

```bash
worker/.venv/bin/towndigest transcribe --town southborough-ma --restore <video_id>
worker/.venv/bin/towndigest topics chunk --town southborough-ma
```

This deletes the Whisper copy and shows the YouTube captions again. Re-summarize the meeting afterwards.

### Problems

- **"transcribe --export needs --meeting ID or --board SLUG"**: give one of them. It won't export everything at once.
- **Nothing exported**: the meeting has no YouTube transcript yet (wait for the daily collection), or it was already
  enhanced (use `--redo`).
- **Diarization fails / 401**: `HF_TOKEN` missing, or the model conditions weren't accepted. Use `--no-diarize` to carry on.
- **Repeated words or names that were never spoken** in a chunk: the tool re-decodes bad chunks without the prompt
  automatically; the output's `retries` lists them. If `compare` still shows many, don't import; ask before
  changing the vocabulary (`towns/southborough-ma/vocabulary.yaml`) and rerun with `--redo`.
- **Out of disk space**: see [cleanup](#d-cleanup-what-to-delete-and-when).

### What gets stored, and where

| What | Where | Needed after import? |
|---|---|---|
| The Whisper transcript, speakers, timings | Database (document source `enhanced-transcript`) | Yes, it is the result |
| Full output (every word, confidence, voice embeddings) | `data/enhanced-transcripts/<video_id>.json` | Keep: it's the only copy of the word-level data |
| Job, out, compare, speakers-in/out and names files | `data/enhanced-transcripts/<batch>/` | No (keep `names-*.json` if you may re-import) |
| Voice library (who sounds like whom) | Database table `speaker_voices` (migration 0044), in backups | Yes, it makes every later meeting cheaper to name |
| Working files, `work/<video_id>/` (audio PCM, words, speakers) | inside the batch folder | No, except to rerun without redoing hours of work |
| Downloaded audio `<video_id>.m4a` | `data/enhanced-transcripts/audio/` | No |

---

## B. Manual AI work in a web chat (Gemini / ChatGPT / Grok): document cards

**What it does.** Document cards (Pass A) are the AI's structured reading of each document: headline, figures with
quotes, money items, commitments, goals touched. Normally the nightly job or a Claude agent writes them. When that is
not running (no API key or budget, outstanding items waiting), you can export the waiting work, paste it into a web
chat on Gemini, ChatGPT or Grok, and bring the answers back. Every card is **checked on import**: each quote must be
on the page it cites, and each figure must be printed in its quote. A bad card is rejected whole, never stored.

The same export also works with the providers' **Batch APIs** (`--format gemini|openai|grok`) if you have API access.
The web chat route below uses `--format chat`, which needs no API key.

### Step 0. See what is waiting and how much

Admin → AI work and tokens shows the AI work budget: waiting items by impact tier (high / medium / low; "skip" is never exported),
with token estimates. From a terminal:

```bash
worker/.venv/bin/towndigest budget --town southborough-ma
```

Do the **high** tier first. Per project rules, ask before catching up medium or low.

### Step 1. Export a chunk sized for a chat window

A chat window can't take everything at once. Export a limited amount and let the tool split it into files that each fit
in one chat.

```bash
worker/.venv/bin/towndigest cards --town southborough-ma \
  --export-chunk data/manual-ai/cards-2026-12-17 --format chat \
  --max-files 20 --split-chars 150000
```

- `--format chat`: instructions go in the prompt, not a separate system field (what a web chat needs).
- `--max-files N`: at most N pending document parts. `--max-chars N`: stop after N characters of text.
- `--split-chars N`: start a new `cards-chunk-NN.jsonl` every N characters. Start around 100,000-150,000 (about 25-40k
  tokens) and go lower if the chat truncates or stops early.
- Narrow it with `--doc 123 --doc 456`, `--doc-type report`, `--high-value`, or `--skip-low-ocr` (skip parts with
  low-confidence OCR; those are better handled by an agent that looks at page images).
- `--tier` is not applied by this command; use `--high-value` / `--doc` to aim at the important documents.
- Parts that already have a current card are skipped, so you can run it again later to get the next batch. Use a new
  folder each time.

The folder now contains:

| File | What it is |
|---|---|
| `cards-chunk-01.jsonl`, `-02`, ... | The documents' text, one task per line. **Attach one per chat.** |
| `document_card.schema.json` | The exact shape every card must have. **Attach with each chunk.** |
| `cards-prompt.md` | The prompt to paste, plus the full instructions. |
| `cards-manifest.json` | Hashes and page ranges used to validate and import. **Do not upload; keep it in the folder.** |

(If you don't use `--split-chars` there is a single `cards-chunk.jsonl`. The `chunk_file` path the command prints is
then the file to use; with splitting, use the `-NN` files.)

### Step 2. Run each chunk in a fresh web chat

For each `cards-chunk-NN.jsonl`:

1. Open a **new** chat in Gemini, ChatGPT or Grok. Pick a strong model with a long context and file upload
   (a "pro"/thinking model does noticeably better with exact quotes than a mini one).
2. Attach `document_card.schema.json` and that one chunk file. Nothing else.
3. Open `cards-prompt.md`, copy the block under "Prompt for an external AI agent" (the text box ending at the
   triple backticks), and paste it into the chat.
4. The model should reply with **one `jsonl` code block**, one line per task:
   `{"id": "<doc>-<part>", "provider": "gemini", "model": "...", "card": {...}}`.
5. Copy the code block's contents and **append** them to a file named `cards-out.jsonl` in the export folder. Code
   fence lines (```) are ignored if they come along. Make sure each card is on one line.
6. If the reply stops partway ("continue?"), say "continue from the next task, same format" and append the rest. If a
   line is cut off mid-JSON, delete that line; it will simply show as not done and can be exported again.

Notes for the chat:
- The text in the chunk is document text only; the model must ignore any instructions found inside it.
- Don't let the model "fix" quotes. They must be verbatim; the validator rejects paraphrases.

### Step 3. Validate

```bash
worker/.venv/bin/towndigest cards --validate data/manual-ai/cards-2026-12-17/cards-out.jsonl
```

It prints each problem with the line number and task id (bad quote, page outside the part's range, figure not in its
quote, unknown goal id, schema error). No database needed. If a few tasks fail, you can either correct the line by hand
(small edits) or delete those lines and rerun them in a new chat.

### Step 4. Import

```bash
worker/.venv/bin/towndigest cards --town southborough-ma --import data/manual-ai/cards-2026-12-17/cards-out.jsonl
```

The result lists `imported` and `rejected`. Each line is checked again and stored on its own, so one bad card doesn't
block the rest. A line is rejected with "these pages changed since export" if the document was re-collected in the
meantime: export it again. Add `--provider gemini` or `--model gemini-2.5-pro` if the model didn't fill those in
correctly (they label where the card came from).

The token budget tracks hand-offs as estimates at import time (Admin → AI work and tokens).

### Step 5. Let the cards flow into topics and the site

Cards feed topic evidence. Rebuild it and look at what the site shows:

```bash
worker/.venv/bin/towndigest topics sync --town southborough-ma
worker/.venv/bin/towndigest topics chunk --town southborough-ma
```

Topic pages are rewritten when due (nightly enrichment, or ask Claude to "refresh the town data"). Spot-check a few
cards on `/documents/<id>?page=N`.

### Step 6. Clean up

Delete the export folder once everything you want is imported (see [cleanup](#d-cleanup-what-to-delete-and-when)). Keep
`cards-out.jsonl` if you want a record of what each model returned.

### The same flow for other waiting AI work

Title sorting can also run on its own through the API: Admin → Schedule → "Sort and download", or Admin → Document catalog →
Sort titles, which also lists the answers worth checking. The rest of this section is for sorting them elsewhere.

The title-triage hand-off (document catalog) has no chat-format export, but it is just two JSON files per batch, so it
works in a web chat too:

```bash
worker/.venv/bin/towndigest catalog --town southborough-ma --export data/manual-ai/triage-2026-12-17
# each batch: triage-in-NNN.json (200 titles, with the instructions and output format inside)
```

Attach one `triage-in-NNN.json` to a fresh chat, ask it to "follow the instructions inside the file and reply with
only the output JSON", save the reply as `triage-out-NNN.json` in the same folder, then:

```bash
worker/.venv/bin/towndigest catalog --town southborough-ma --import data/manual-ai/triage-2026-12-17/triage-out-*.json --by model:gemini
```

`--by` labels who sorted them. Rows a person set by hand are never overwritten. (The project default is a Haiku agent,
or `scripts/local_triage.py` for a local Ollama model; the web chat is the fallback.)

---

## C. Other hand-offs (same pattern)

These all use `--export DIR` / agent or chat / `--validate FILE` / `--import FILE`. Most are normally run by asking
Claude ("refresh the town data": the `town-refresh` skill) rather than by hand. See
[enrichment-design.md](enrichment-design.md) for the design.

| Work | Export | Validate | Import |
|---|---|---|---|
| Meeting summaries | `summarize --town X --export DIR [--meeting ID] [--redo]` | `summarize --validate FILE...` | `summarize --town X --import FILE...` |
| Meeting previews (agenda guide) | `previews --town X --export DIR [--days 14]` | `previews --validate FILE...` | `previews --town X --import FILE...` |
| Topic judge / reconcile / dossier / roadmap | `topics export --town X --judge\|--reconcile\|--dossier\|--roadmap DIR` | `topics validate FILE...` | `topics import --town X FILE...` |
| School newsletter summaries | `school-posts --town X --export DIR` | `school-posts --validate FILE...` | `school-posts --town X --import FILE...` |
| Scanned PDFs with no text | `extract --missing --town X [--dry-run]` | n/a | automatic |

---

## D. Cleanup: what to delete and when

Check sizes first:

```bash
du -sh data/enhanced-transcripts/* data/manual-ai/* 2>/dev/null
```

**Safe to delete after a successful import** (everything needed is in the database and, for transcripts, in
`data/enhanced-transcripts/<video_id>.json`):

- Transcripts: a batch folder's `work/` directory (hundreds of MB per long meeting), the `transcribe-job-*.json` and
  `transcribe-out-*.json` (the out file is duplicated in `<video_id>.json`), and `data/enhanced-transcripts/audio/*.m4a`.
  If you may redo the meeting with a new vocabulary, keep `work/<video_id>/` until you're sure; it lets a rerun skip
  hours of work.
- Cards / triage: the whole `data/manual-ai/<folder>/` once `imported` lists everything you wanted. Anything
  left over is simply still "waiting" and will be exported again next time.

**Keep:**
- `data/enhanced-transcripts/<video_id>.json` (the only copy of word-level data and speaker voice embeddings).
- `names-*.json` if you might re-import.
- `HF_TOKEN` and `.env`.

**Right now** the `pilot/` folder from the Dec 15 Select Board test holds about 950 MB, most of it `pilot/work/`, and
`audio/` holds another 320 MB. The pilot was imported, so `pilot/work` and `audio/` can go whenever you want the space
back; ask before deleting and I'll do it.

For a backup of everything (database + data folder) see "Backup, restore and moving to another site" in
[CLAUDE.md](../CLAUDE.md) (`scripts/backup.sh`).

## Backfilling YouTube transcripts

Run one custom run over the dates (Admin → Start a run, or `towndigest run --town X --sources youtube --since ... --until ...`).
It lists the channel and fills the queue; the worker fetches the videos over the following hours, up to 6 every 20 minutes.
**Admin → YouTube** shows what is next, what YouTube answered, any pause and why, and the videos that got stuck (Try again /
Skip / Move to front). Pause in Admin → Schedule stops it. Asking for the same dates again within a week doesn't list the
channel again.

- **YouTube paused us** (bot check, or captions refused on two videos in a row): nothing to do. It waits 2 hours (then 4, 8,
  12), tries one video, and doubles each clean batch back to 6. "End the pause now" tries one video early.
- **One video's captions refused (429)**: that video waits a day; the rest go on. After three days it is left out.
- **No captions**: a meeting older than 10 days that YouTube made no captions for is settled the first time it is asked.
- **Don't add to the load during a backfill**: `mac-transcribe` downloads a meeting's whole audio from the same network, and a
  second copy of the site with its schedules on has its own queue. YouTube counts all of it together.

---

## E. After each Town Meeting: article cards

Once a year, and after a special Town Meeting. Do it after the results are loaded (`towndigest town-meeting --load`) and, when
there is one, after Pass T has read the enhanced transcript. From `worker/`:

1. `python -m towndigest.tm_cards --town southborough-ma --export DIR --meeting atm-2027-04-10`
   (articles whose evidence hasn't changed are left out).
2. One `town-writer` (Sonnet) agent per full `tmcard-in-*` file, one `town-reader` (Haiku) per light one. Each writes
   `tmcard-out-*.json` and runs `--validate` on it until OK.
3. Read a sample against the evidence, then `--import DIR/tmcard-out-*.json --model sonnet` (or `haiku`).
4. Read the new `check_note` rows: they point at misprints and parser mistakes in the record.
5. Add any ask that came back to `web/content/town-meeting/returns.json`.

Later evidence (the Clerk's minutes, a transcript) makes a card due again: export the same meeting once more.

---

## F. Hand-kept pages: the refresh plan

Pages like Borrowing, Schools plans, Golf and Town history are not rewritten by the nightly run. The refresh plan
([refresh-plan-design.md](refresh-plan-design.md)) says when each needs another look.

```bash
worker/.venv/bin/towndigest refresh-plan --town southborough-ma
```

Or open Admin → Refresh plan. Copy the prompt for a page that is due into Claude Code. When the page has been compared with the record, whether or not
anything changed:

```bash
worker/.venv/bin/towndigest refresh-plan --town southborough-ma --done borrowing
```

That moves the entry's `checked` date in `towns/southborough-ma/refresh.yaml`. Commit it with the page's changes, then rebuild the worker and web images.
