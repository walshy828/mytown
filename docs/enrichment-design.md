# Keeping the town data enriched: refresh process, topics admin, and MCP server

Status: **Phase 1 built 2026-12-09** (see §6); the rest is design. Built pieces are marked ✅.
Related: [ROADMAP.md](../ROADMAP.md) §2 (knowledge model, passes A–F) and §4 (MCP idea), the writing rules in
[ai-writing-guide.md](ai-writing-guide.md), and the Claude Code skill [town-refresh](../.claude/skills/town-refresh/SKILL.md).

## 1. What's true today

| Piece | Today | Gap |
|---|---|---|
| Meeting summaries (Pass B) | ✅ 80 stored. Cached by input hash, so a changed or new document re-queues its meeting. API path (`summarize`) or Claude Desktop drop folder | No export → Haiku agent → validate → import loop like cards have; Phase 0 used ad-hoc scripts |
| Document cards (Pass A) | ✅ 123 cards for 13 documents, quote-checked, cached by part hash | Only run by hand; 1,257 read catalog documents have no card |
| Topics | ✅ 52, all created by the weekly digest's `topic_updates` from meeting items | Cards name **294 topic ids, 249 of them not in `topics`**. Nothing reconciles them, and cards don't count toward ranking |
| The Southborough Five | ✅ `web/src/lib/priority.ts`, computed per request from meeting-summary items only | No admin input, no documents, no reader interest, no history of rank |
| Topic pages | `topics.data` is rewritten weekly by the digest | Only topics with news that week get updated; no "dossier" from all evidence |
| Custom topics | none | Can't say "follow Costco" and have the system find and keep finding it |

The core problem: **evidence that a topic matters only enters the system through a weekly meeting digest**. Documents,
admin knowledge and new subjects have no way in, and nothing guarantees that a topic added today is recognised in
tomorrow's content.

## 2. The model: topics with evidence

"Issues" becomes **Topics** everywhere (nav, page titles, copy). A topic is the hub; everything that shows a topic
matters is a row of evidence pointing at it.

```
                    ┌────────────── topic_aliases (old/duplicate ids → canonical id)
                    ▼
 meeting item ──┐
 card section ──┼──> topic_mentions ──> topics ──> score ──> The Southborough Five
 sweep match ───┤    (quote, page,      (brief, terms,   ▲
 admin link ────┘     date, weight,      boost, origin)  ├── admin boost / feature
                      status)                            └── reader interest (later)
```

### New and changed tables (one migration, `0014_topics_admin.sql`)

**`topics` gains**

| Column | Meaning |
|---|---|
| `origin` | `discovered` (made by AI from content) or `admin` (you defined it) |
| `brief` | 1–3 sentences saying what the topic covers and what it doesn't. Written by you for admin topics; used in every prompt so the model recognises it |
| `search_terms text[]` | words and phrases that find it: `{"Costco", "wholesale club", "Route 9 retail", "<parcel/address>"}` |
| `exclude_terms text[]` | phrases that look like matches but aren't (cuts false positives) |
| `parent_topic_id` | optional: Costco under a broader "Route 9 commercial development" |
| `boost` / `boost_reason` / `boost_until` | admin weight (see §4); `boost_until` defaults to 30 days so boosts don't linger |
| `featured` | force into the Five (at most 1 at a time); disclosed on the page |
| `hidden` | keep out of the Five and lists (duplicates, noise) without deleting history |
| `swept_at`, `dossier_at` | when the topic last had a sweep and a dossier rewrite; "new evidence since" drives the refresh |

**`topic_aliases`** `(town_slug, alias_id, topic_id, decided_by, decided_at)`: every id a model ever invented
that means an existing topic. Scoring, pages and search resolve aliases first. This is how the 249 card ids get folded in
without editing stored cards.

**`topic_mentions`**: one row per piece of evidence.

