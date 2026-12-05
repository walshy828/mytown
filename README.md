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
| MA DLS Municipal Databank | `ma_databank_import` | The DLS site blocks automated access, so export reports in your browser and drop the CSV/XLSX into `data/southborough-ma/inbox/databank/` (file name = report name). Imported on the next run, then moved to `imported/`. |
| YouTube "Southborough Remote Meetings" | `youtube_channel` | Captions only (never video) via yt-dlp, from the Live and Videos tabs. Board + date from the title (stream date for undated titles). Missing captions are retried for 10 days. 20s between videos to avoid YouTube 429s; at most 40 per run. Transcripts are `[h:mm:ss]` lines; the meeting page links each timestamp to the video. |
| Town Meeting Information page | `page_watch` | New version when the text or document links change; records which links were added. |
| MySouthborough | `rss` | Full text kept privately for summarizing; the web app shows headline + link only (copyrighted). |

## Adding a town

Copy `towns/southborough-ma.yaml` to `towns/<new-slug>.yaml`, change the sources and boards, restart the worker.
CivicPlus towns reuse the Agenda Center adapter as is.
