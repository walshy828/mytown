# Town Dashboard

A private web app that keeps a resident up to date on local government: meetings, decisions, budget and
taxes, risks and opportunities, and open volunteer seats. The first town is Southborough, MA.
Background and design notes: [TOWN_DIGEST_HANDOFF.md](TOWN_DIGEST_HANDOFF.md).

```
towns/<slug>.yaml   one file per town: sources, boards, branding, schedule
worker/             Python: collectors, built-in scheduler, Run-now API, (later) AI summaries
web/                Next.js dashboard (reads Postgres)
db/migrations/      SQL schema, applied by the worker on start
data/               raw text, inbox drops, exports (git-ignored; readable by Claude Desktop)
```

No n8n: the worker schedules itself from `schedule.ingest_cron` in the town file, posts run summaries
and errors to ntfy, and the web app's **Admin** page has **Run now** and **Backfill** buttons.

## Run locally

```bash
cp .env.example .env            # then set POSTGRES_PASSWORD / DATABASE_URL / WORKER_API_TOKEN
docker compose up -d db         # Postgres on localhost:5433

cd worker && uv venv && uv pip install -e ".[dev]"
.venv/bin/towndigest migrate
.venv/bin/towndigest run --town southborough-ma --sources vacancies    # one source
.venv/bin/towndigest run --town southborough-ma --since-days 180 --backfill
.venv/bin/towndigest serve      # scheduler + API on :8077

cd ../web && npm install && ln -sf ../.env .env.local && npm run dev   # http://localhost:3000
```

Tests (no network; the DB test needs `docker compose up -d db`):

```bash
cd worker && .venv/bin/python -m pytest -q
```

## Run on the homelab

```bash
docker compose up -d --build    # db + worker + web; web bound to 127.0.0.1:3000 (set WEB_BIND to expose on the LAN)
```

Set `HOST_DATA_DIR=/mnt/server/town-digest` in `.env` to put the raw text on the NAS.

## Sources (Southborough)

| Source | Adapter | Notes |
|---|---|---|
| Agenda Center | `civicplus_agendacenter` | Agendas, packets (revised wins), minutes (re-checked for 90 days). Uses `southboroughma.gov` without `www`. The site resets connections on bursts, so requests are spaced ≥3s with backoff. |
| Vacancy list PDF | `pdf_watch` (kind `vacancies`) | Stored only when the PDF changes; parsed into seats per committee. |
| MA DLS Municipal Databank | `ma_databank_import` | The DLS site blocks automated access, so an admin exports each report in a browser and uploads it on **Admin → Budget data** (direct report links and steps are there). The worker saves it to `data/southborough-ma/inbox/databank/<report>.xlsx` and imports it right away; files dropped into that folder by hand are imported on the next run. |
| Annual Budgets page | `budget_documents` | Each "FY.. Budget" PDF (revenue/expenditure recap and department budgets) plus the tax rate history PDF, parsed into `fiscal_metrics`. Voted figures beat requested ones (`town_budget_proposed`, kept out of the charts); for each year the next year's recap wins over multi-year history tables. Re-read only when a PDF changes or `PARSER_VERSION` is bumped. The 350-page detail budget books are skipped. |
| YouTube "Southborough Remote Meetings" | `youtube_channel` | Captions only (never video) via yt-dlp, from the Live and Videos tabs. Board + date from the title (stream date for undated titles). Missing captions are retried for 10 days. 20s between videos to avoid YouTube 429s; at most 40 per run. Transcripts are `[h:mm:ss]` lines; the meeting page links each timestamp to the video. |
| School committee videos | `youtube_channel` | Southborough Access Media (K-8 School Committee) and Northborough Media Connection (Regional and Combined committees). These channels post other programs too, so `include_title_regex` keeps only school committee titles and `board_rules` route each title to its board. Dates like "May 20, 2026" are parsed. |
| School committee packets & minutes | `drive_meeting_folders` | The district's public Google Drive folders (linked from nsboro.k12.ma.us), listed via Drive's embed view, no key needed. One folder per meeting (`SSC 2026_12_09`), canceled / no-quorum flags from folder names, minutes matched by date. Files are re-downloaded only when Drive's modified date changes. |
| Town Meeting Information page | `page_watch` | New version when the text or document links change; records which links were added. |
| Town Meeting, STM warrant and Annual Town Reports pages | `page_watch` + `fetch_documents` | Also downloads each linked Document Center PDF once (kind `town_doc`): warrants, certified results, article presentations, annual reports, the regional dispatch IMA. PDFs with no text layer are flagged `meta.scanned` (they need OCR). Oversized files are skipped once, not retried. |
| Select Board goals | `towns/<slug>/goals.yaml` | Hand-entered goals (liaisons, status notes with cited meetings, search terms) and Town Meeting article results. Synced to `goals` / `warrant_articles` on every start; shown on **/goals**. Goal ids are given to the AI meeting summaries, which tag items with `goal_ids`. |
| State school profiles | `dese_profiles` | Students with disabilities, plus enrollment by grade back to 1995 for the district, the regional high school and the peer districts in the town file. Past years are fetched once. |
| Census Bureau | `census` | Population, households, age, income and housing mix for the About page. Needs a free `CENSUS_API_KEY`. |
| Building permits | `census_permits` | New homes authorized each year by building size (Census Building Permits Survey place files, no key). Years the town only partly reported are estimates; the About page leaves off the latest partial years. |
| Affordable housing | `shi_import` | The state's Chapter 40B Subsidized Housing Inventory summary. mass.gov blocks downloads, so save the spreadsheet in `data/<town>/inbox/shi/` (put the year in the file name, e.g. `shi-2025.xlsx`). Column names are matched by wording, not position: check the first import. |
| MySouthborough | `rss` | Full text kept privately for summarizing; the web app shows headline + link only (copyrighted). |

