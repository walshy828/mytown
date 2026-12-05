# Town Digest — Project Handoff for Claude Code

**Owner:** Dan Walsh (Southborough, MA) · **Written:** 2026-12-05 · **Status:** design proven by hand on one week of Southborough data; collector prototype written but not yet run against live sites.

## 1. What we're building

A multi-town system that:

1. **Ingests** public local-government content on a schedule: meeting video captions, agendas, packets, minutes, local news and committee vacancies. It stores the text, never the video.
2. **Summarizes** it with AI into structured JSON: weekly digests, running topic histories, and civics explainers.
3. **Delivers** it as:
   - a short weekly push notification (ntfy)
   - a shared folder that Claude Desktop can read, summarize and answer questions from
   - eventually, a **branded website per town** with history, topic timelines, a deadline calendar and built-in AI Q&A

The first town is **Southborough, MA**. Design everything so a new town is **one config file + any missing source adapters**.

### Guiding principles
- **Text only.** Captions and documents, never downloaded video.
- **Raw is immutable.** Collectors write raw text. Summaries are a separate layer and can be regenerated.
- **Idempotent and resumable.** Every run can be repeated; state records what's already collected.
- **Plain English output.** Readers are residents, not policy experts.
- **Neutral.** Report what each side said. No voting advice.
- **Cite everything.** Every summary item links to its source; video links carry a timestamp.

---

## 2. Architecture

```
            ┌──────────── towns/<town>.yaml  (sources, branding, boards, priorities)
            ▼
  scheduler (n8n or cron)  ──▶  ingest service (Docker)
                                  adapters: youtube_captions, civicplus_agendacenter,
                                            civicplus_documentcenter, rss, static_pdf_watch …
                                  ▼
  shared storage  data/<town>/raw/…  manifest/…  state.json
                                  ▼
  summarizer  (phase 1: Claude Desktop scheduled task reading the share;
               phase 2: API-based worker in the stack)
                                  ▼
  data/<town>/digest/weekly/YYYY-Www.json|md
  data/<town>/topics/<topic_id>.json|md
  data/<town>/explainers/<slug>.md
                                  ▼
  outputs: ntfy push · Obsidian vault sync · per-town static site (+ AI Q&A later)
```

### Decisions already made
- **n8n only schedules and alerts.** Dan's self-hosted n8n runs in queue mode with Redis + Postgres at n8n.walshma.us. It calls the ingest service over HTTP and posts run summaries to ntfy. It does **not** summarize.
- **Summarizing is done by Claude** (Claude Desktop reading the shared folder at first). An in-stack AI worker can come later.
- **Runs on Dan's homelab**:
  - Docker host `docker2` at 192.168.90.130 (Ubuntu)
  - compose stacks kept in `/mnt/server/docker/stacks`
  - NAS share at `/mnt/server/...`
  - Nginx Proxy Manager and a Cloudflare Tunnel handle external access
- **Output folder** sits on the NAS. Dan syncs it into his Obsidian vault at `Second Brain/raw/southborough/`.
- **Notifications** go to ntfy at `notify.walshma.us`, which requires a token for every publish (deny-all by default). Topic names use underscores:
  - `lab_logs` — collector run summaries
  - `lab_alerts` — collector errors
  - `town_digest` — the weekly digest

---

## 3. Key findings from the investigation (read this before coding)

### Network and access
- **Claude's cloud sandbox and the Claude Cowork VM on Dan's Mac cannot reach YouTube or southboroughma.gov.** Both are blocked by an outbound allowlist (HTTP 403 at the proxy).
- **The Claude app's built-in browser** (running on Dan's Mac) could reach both.
- **Ingestion must run from the homelab**, on a residential IP, not from a cloud AI sandbox.
- **The YouTube channel RSS feed** (`/feeds/videos.xml?channel_id=…`) was refused by a web-fetch tool (robots). A direct HTTP client from the homelab should be fine. RSS only returns the latest ~15 uploads, though, so use yt-dlp's playlist listing instead.