| Column | |
|---|---|
| `topic_id` | canonical id |
| `source` | `meeting_item` · `card` · `sweep` · `admin` |
| `meeting_id` / `document_id` / `page` / `item_ref` | where it is |
| `event_date` | meeting date or document date (drives recency) |
| `quote` | short verbatim text (required for `card`, `sweep`) |
| `category`, `tax_level`, `max_usd`, `goal_ids`, `board` | the weight inputs the score already uses |
| `confidence` | `high` / `medium` / `low` from the judge |
| `status` | `accepted` · `proposed` · `rejected` (only accepted counts) |
| `found_by` | `rule`, `model:<name>`, `human` |

Meeting items and card initiatives are copied in on import (a view would be simpler, but sweeps and admin links need
a table anyway, and one table keeps scoring one query). Rows set by `human` are never overwritten, the same rule
`doc_catalog` uses.

**`topic_proposals`**: the review queue. `kind` = `new_topic` · `merge` (alias → topic) · `rename` · `split`,
with the evidence ids, who proposed it, and `status`. You decide in the admin Topics tab or through MCP.

**`topic_score_history`** `(day, topic_id, rank, score, parts jsonb)`: one snapshot per refresh, so the site can say
"new to the Five this week" and you can see why something moved.

**Later: `topic_views_daily`** `(topic_id, day, uniques)` (see §4.3).

## 3. The refresh process