## AI summaries

After each collection run the worker:
1. imports Claude Desktop files from `data/<town>/inbox/summaries/`,
2. summarizes new or changed meetings (transcript and/or minutes) with the API provider, if one is configured,
3. refreshes `data/<town>/for-claude/` (instructions, JSON schemas, and `pending_meetings.json`) for anything still unsummarized.

Every Saturday (`schedule.digest_cron`) it writes the weekly digest, updates the topic pages (timelines only
grow), saves `data/<town>/digest/weekly/YYYY-Www.{json,md}`, and pushes 3 headlines to ntfy `town_digest`.

| Setting | Meaning |
|---|---|
| `AI_PROVIDER` | `gemini` (default), `claude`, `openai`, `openai_compat`, or `none` |
| `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Without the chosen provider's key, only Claude Desktop summaries are used |
| `OPENAI_COMPAT_BASE_URL` / `OPENAI_COMPAT_API_KEY` | For `openai_compat` (any OpenAI-compatible Chat Completions endpoint, e.g. DeepSeek via `https://api.sandbase.ai/v1`). Needs `AI_MODEL`; the key falls back to `OPENAI_API_KEY`; `AI_MAX_OUTPUT_TOKENS` sets the output-token cap for every call (empty = each pass's own) |
| `AI_PROFILES`, `AI_PROFILE_<NAME>_*`, `AI_COOLDOWN_MINUTES` | Several AI accounts in order (e.g. `default,deepseek,gemini_b`). On a rate limit or quota error the next account takes the call and the first rests for `AI_COOLDOWN_MINUTES`. `AI_PROFILES_TRIAGE` / `AI_PROFILES_DIGEST` give a job its own order (headlines use the lite models, in the triage order). A truncated answer is retried once with twice the output room, not passed to the next account. Each profile has `_PROVIDER`, `_API_KEY`, `_MODEL`, `_TRIAGE_MODEL`, `_DIGEST_MODEL`, `_BASE_URL`. See `.env.example` |
| `AI_MODEL`, `AI_DIGEST_MODEL` | Model overrides. Defaults: `gemini-flash-latest`, `claude-opus-5-5`, `gpt-5` |
| `AI_TRIAGE_MODEL` | Lite model for bulk classification (`get_provider("triage")`). Defaults: `gemini-flash-lite-latest`, `claude-haiku-5-5`, `gpt-5-mini` |
| `AI_MAX_MEETINGS_PER_RUN` | Cost guard (default 30) |

Summaries are cached by a hash of their input documents, so re-runs cost nothing until something changes
(for example, minutes posted weeks later). Manual runs:

```bash
worker/.venv/bin/towndigest summarize --town southborough-ma --since-days 21
worker/.venv/bin/towndigest digest --town southborough-ma --no-push
```

## The web app

| Page | What it shows |
|---|---|
| Overview `/` | This week's digest, key numbers, decisions ahead, next 7 days, recent votes, ways to help. **Deep dive** adds risks and opportunities, money items, every recent meeting and local news. |
| Decisions `/decisions` | Upcoming decisions (who decides, by when), a week-by-week calendar of meetings and deadlines, recent votes |
| Budget & taxes `/budget` | Plain-English explainer, trend charts and spending breakdown from the town's budget documents and Databank exports, money discussed at meetings, budget topics |
| Admin `/admin` | Inbox of what waits for an editor, review queues, sources, **Budget data** (Databank uploads with freshness per report, town budget documents read), pipeline, runs and schedule ([design](docs/admin-design.md)) |
| Topics `/topics` | Ongoing issues with key numbers, timeline, risks and open questions (from the weekly digest, or built from meeting summaries until one exists) |
| Meetings `/meetings` | Archive filterable by board; each meeting page has documents, video, AI summary and the timestamped transcript |
| Get involved `/involved` | Open board seats, how to speak up, board directory with last/next meeting |
| Learn `/learn` | Massachusetts civics explainers (`web/content/learn/*.md`) |

The Basics / Deep dive switch is remembered in a cookie. Charts are server-rendered SVG with a table view.

## Adding a town

Copy `towns/southborough-ma.yaml` to `towns/<new-slug>.yaml`, change the sources and boards, restart the worker.
CivicPlus towns reuse the Agenda Center adapter as is.