### YouTube captions
- Most town videos **have English auto-captions**. Some don't: Planning Board 11/16/26 showed "captions unavailable". Captions can also appear hours to days after a livestream ends, so retry for up to ~10 days before giving up.
- **The direct `timedtext` caption URL now returns an empty body.** YouTube requires a proof-of-origin (PO) token. Don't build on raw `timedtext` fetches.
- **What worked by hand:** opening the watch page and clicking **"Show transcript"**, then reading `ytd-transcript-segment-renderer` / `transcript-segment-view-model` elements. That proves the captions exist, but it's a browser scrape and too fragile for production.
- **Production approach:** `yt-dlp --skip-download --write-subs --write-auto-subs --sub-langs "en.*,en" --sub-format json3`.
  - Keep yt-dlp current; upgrade it on container start.
  - If you hit bot or PO-token errors, add the **bgutil PO-token provider** plugin.
- **Fallback options**, in order: the `youtube-transcript-api` Python library, then a headless-browser transcript-panel scrape (Playwright), then audio-only Whisper transcription. Whisper would mean downloading audio; Dan said no video, so ask before using it.
- **Size:** a 2.5-hour meeting is ~140K characters of transcript once filler words are stripped. That's fine for one long-context model call per meeting.

### Southborough YouTube specifics
- **Channel:** "Southborough Remote Meetings", @southboroughremotemeetings5825, channel ID `UCs0DhUSnY9VXN3gfsNEhvuw`, ~2.2K videos.
- **Select Board meetings, the Governance Study sessions and Town Meeting are on the Live tab (`/streams`), not Videos.** Scan both `/videos` and `/streams`.
- **Titles carry the board and date**, e.g. `Select Board Meeting 12/2/26`, `Capital Improvement & Planning Committee 11/16/26`. Parse the date from `M/D/YY`. Some titles have no date (`Governance Study`, `Affordable Housing Trust (AHT)`); fall back to the upload or release date from metadata.
- **Noise to skip:** short livestream tests titled `Test`.
- **Duplicates:** the same meeting can be uploaded twice (two `CIPC 11/16/26` videos, 1:23 and 1:29). De-duplicate by board + date and keep the longer one, or keep both and flag it.
- **Video descriptions are empty.** All the content is in the captions.
- **Not on this channel:** school committee meetings (the Dec 2 joint Southborough / Northborough-Southborough Regional meeting is missing). The schools probably have their own channel; still to be found.

### CivicPlus Agenda Center (southboroughma.gov is a CivicPlus site)
- **Index page:** `https://www.southboroughma.gov/AgendaCenter` lists every board, grouped by category, with rows of date + agenda link + minutes link + media link. Parse the `<tr>` rows.
- **Agenda link pattern:** `/AgendaCenter/ViewFile/Agenda/_MMDDYYYY-<id>`
  - With `?html=true` you get an HTML wrapper. In Southborough that wrapper is usually just links to the real documents (`/DocumentCenter/View/<docId>`) labeled **"Agenda", "Packet", "Revised Agenda", "Revised Packet"**. Prefer the Revised versions.
  - Without `?html=true` it returns the PDF directly (`content-type: application/pdf`, `content-disposition: inline;filename=12022026.pdf`).
- **Minutes link pattern:** `/AgendaCenter/ViewFile/Minutes/_MMDDYYYY-<id>`. Minutes usually appear weeks later, so re-check older rows.
- **Media column:** sometimes links straight to a `youtu.be/<id>`. That's useful for tying an agenda to its video.
- **Title prefixes and suffixes carry status:** "- CANCELED", "- REVISED", "Joint Meeting w/ …". Skip canceled meetings.
- **Feeds:** the Agenda Center has an RSS link (`/rss.aspx#agendaCenter`) and **Notify Me** email alerts by board. Scraping the index page is simpler and more complete.
- **Agendas are PDFs.** `pdftotext -layout` handles them. Packets can be large (tens of MB), so cap the size.
- **Upcoming meetings with Zoom links:** `https://www.southboroughma.gov/674/Virtual-Meetings`. That page is tentative until the Town Clerk posts the official agenda, but it's useful for a "coming up" calendar.