One process, asked for in plain words ("refresh the town data", "process the new content", "reprocess the October
meetings", "add a topic for Costco and find everything on it"). It runs the same steps whether you start it from
Claude Code, Claude Desktop through the MCP server, the admin page, or the nightly schedule.

### Steps

Every step is cached by input hash, so running the whole thing when little has changed costs almost nothing.

| # | Step | What it reads → writes | Who does the AI part | Cost when nothing changed |
|---|---|---|---|---|
| 0 | **Status** | counts of everything below | none | free |
| 1 | **Read** | new PDFs → text (OCR queue already does this) | none (Tesseract); Haiku looks at page images only for low-confidence pages | free |
| 2 | **Summarize meetings** (Pass B) | meetings whose input hash changed → `meeting_summaries` → `topic_mentions` | `town-reader` (Haiku) | free |
| 3 | **Card documents** (Pass A) | catalog docs marked keep, parts whose hash changed → `document_cards` → `topic_mentions` | `town-reader` (Haiku) | free |
| 4 | **Match** | new text × every topic's `search_terms` (Postgres full-text) → candidate passages | none: SQL | free |
| 5 | **Judge** | candidates → "is this passage about topic X?" + quote → `topic_mentions` (`accepted` if high confidence, else `proposed`) | `town-triage` (Haiku) | free |
| 6 | **Reconcile** (Pass C) | new topic ids from steps 2–3 that aren't topics or aliases → `topic_proposals` (merge into X / new topic) | main model, or Sonnet for a big batch | free |
| 7 | **Dossiers** (Pass D) | topics with new accepted mentions since `dossier_at` → rewrite `topics.data` + new `topic_events` | `town-writer` (Sonnet), spot-checked | free |
| 8 | **Rank** | snapshot scores → `topic_score_history`; report movers | none | free |
| 9 | **Report** | what changed: new summaries/cards, new topics proposed, Five before/after, anything needing your decision | orchestrator | — |

Notes:
- **Step 4 is what makes new content keep connecting.** It runs inside the worker after every collection run, with no AI,
  so a new Planning Board agenda that says "Costco" becomes a candidate the same night. Judging (step 5) waits for the
  next refresh.
- **Steps 2–3 also connect forward:** the KNOWN TOPICS list in every prompt is built from `topics` + `brief` + top
  search terms, always including admin topics and the current Five (today it's the 60 most recently updated, titles only).
  A topic you define today is therefore offered to the model on every meeting and document from now on.
- **Discovery** happens in step 6. A new id that shows up in two or more sources within 30 days, or in one source with
  `must_know`, is proposed as a new topic. Meeting-summary topics are still created automatically as `discovered` (as
  the digest does today) so the site isn't blocked on review; card ids always go to the queue because they're noisier.
- **Reprocess** is the same process with a scope: `--meetings 812,815`, `--since 2026-10-01`, `--docs 6039`,
  `--topic costco`, or "everything made with an older prompt" (a `PROMPT_VERSION` bump changes every hash, so steps 2–3
  pick it all up; cap the batch and run it over several days).

### What the catalog keeps

Sorting decides what is downloaded, read by OCR and offered to the AI steps, so a wrong "keep" costs three times. The first
rules kept every policy, decision, contract, letter and set of minutes. In December 2026 Dan went through the read files
that had no card and marked 940 of them (about 36M tokens of text) not useful. The rules and the model's instructions
(`worker/towndigest/catalog.py`) were rewritten from that review on 2026-12-22. On the same files, the ones Dan
dropped that the rules would still keep fell from 777 to 96.

Three levels since 2026-12-22 (`doc_catalog.keep`, `search_only`):

- **AI**: downloaded, read, and offered to the AI steps.
- **Search only**: downloaded, OCR'd, indexed for site and MCP search (`search(doc_type=...)`) and SQL. No card, no topic
  judging. Every other contract and agreement, house-by-house zoning decisions (and a large project's older ones), standing and staff policies, police procedures, traffic regulations, and RECC
  dispatch minutes from before this year. To have AI read one: `towndigest cards --export DIR --doc ID`.
- **Left out**: not downloaded.

| AI | AI while current | Search only or left out |
|---|---|---|
| Plans, budgets, capital plans, audits, annual reports, final warrants, Town Meeting minutes, studies and reports of the last 10 years, agreements between towns (intermunicipal, regional dispatch or school), policies about money or land | Reviews, letters and decisions on a large project (`PROJECT`); zoning and rule changes; CPA applications; Town Meeting article handouts; rate sheets; the salary plan; the Attorney General's by-law answers; draft warrants (their own year); this year's RECC minutes | *Search only:* other contracts; house-by-house zoning decisions; staff, police and health policies; speed regulations; older RECC minutes. *Left out:* RECC agendas; waiver lists, extensions, letters to the ZBA; drainage and wetland reports; water quality, MS4, landfill, vegetation and tree reports; property listings; the standing zoning map; election results |

- "Current" (`Recent(n)`) goes by the year in the title, else in the folder, else the date the file was last changed.
- A News Flash link outranks the routine rules: the town pointing residents to a file is a better sign than its title.
- Known spreadsheets, pictures and email files are not downloaded: the reader can't use them.
- The 2021 Master Plan, the 2023 and 2024 Town Meeting minutes and the 2021 warrant were marked not useful by accident
  and restored the same day.
- Known cost: an older project's papers are left out even where a few had been carded.

### Two ways to run the AI steps

| | **Agent mode** (Claude Code + Haiku subagents) | **Server mode** (worker + API key) |
|---|---|---|
| Started by | you, in Claude Code: "refresh the town data" (skill `town-refresh`) | nightly after collection; admin "Run enrichment" button; MCP `start_enrichment` |
| Who pays | your Claude subscription | the API key in `.env` (`AI_PROVIDER`) |
| Good for | backfills, reprocessing, custom-topic sweeps, anything you want to watch and spot-check | the small nightly trickle: a few meetings, a few documents |
| How | CLI/MCP exports task files → parallel `town-reader` / `town-triage` agents write output files → validator → import | the same prompts sent by `providers.py`; output goes through the same validators and importers |

Both paths share **one exporter, one validator and one importer per step**, so a summary is checked the same way whoever
wrote it. Server mode is a run of kind `enrich` in the existing `runs` table, so it gets live progress, the Stop button
and run history for free.

Recommendation: server mode for steps 2, 4 and 8 nightly (cheap, keeps the site current); agent mode for 3, 5, 6, 7 on
demand, at least until you've seen enough output to trust it unattended.

### Cleaning text for the model (built 2026-12-15)

Every AI input is cleaned in the worker before it is written to a task file or sent to the API
(`worker/towndigest/ai/clean.py`). Stored text, input hashes and import checks keep the raw text; quote checks compare
letters and digits only, and the card import also accepts a quote found in the cleaned text.

- **Pages** (cards, packets, agendas, minutes, judge passages): running headers and footers kept only the first time
  (top/bottom three lines that recur on 40% of pages, never table lines), page-number lines and dot leaders dropped,
  margins and runs of spaces collapsed in ordinary lines; table lines (two or more 4-space gaps) keep their alignment.
  Blank pages read "(blank page)". In a card export, a page whose words already appeared (same document or an earlier
  one in the export) reads "(same text as document X page N; not repeated here)". Measured on 188 card parts: text
  ~21% smaller (characters), plus ~6-7% from repeated pages.
- **Packets** (meeting summaries and previews; `clean.trim_packet` / `trim_pages` / `fit_pages`, built 2026-12-16): the
  summary's packet budget is 160,000 characters, and nothing is dropped from the tail. Runs of an earlier meeting's minutes
  ("Meeting Minutes" + "Meeting Date", later pages start with a line number) and of recorded instruments (3+ legal words:
  deeds, easements) keep their opening (1,200 / 1,500 characters) plus a stub with the page range; gaps of 10+ spaces
  narrow to 4. Only if the packet is still over budget are the longest pages cut first (short pages stay whole). Each
  shortened run adds a caveat to the summary. Dec 15 2026 Select Board packet: 123K cleaned -> 44K. Not done: detecting
  flyer / web-printout pages (whitespace and sentence density can't tell them from capital-plan tables).
  Existing summaries are not redone (the input hash is unchanged); re-run a meeting with `summarize --redo`.
- **Transcripts**: one `[h:mm:ss]` mark about every 45 seconds instead of one per caption line, sound tags dropped.
  `transcript_times` still come from those marks.
- **KNOWN TOPICS** lists the brief and search terms only for topics the text names (title or a search term); the
  others are listed by id and title (`topic_lines(topics, text)`).
- **Shared file per folder**: `cards-shared.md` / `summaries-shared.md` hold the instructions and TOWN GOALS once; each
  task file holds only its own input and points there. The API path still sends goals inline.

Search terms have a small syntax (`topics.parse_term`), used by `topics match`: `"PILOT"` in quotes matches that exact
case; `Encompass + prevention | coalition` matches only in a passage that also has one of the words after `+`.
`topics match` drops pending candidates its current terms no longer match and lists noisy terms;
`topics terms --town X` reports every term judged "not" in at least half of 8+ passages.

### CLI shape

Built (Phase 1): `enrich status`, `summarize --export/--validate/--import`, `topics sync|proposals|create|update|merge|decide`.
The rest is to build:

```
towndigest enrich status   --town X                      # step 0: what's waiting, per step
towndigest summarize       --town X --export DIR [--meeting ID ...] [--since D] [--redo]
towndigest summarize       --validate FILE...
towndigest summarize       --town X --import FILE...
towndigest topics match    --town X [--topic ID] [--since D]          # step 4 → candidates
towndigest topics export   --town X --judge DIR | --reconcile DIR | --dossier DIR [--topic ID]
towndigest topics validate FILE...
towndigest topics import   --town X FILE...
towndigest topics rank     --town X                                    # step 8
towndigest enrich run      --town X [--steps 2,4,8] [--provider api]  # server mode, whole chain
```

`summarize --export/--validate/--import` mirrors `cards` exactly, which is what the Phase 0 scripts did by hand.

## 4. Topics admin

New admin tab **Topics** (beside Overview, Collection, Run history, Document catalog, Budget data).

### 4.1 What you can do

- **See the ranking with its working**: rank, score, each part of the score (activity, goal, money, boost, interest),
  mentions by source, last evidence, trend. Same numbers the Research view shows.
- **Define a topic**: title, id (suggested from the title), brief, search terms, exclude terms, optional parent, status.
  Saving it queues a **sweep** (steps 4–5 for that topic over *all* stored content, then 7). From Claude you can also say
  "add a topic for Costco" and it calls `create_topic` + `sweep_topic` through MCP.
- **Boost or feature** a topic, with a reason and an end date.
- **Review proposals**: new topics, merges, renames, low-confidence sweep matches. Approve / reject / edit, one click each.
- **Merge, rename, hide** topics. Merging writes an alias; nothing is deleted.

### 4.2 How the boost works

Today: `score = 100 × raw / max(raw)` where `raw = activity × (1 + 0.5·goal + 0.5·money)`.

A multiplier boost can't help the case you care about: a brand-new topic with almost no activity (×3 of nearly zero is
still nearly zero). So the boost is **added points on the 0–100 scale**, after normalising:

```
final = score + boost_points + interest_points          (rank by final; display final)

boost levels:   none 0 · nudge +10 · raise +20 · priority +35
featured:       always in the Five, in the last slot unless it ranks higher on its own (max 1)
```

- Boosts expire (`boost_until`, default 30 days). The admin tab lists the ones ending soon.
- **Every boost is disclosed.** The Research view shows "Editor's priority +20: *reason*"; the Simple view shows a small
  "Editor's pick" tag on a featured topic. This keeps the ranking neutral-looking for a reason: it is.
- An admin topic with no evidence yet still appears once boosted, which is what you want for Costco on day one;
  as sweeps find evidence it earns its own score and you can drop the boost.

### 4.3 Reader interest (later)

When the site is public, count **unique daily viewers per topic page**:

- First-party random cookie, hashed with a salt that rotates daily; no IPs, no user ids stored. Raw hashes kept 2 days,
  then only `topic_views_daily(topic_id, day, uniques)` remains.
- Exclude the admin, known bots, and the 30 minutes after a topic was featured on the home page (so the Five doesn't
  feed itself).
- `interest_points = min(10, 10 × log2(1 + uniques_14d / median_uniques_14d) / 3)`, only when the topic has at least
  25 unique viewers in 14 days. Small cap on purpose: interest nudges, evidence decides.
- Shown in the Research view like the boost.

## 5. MCP server

`towndigest mcp`, in the worker package so it reuses `db`, the schemas, validators and importers directly.
Official Python MCP SDK (check the class name at build time: released versions call it `FastMCP`, the main branch `MCPServer`).

### 5.1 Read tools: ask questions and connect things

| Tool | Returns |
|---|---|
| `town_overview()` | the Five with score breakdown, open decisions in the next 30 days, freshness (last run, what's waiting) |
| `list_topics(status?, origin?, sort?)` | topics with score, trend, last evidence |
| `get_topic(id)` | dossier, timeline, key numbers, who decides, next deadline, evidence (with quotes and links), related topics, goals |
| `related(topic_id)` | topics sharing meetings, documents, boards or goals, with the shared evidence |
| `connect(a, b)` | the evidence where two topics, boards or goals appear together, by date |
| `search(query, kinds?, board?, since?, until?, topic?, sort?)` | ranked passages from documents (by page), meeting summaries and cards, with ids and links, plus matching topics; same SQL as the site's /search ([search-design.md](search-design.md)) |
| `get_meeting(id)` | summary, documents, video links |
| `get_document(id, pages?)` | text by page, card, catalog metadata |
| `get_goals()` · `get_decisions(days?)` · `get_money(topic?)` | goals with evidence counts; ranked decisions; money items |
| resource `town://topic/{id}`, prompt `catch_me_up(topic)` | for clients that use resources/prompts |

Answers carry ids and source links, so Claude can cite meeting dates and pages instead of paraphrasing from memory.
`search` starts with Postgres full-text over a new page-level `doc_chunks` table; `pgvector` can be added behind the
same tool later (Pass F).

### 5.2 Admin and enrichment tools (local / admin scope only)

| Tool | Does |
|---|---|
| `enrichment_status()` | step 0 |
| `create_topic(title, brief, search_terms, …)` · `update_topic(id, …)` | define / edit, incl. boost and feature |
| `sweep_topic(id)` | steps 4 → 5 → 7 for one topic: server mode runs it; agent mode gets task files back |
| `list_proposals()` · `decide_proposal(id, approve/reject, edits?)` | the review queue |
| `merge_topics(from, into)` | writes the alias |
| `start_enrichment(steps?, scope?)` · `get_run(id)` · `stop_run(id)` | server mode, as a run in `runs` |
| `export_work(step, scope, n)` · `import_work(files)` | agent mode: write task files for Haiku agents, then validate + import their output |
| `get_meeting_prompt(id)` · `submit_meeting_summary(id, json)` · `submit_card(...)` · `submit_mentions(...)` · `submit_dossier(...)` | do one item inline (Claude Desktop, no subagents) through the same validators |

Why both `export_work` and `submit_*`: Claude Code can fan out to cheap Haiku subagents, which work from files;
Claude Desktop chat can't spawn subagents, so it either starts server mode or does a few items itself (on whatever model
the chat uses, so keep that to single topics).

### 5.3 Transport and access

1. **Local, stdio** (first): `docker compose exec -i worker towndigest mcp`, registered in the project's `.mcp.json` for
   Claude Code and in Claude Desktop's config. All tools. The process boundary is the security boundary.
2. **On your network, streamable HTTP**: `towndigest mcp --http` on the worker, bound to LAN/Tailscale, bearer tokens
   with scopes `town:read` and `town:admin` (the SDK's token verifier). Write tools require `town:admin`.
3. **Public** (if ever, for residents' own Claude): read tools only, HTTPS + OAuth, rate-limited. Not before the site is public.

## 6. Build order

| Phase | Build | You get |
|---|---|---|
| **1. Topics foundation** ✅ 2026-12-09 | migration 0014; backfill `topic_mentions` from summaries + cards; aliases; scoring reads mentions + boost; admin Topics tab (rank with working, create, boost/feature, merge, proposals); KNOWN TOPICS with briefs; Issues → Topics rename; `summarize --export/--validate/--import`; `enrich status` | You can define Costco, boost it, and every new summary/card is offered it. Cards count toward ranking. The 249 stray ids get reviewed |
| **2. Sweeps and dossiers** ✅ 2026-12-09 | `doc_chunks` full-text; `topics match/export/validate/import` for judge, reconcile, dossier; match step in the worker after every collection; `town-writer` agent | "Add Costco and find everything" works end to end; topic pages rebuilt from all evidence |
| **3. MCP over stdio** ✅ 2026-12-09 | read tools + admin/enrichment tools | Ask Claude questions across the data; run the refresh from Claude Desktop |
| **4. Server mode + history** ✅ 2026-12-09 | `runs.kind='enrich'`, nightly chain, admin button; `topic_score_history`; "new to the Five" | Hands-off nightly upkeep |
| **5. Interest + remote** ✅ 2026-12-09 | view counting, interest points; MCP over HTTP with tokens | Reader interest as a factor; Claude on other devices |

## 7. Decisions for you

1. **Boost as added points with expiry, disclosed on the page** (recommended above), or a silent multiplier?
2. **Card-derived topic ids go to review** rather than auto-creating topics. OK, or should high-confidence ones auto-create too?
3. **Dossiers on Sonnet** (new `town-writer` agent): CLAUDE.md today lists only Haiku agents and the main model. Sonnet is the
   middle ground for writing that needs judgement but runs per topic.
4. **Nightly server mode** needs a working API key. `.env` has `AI_PROVIDER=gemini`; is that the provider you want paying
   for the nightly trickle, or Claude Haiku via API?

## 8. Phase 1 as built (2026-12-09)

- `db/migrations/0014_topics_admin.sql`; logic in `worker/towndigest/topics.py` (shared by the CLI, the worker API's
  `POST /topics`, and later MCP); `worker/towndigest/ai/handoff.py` for the summary hand-off.
- Evidence is rebuilt whenever a summary or card is stored. First sync: 320 meeting items, 1,195 card mentions,
  249 card ids in the review queue (no name-based merge suggestion was confident enough to pre-fill).
- Scoring (`web/src/lib/priority.ts`) reads `topic_mentions`: cards count ×0.5. Card dates are mostly 2023–2025
  annual reports, so with the 30-day half-life they barely move today's ranking; they show up as evidence counts.
- Boost levels +10 / +20 / +35, 30 days by default, one featured topic, all labeled on the site ("Editor's pick",
  "Editor's priority"). Admin topics with no summary yet show their brief on the topic page.
- Not done in Phase 1: prompt wording changes (the topic rules in ai-writing-guide.md aren't in `prompts.py` yet;
  changing them means a `PROMPT_VERSION` bump, which re-queues every meeting), and `topic_score_history`.

## 9. Phase 2 as built (2026-12-09)

- `db/migrations/0015_topic_search.sql`: `doc_chunks` (page-sized passages, generated `tsvector` + GIN index),
  `doc_chunk_state` (rebuild only when the text's md5 changes), `topic_candidates`.
- `worker/towndigest/sweep.py`: chunk, match (phrase queries per search term, minus exclude terms; at most 3 passages
  per document per topic; skips meetings and card pages that already count), judge export/validate/import.
  Runs after every collection run (`runner._topic_search`), never failing the run.
- `worker/towndigest/ai/topic_passes.py`: reconcile (recommendations stored on the proposal, a person decides) and
  dossiers (Sonnet `town-writer` agent; key numbers must be printed in the evidence).
- First chunking: 1,677 documents → 59,366 passages in ~22 s. Costco (`costco-dell-site`, terms Costco / Coslin Drive /
  Dell campus): 1,226 raw matches → 134 passages in 83 documents after the per-document cap.
- Topic pages show "In the town's documents" (quote + link to the PDF page); admin rows show passages waiting to be
  judged and a "Search stored documents" button; the review queue shows the AI's recommendation.

## 10. Phase 3 as built (2026-12-09)

- `worker/towndigest/mcp_server.py` on the official MCP Python SDK 2.3 (`MCPServer`, formerly `FastMCP`), stdio.
  `towndigest mcp --town southborough-ma [--read-only]`. Registered for Claude Code in `.mcp.json` (server `mytown`).
- Question tools: `town_overview`, `list_topics`, `get_topic`, `related`, `connect`, `search` (document pages, meeting
  summaries and cards; web-search syntax; board/date/topic filters), `get_meeting`, `get_document` (by page),
  `get_goals`, `get_decisions`, `get_money`; resource `town://topic/{id}`; prompt `catch_me_up`.
- Admin tools: `enrichment_status`, `create_topic`, `update_topic`, `merge_topics`, `list_proposals`, `decide_proposal`,
  `find_topic_content` (chunk + match one topic), and the hand-off: `export_work` (summaries, cards, judge, reconcile,
  dossier) → agents or `read_work_file` + `submit_work` inline → `validate_work` → `import_work`. Work files can only
  be read or written under `data/<town>/work/`.
- `worker/towndigest/rank.py` is the Python copy of the site's priority score (`web/src/lib/priority.ts`); the two
  must change together. It gives the same order as the site.
- `worker/towndigest/work.py` holds export/validate/import for every kind of hand-off file; the CLI uses it too.
- Not in this phase: `start_enrichment` / server mode (Phase 4), HTTP with tokens (Phase 5). The inline
  `submit_work` path replaces the separate `submit_*` tools in §5.2.
- Claude Desktop: add to `claude_desktop_config.json` under `mcpServers`:
  `"mytown": {"command": "<repo>/worker/.venv/bin/towndigest", "args": ["mcp", "--town", "southborough-ma"]}`
  (absolute path; the server reads `.env` from the repo for the database).

## 11. Phase 4 as built (2026-12-09)

- `worker/towndigest/enrich.py`: an enrichment run is a `runs` row with `trigger='enrich'` and its steps in `sources`,
  so it gets live progress, Stop and run history like a collection run (admin kind "Enrichment"). Steps: `summaries`
  (the configured `AI_PROVIDER`, as before), `match` (no AI), `judge` (API, through the same checker and storer as
  agent files, 12 batches of 25 passages per run; opt-in), `rank`. One enrichment run at a time across processes.
- Nightly: after the daily collection the scheduler runs `ENRICH_NIGHTLY_STEPS` (default `summaries,match,rank`)
  instead of calling the summaries step directly. Set it to empty to turn enrichment off.
  Since 2026-12-23 this is only the default: Admin → Schedule holds any number of enrichment schedules, each with its own steps.
- Started by hand: admin Topics tab ("Run enrichment", judge unticked by default), `POST /enrich`,
  `towndigest enrich run --steps ...`, MCP `start_enrichment` (runs in the MCP process: keep the session open) with
  `get_run`, `list_runs`, `stop_run`.
- `db/migrations/0016_topic_score_history.sql`; `towndigest topics rank [--limit DAYS]` snapshots today and can rebuild
  past days from evidence dates (90 days were rebuilt on 2026-12-09; boosts are today's). A ntfy log message goes out
  when the Five changes.
- Site: "New to the Five" on the home page (in the Five now, not a week ago); Research view of a topic shows its rank
  90/60/30/7 days ago. MCP `town_overview` gives each of the Five's rank a week ago.
- Still agent mode only: reconcile and dossiers (§3 recommendation), and cards.

## 12. Phase 5 as built (2026-12-09)

**Reader interest** (§4.3)
- `db/migrations/0017_topic_views.sql`: `view_salts`, `topic_view_hits` (hashes, kept 2 days), `topic_views_daily`.
- Topic pages call `POST /api/view` once per load (`web/src/components/view-beacon.tsx`, `web/src/lib/views.ts`).
  A reader is a random `vid` cookie (httpOnly, first-party), stored only as sha256(day salt, id, topic). Not counted:
  Global Privacy Control or Do Not Track, bots by user agent, browsers that have opened an admin page (`noview`
  cookie), and clicks from the home page. That last one stands in for §4.3's "30 minutes after featuring": the Five's
  own clicks never feed the Five.
- `interest = min(10, round(10 × log2(1 + readers_14d / median) / 3))` with at least 25 readers in 14 days; median over
  topics with any readers. In `priority.ts` and `rank.py`; shown in the Research view's score working, the help text
  and the admin ranking. Merging a topic adds its daily counts to the target.
- It changes nothing until the site has readers: today every topic has 0.

**MCP over HTTP** (§5.3 step 2)
- `towndigest mcp --http [--host --port]`: streamable HTTP at `/mcp`, an OAuth resource server that checks bearer
  tokens from `MCP_TOKENS` (`name=token:read|admin`, compared by SHA-256 in constant time). Every request needs
  `town:read`; admin tools refuse a token without `town:admin` (stdio has no token and keeps every tool).
  DNS-rebinding protection allows only localhost, `MCP_PUBLIC_URL`'s host and `MCP_ALLOWED_HOSTS`.
- Compose service `mcp` (profile `mcp`, so it only starts when asked): `docker compose --profile mcp up -d mcp`,
  listening on `MCP_BIND` (default 127.0.0.1) port 8078. For other devices set `MCP_BIND` to the Tailscale address.
- Client config (Claude Code): `{"type": "http", "url": "<MCP_PUBLIC_URL>/mcp", "headers": {"Authorization": "Bearer <token>"}}`.
- Not built: public access for residents (§5.3 step 3: OAuth, rate limits), which waits for the site to go public.