### Other Southborough sources

| Source | URL | Use |
|---|---|---|
| Town Meeting info | `https://www.southboroughma.gov/884/Town-Meeting-Information` | Warrants, budget docs, article presentations (DocumentCenter links). Changes rarely; watch for new links. |
| Advisory (finance committee) budgets | `https://southboroughma.gov/822/Budgets` | Yearly Report to Town Meeting: the best single budget summary, including the projected tax bill change |
| Capital Planning Policy | `https://southboroughma.gov/434/Capital-Planning-Policy-PDF` | Explainer source |
| CIPC page | `https://southboroughma.gov/421/Capital-Improvement-Planning-Committee` | Explainer source |
| Committee vacancies (PDF) | `https://southboroughma.gov/DocumentCenter/View/2303/Board-and-Commission-Vacancy-` | Hash it and save only on change. Last updated Aug 6, 2026 at the time of writing: 48 listed seats, ~30 real. Emergency Planning (11 seats) and PILOT appear inactive. |
| MySouthborough (local blog) | `https://www.mysouthborough.com/` · WordPress feed `/feed/` | Best plain-English coverage, letters, vacancy roundups. **Copyrighted:** store for summarizing, but a public site must link to it, not republish it. |
| MA DLS Prop 2½ resources | `https://www.mass.gov/info-details/proposition-2-12-overrides-exclusions` | Explainer source (statewide, reusable for every MA town) |
| Town historical minutes | external archive linked from the Town Meeting page (01772history.org) | Low priority |

### Content found in week one (validates the format)
Southborough, Nov 29–Dec 5, 2026, from the Select Board 12/2 transcript and the Governance Study 11/30 listening session:
- **FY28 budget:**
  - Every department is preparing a Budget A (FY26 actual spending, frozen) and a Budget B (level with FY27).
  - A likely Prop 2½ override is ahead. Advisory projects a **$2.61M FY28 levy shortfall**; the last override was in 2006.
  - Key dates: Select Board capital vote Dec 15, budget vote Jan 5, Annual Town Meeting Mar 20, 2027, override vote at the May election.
- **Governance study:** a consultant is recommending fewer committees (about 25% of seats are vacant) and a stronger Town Administrator. The report is due Dec 15.
- **Atwood water tank lead cleanup:** $823K estimate (never bid); interim cover approved in Oct 2025 but never installed. EPA brownfields grant due about Jan 21. Neighbors oppose housing on the site.
- **120 Turnpike conservation land donation** tied to a 40B project: Conservation Commission votes Dec 10, Select Board Dec 15.

This content already lives in Dan's vault (section 7) and works as seed data and test fixtures.

---

## 4. Multi-town design

### Town config (`towns/<slug>.yaml`)
```yaml
slug: southborough-ma
name: Southborough
state: MA
timezone: America/New_York
branding:
  site_title: "Southborough Weekly"
  primary_color: "#1f3a5f"
  logo: assets/southborough/seal.png   # use only with permission; default to a generic mark
  disclaimer: "Unofficial, AI-assisted summaries of public meetings. Not affiliated with the Town."
schedule:
  ingest_cron: "17 5 * * *"
  digest_day: SAT
sources:
  - type: youtube_channel
    id: southborough-remote-meetings
    channel_url: https://www.youtube.com/channel/UCs0DhUSnY9VXN3gfsNEhvuw
    tabs: [streams, videos]
    title_date_regex: '(\d{1,2})/(\d{1,2})/(\d{2,4})'
    skip_title_regex: '^test$'
  - type: civicplus_agendacenter
    base_url: https://www.southboroughma.gov
    lookback_days: 10
    lookahead_days: 14
    prefer_revised: true
    max_pdf_mb: 60
  - type: pdf_watch
    id: vacancies
    url: https://southboroughma.gov/DocumentCenter/View/2303
  - type: page_watch
    id: town-meeting
    url: https://www.southboroughma.gov/884/Town-Meeting-Information
  - type: rss
    id: mysouthborough
    url: https://www.mysouthborough.com/feed/
    republish: false            # summarize + link only
boards:
  # aliases unify YouTube titles and Agenda Center names
  select-board: {name: "Select Board", aliases: ["Select Board Meeting"], priority: 1}
  cipc: {name: "Capital Improvement & Planning Committee", aliases: ["Capital Improvement and Planning Committee", "CIPC"], priority: 1}
  advisory: {name: "Advisory Committee", priority: 1}
  planning-board: {name: "Planning Board", priority: 2}
  school-committee: {name: "Southborough School Committee", priority: 2}
  regional-school-committee: {name: "N/S Regional School Committee", priority: 2}
  conservation: {name: "Conservation Commission", priority: 2}
  zba: {name: "Zoning Board of Appeals", priority: 2}
  esbc: {name: "Elementary School Building Committee", priority: 2}
  # unlisted boards default to priority 3
explainer_pack: massachusetts   # shared explainers: Prop 2½, Town Meeting, 40B, Article 97, 21E …
```

### Source adapters (plugin interface)
Each adapter implements `discover(since, until) -> [SourceItem]` and `fetch(item) -> RawDoc`, and records state keys such as `yt:<videoId>`, `doc:<url>`, `minutes:<agendaId>`.

| Adapter | Status | Notes |
|---|---|---|
| `youtube_channel` | Prototype written | yt-dlp flat playlist for `/streams` + `/videos`; json3 captions → `[h:mm:ss]` lines every ~30s; caption retry window |
| `civicplus_agendacenter` | Prototype written | Very common for MA municipal sites, so high reuse value |
| `pdf_watch` / `page_watch` | Prototype (pdf) | Hash and save on change |
| `rss` | Prototype written | WordPress / news feeds |
| `granicus` / `legistar` | Future | Common in larger towns and cities |
| `boarddocs` | Future | Common for school committees |
| `civicclerk` / `municode_meetings` / `laserfiche` | Future | Check per town |
| `zoom_recording` / local cable access (e.g. Vimeo, Cablecast) | Future | Some towns publish only via local access TV |

**Town onboarding helper (nice to have):** given a town website URL, detect the platform (CivicPlus `/AgendaCenter`, Granicus, BoardDocs, etc.), find YouTube or Vimeo links in the footer, and draft a `towns/<slug>.yaml` for a human to review.

### Storage layout (per town)
```
data/<town>/
  raw/youtube/<date>_<board>_<videoId>.md      # frontmatter + transcript
  raw/agendas/<date>_<board>_<agendaId>_{agenda|packet|revised-packet|minutes}.txt
  raw/news/<date>_<slug>.md
  raw/watch/<id>/<date>.txt                    # vacancies, town meeting page
  manifest/<YYYY-MM-DD_HHMM>.json              # per run: items, counts, errors, pending_captions
  state.json
  meetings/<date>_<board>.json                 # per-meeting AI extraction (phase 2)
  digest/weekly/YYYY-Www.json|md
  topics/<topic_id>.json|md
  explainers/<slug>.md
  digest/_processed.json                       # manifests already summarized
```

---

## 5. Data schemas

### Manifest (written by ingest)
```json
{
  "run_at": "2026-12-05T05:17:00",
  "window": {"since": "2026-11-25", "until": "2026-12-19"},
  "counts": {"transcript": 2, "revised-packet": 1, "minutes": 3, "news": 9},
  "pending_captions": ["yt:abc123"],
  "items": [{"type": "transcript", "status": "new", "board": "Select Board", "meeting_date": "2026-12-02",
             "title": "Select Board Meeting 12/2/26", "url": "https://www.youtube.com/watch?v=RGynYhVqyEE",
             "path": "raw/youtube/2026-12-02_select-board_RGynYhVqyEE.md", "chars": 137729}],
  "errors": [{"source": "youtube:streams", "error": "..."}]
}
```

### Weekly digest
```json
{
  "town": "southborough-ma",
  "week": "2026-W49",
  "range": {"start": "2026-11-29", "end": "2026-12-05"},
  "headlines": ["...", "...", "..."],
  "items": [{
    "id": "2026-12-02-select-board-atwood",
    "section": "must_know | money | attention | nice",
    "topic_id": "atwood-lead-cleanup",
    "title": "...", "summary": "1-2 plain sentences",
    "board": "Select Board", "meeting_date": "2026-12-02",
    "tax_impact": {"level": "none|low|medium|high", "amount_usd": 823000, "note": "estimate, never bid"},
    "decision": {"needed": "...", "by": "2027-03-20", "body": "Town Meeting", "status": "discussed|scheduled|voted|deferred"},
    "attention": {"meetings_4wk": 2, "public_comments": 3},
    "sources": [{"label": "Select Board 12/2 video", "url": "https://www.youtube.com/watch?v=RGynYhVqyEE&t=1h57m"}]
  }],
  "coming_up": [{"date": "2026-12-15", "body": "Select Board", "what": "Capital vote; governance report", "topic_ids": ["fy28-budget-override"]}],
  "topic_updates": [{"topic_id": "atwood-lead-cleanup", "change": "..."}],
  "vacancies": {"changed": false, "open_seats": []},
  "coverage": {"read": [], "not_read": [], "no_captions": []}
}
```

### Topic (running history)
```json
{
  "topic_id": "atwood-lead-cleanup",
  "title": "Atwood Lead Cleanup",
  "status": "open",
  "what_it_is": "...",
  "key_numbers": [{"label": "Full removal estimate", "value": 823000, "unit": "USD", "as_of": "2026-02", "source": "..."}],
  "who_decides": "...",
  "next_deadline": {"date": "2027-01-21", "what": "EPA brownfields application"},
  "timeline": [{"date": "2026-12-02", "body": "Select Board", "entry": "...", "sources": ["..."]}],
  "open_questions": ["..."],
  "explainers": ["capital-plan", "land-and-housing-rules"]
}
```
"Getting attention" should be **measured**: meetings mentioning the topic over 4 weeks, public comment counts. Don't guess it.

---

## 6. Summarization (Claude)

**Phase 1 (now):** a Claude Desktop scheduled task, weekly on Saturday, reads the shared folder and follows `DIGEST_WORKFLOW.md`:
1. New manifests
2. Read the material in board priority order (full transcripts; packets for exact numbers; minutes to confirm votes)
3. Extract items
4. Link each item to a topic, creating topics for recurring or $100K+ issues
5. Update topic pages (newest-first timeline, never delete history)
6. Write the weekly JSON and Markdown
7. Push to ntfy `town_digest`: 3 headlines + next deadline, about 300 characters
8. Mark the manifests processed

**Phase 2:** an in-stack worker calls the model API:
- one call per meeting → `meetings/<date>_<board>.json` (cacheable, can be re-run)
- one weekly roll-up call → digest + topic updates

Same schemas as phase 1. Use prompt caching for explainers and topic context.

**Quality rules:**
- plain English
- explain or link every term
- cite with timestamps
- mark estimates as estimates
- neutral
- note in Coverage which sources weren't read and which videos had no captions
- **flag that auto-captions misspell names**, and correct names against agendas and packets where possible

---

## 7. Assets that already exist (Dan's Obsidian vault)
`Second Brain/areas/Southborough/`:
- `README.md` — index
- `DIGEST_WORKFLOW.md` — Claude's weekly playbook, including the JSON schema
- `Explainers/`, 8 files:
  - How Southborough Government Works
  - Budget Cycle and Calendar
  - Capital Plan
  - Prop 2.5 - Overrides and Exclusions
  - Town Meeting and the Warrant
  - Town Money Terms
  - Land and Housing Rules
  - How to Follow and Get Involved
- `Topics/`, 5 files: FY28 Budget and Override, Atwood Lead Cleanup, Governance Study, 120 Turnpike Land Donation, Elementary School Building Project (stub)
- `Pipeline/` — the prototype collector (port it into the new repo):
  - `fetcher/app.py` — FastAPI with `POST /run?since_days&ahead_days&yt_limit&sources` and `GET /health`, behind an `x-api-token` header; a run lock; state checkpointing after each source
  - `fetcher/Dockerfile` — python:3.12-slim + poppler-utils; upgrades yt-dlp on start
  - `docker-compose.yml` — port bound to `192.168.90.130:8077`; volume `/mnt/server/town-digest:/data`
  - `n8n/town-digest-collect.json` — daily schedule, a manual 180-day backfill button, ntfy summary/error routing
  - `README.md` — install and test steps

A one-off prototype digest for Nov 29–Dec 5 also exists as a Claude Doc. Use it as the reference for output quality and layout.

The explainers are mostly Massachusetts-generic. Split them into a **state pack** (Prop 2½, Town Meeting, 40B, Article 97, Chapter 21E, MBTA Communities, free cash and the other money terms) and **town-specific** pages (who's who, local committees, local calendar).

---

## 8. Website (later phase)
- **Per-town branded site** built from the JSON: static site generation (Astro or Next.js static export), one deploy per town or one multi-tenant build with `towns/<slug>.yaml` branding.
- **Pages:**
  - This Week
  - Archive by week
  - Topics, each with a timeline and key numbers
  - Calendar of upcoming meetings and deadlines
  - Money tracker (proposed vs. voted)
  - Explainers ("Learn")
  - Get Involved (vacancies, how to speak at public comment, Town Meeting guide)
- **AI Q&A later:** retrieval over raw text + topics + explainers, with answers citing source links and timestamps, and an "unofficial" disclaimer.
- **Hosting:** Dan's homelab behind NPM / Cloudflare Tunnel to start.

### Public-site cautions
- MySouthborough and other news sources are copyrighted. **Summarize and link; don't republish full text.**
- Town seals and logos: ask before using them.
- yt-dlp use is fine for personal ingestion. For a public product, review YouTube's terms and prefer official caption sources where possible.
- Show the disclaimer on every page: unofficial, AI-assisted, may contain errors, links to the official record.

---

## 9. Suggested build order for Claude Code
1. **Repo skeleton:**
   - `towns/` config + JSON-schema validation
   - `ingest/` package with an adapter interface
   - Docker + compose
   - `.env` for tokens
2. **Port the prototype** adapters (youtube_channel, civicplus_agendacenter, pdf_watch, rss) behind the interface. Add `page_watch`. Keep `POST /run` (+ `?town=`) and `GET /health`.
3. **Tests** with recorded fixtures:
   - an Agenda Center HTML snippet and an agenda `?html=true` wrapper (see section 3 for patterns)
   - a json3 caption sample
   - a WordPress feed sample

   No live calls in tests.
4. **Live smoke test on docker2:** agendas+news first, then YouTube with `yt_limit=10`, then the 180-day backfill.
5. **De-duplication and board-name normalization** (aliases), linking agenda ↔ video by board + date (the Agenda Center media column has some direct links).
6. **Find the schools' YouTube channel** (or BoardDocs) for the Southborough and Northborough-Southborough Regional school committees; add as sources.
7. **Phase 2 summarizer worker** (optional): per-meeting extraction → weekly roll-up → topics.
8. **Static site** from the JSON, with per-town branding.
9. **Onboarding helper** that drafts a config for a second town to prove reuse.

## 10. Open questions for Dan
- Include the school committees in the digest? (They're the biggest budget item.)
- Skip low-value boards (Cultural Arts, Trails) unless they touch money or land?
- Is the site private (LAN/VPN) or public?
- Which second town to use as the reuse test?
- Phase 2 model provider and monthly budget for API summarization.
