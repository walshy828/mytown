# mytown (the site is called "Southborough Explained")

Python worker (`worker/`, package `towndigest`), Postgres 17 in Docker (`127.0.0.1:5433`), Next.js web app (`web/`, :3000).
Plans and ideas live in [ROADMAP.md](ROADMAP.md).
Name, header line and disclaimer: `web/src/lib/site.ts` (and `branding` in the town yaml, for the digest). The site is independent: nothing on it
may look or sound like the town's own (no seal-like emblem). The full disclaimer is on `/how-it-works` and in a box on Home that
a reader can close for 90 days (`components/site-notice.tsx`); update that page when what AI
writes, the sources, the ranking or what is stored about readers changes.

## Delegating to subagents: use the cheapest model that can do the job

When Claude (in Claude Desktop / Claude Code) does content work for this project itself, delegate it to subagents on a smaller model
instead of doing it on the main model or spawning subagents that inherit it:

| Work | Agent | Model |
|---|---|---|
| Summarize meetings or documents, write document cards, read scanned PDFs / page images | `town-reader` | haiku |
| Categorize, sort, triage or tag items (document titles, topics) | `town-triage` | haiku |
| Write topic pages (dossiers) from a topic's evidence | `town-writer` | sonnet |
| Broad read-only code search | `Explore` | haiku or sonnet |
| Reconcile across batches (merge topic ids, resolve entities), design, code changes, final review | main model | — |

- Always pass `model: "haiku"` (or use the agents above) for bulk reading and classifying. Do not use Opus for it.
- Split bulk work into batches of independent items and run several agents in parallel. Give each a self-contained brief
  (input files, output files, schema, validator), since agents start with no context.
- Check what the agents return (validate the files, spot-check content) on the main model before importing anything.
- Run OCR with `towndigest extract` first. Have an agent look at page images only where OCR confidence is low.

## Document catalog triage (Phase 1)

Titles that the rules in `worker/towndigest/catalog.py` can't sort wait in `doc_catalog` with no `doc_type`. Two ways to sort them, with the same instructions:

**By API** (`ai/sort_titles.py`, the lite provider): enrich step `sort-titles`, then `download` (fetches what is kept, up to `fetch_per_run`).
Neither is in the default steps: a schedule runs them (Admin → Schedule, "Sort and download"), or Admin → Document catalog → Sort titles, or
`towndigest catalog --town X --sort`. Titles where a mistake costs something (it wants the AI to read them, a weighty type left out, unsure) get
`sort_review` (migration 0064) and are listed on the catalog page for Right / Read / Search only / Leave out; the answer takes effect either way.
`catalog --sort-test N` compares the API with hand-sorted titles and stores nothing (2026-12-23, Flash Lite: 63% the same as Dan, 86% as Haiku;
where it differs from Dan it mostly keeps too much).

**In Claude Code with Haiku** (better for a big batch):

1. `towndigest catalog --town southborough-ma --export <dir>` writes `triage-in-NNN.json` batches (200 titles each,
   with the instructions and output format inside).
2. Run one `town-triage` (Haiku) agent per few batches, in parallel. Each writes `triage-out-NNN.json` next to its input.
3. Spot-check a sample on the main model, then `towndigest catalog --town southborough-ma --import <dir>/triage-out-*.json`.

Rows set by hand (`triage_by = 'human'`) are never overwritten.

Three reading levels: AI (`keep`), **search only** (`keep` + `search_only`, migration 0058: downloaded, OCR'd, searchable
by site and MCP, no AI pass reads it unless named with `--doc`), and left out. Search only: contracts (AI reads only agreements
between towns, `TOWN_AGREEMENT`), filled-in funding applications (CPA / CPC, this or last year; a large project's are read), house-by-house zoning decisions, standing and staff policies, police procedures, traffic regulations, and dispatch (RECC) minutes from before this year.

What is worth downloading (rules in `catalog.py`, the same policy in `TRIAGE_INSTRUCTIONS` for the model; keep the two in
step) follows Dan's December 2026 review, which marked 940 read files not useful: docs/enrichment-design.md, "What the
catalog keeps". Routine kinds are left out by title or folder; `Recent(n)` rules keep a file only while it is current (year in
the title, else the folder, else `modified_on`; too old = `rule:<name>-old`); `PROJECT` names the large projects whose reviews
and decisions are read (add the next one there); a News Flash link brings back a policy, decision, contract or letter the
rules left out (`LINKED_TYPES`). After changing rules: `towndigest catalog --town X --retriage --dry-run`, then without
`--dry-run`. It never drops a file already read or queued.

## Stored text and search text

`documents.body` keeps the raw layout text: the budget, tax and Town Meeting parsers find columns by its gaps. Search passages
(`doc_chunks`) and the MCP server's `get_document` use `clean.compact_text`: padding dropped, table columns split by " | " (an
empty cell leaves no mark). When `sweep.chunks_of` cuts differently, raise `CHUNK_VERSION` (and the number in
`web/src/lib/pipeline.ts`): documents are indexed again and topic verdicts move to the new passages, so nothing is judged twice.
`doc_chunks` is the only document index (`documents.search` was dropped in 0063). The same text is indexed once (`sweep.mark_copies`, `meta.copy_of`), within one meeting or among files
of no meeting. Files the catalog leaves out but that were read stay searchable at 0.3 of their score (`doc_catalog_main.kept`, 0062).
A migration file in `db/migrations/` is applied to the live database by the next `towndigest` command or MCP server start on this
Mac: write one that removes or renames something only when the code that no longer needs it is ready to deploy.

## Document cards (Pass A)

1. `towndigest cards --town southborough-ma --export <dir> --doc ID ...` (or `--doc-type report --high-value`) writes one
   `card-in-<doc>-<part>.md` per part (instructions + text), `document_card.schema.json` and `cards-manifest.json`.
   Parts that already have a current card are skipped. It also writes `cards-shared.md` (instructions, read
   once per agent). Text is cleaned for the model first (`worker/towndigest/ai/clean.py`: running headers, page numbers,
   spacing, repeated pages); stored text and hashes stay raw. See docs/enrichment-design.md, "Cleaning text for the model".
2. One `town-reader` (Haiku) agent per few parts. Each writes `card-out-<doc>-<part>.json` and runs
   `towndigest cards --validate <file>` until OK (the validator checks each quote is on the page it cites).
3. Spot-check, then `towndigest cards --town southborough-ma --import <dir>/card-out-*.json`.

## AI work budget (tokens and impact)

`worker/towndigest/ai/budget.py` (no AI) gives every waiting AI item an impact tier (high / medium / low / skip) and a
token estimate from the cleaned text; snapshot in `app_settings.ai_budget` (enrich step `budget`, nightly; CLI
`towndigest budget --town X`), shown on Admin → AI work and tokens with tokens spent (table `ai_usage`, migration 0043: API
counts, agent hand-offs estimated at import). `cards --export` runs highest impact first and leaves out skip
(property/assessment listings, no readable text, `keep=false`); `--tier high` for the top tier only. `topics export
--dossier` exports only pages whose rewrite is due (`dossier_gate`: Five topics, a new meeting item, 3+ new passages,
editor additions, no page yet). Quote the high-tier estimate before a refresh; ask before medium/low catch-up.

## Refreshing summaries, cards and topics

Ask for it in plain words ("refresh the town data", "reprocess the October meetings", "add a topic for X"): the
`town-refresh` skill runs it. Design: [docs/enrichment-design.md](docs/enrichment-design.md). Every agent that writes
content follows [docs/ai-writing-guide.md](docs/ai-writing-guide.md).

## Where key numbers come from (source links)

Each key number on a topic page carries `source` in `topics.data.key_numbers[]`: the meeting-summary item (and the packet
page, when one prints the same figure) or the document page where the topic's evidence prints it. `ai/number_sources.py`
finds it deterministically (whole-figure match, `as_of` date first) and sets it on every dossier import. A plain
count under 1,000 also needs a word of its label beside it on a document page, and never matches a percent, a date or a
vote (`_on_page`, `_in_item`); single digits can still match the wrong line, so check those. The topic page
links to `/meetings/<id>?item=N&n=<value>` or `/documents/<id>?page=P&n=<value>` (the in-site reader), which scroll to
and mark the figure (`web/src/lib/highlight.tsx`; its matcher must stay in step with `_token_is`). Fill in or redo
existing pages: `towndigest topics sources --town X [--topic ID] [--force]`.

Sentences carry sources too: the dossier writer lists the evidence ids behind each sentence (`sources`) and a `role` per
key number; import stores `data.sources` (meeting item / document page links), shown as numbered marks on the topic page
(`web/src/lib/sentence-cites.ts`). The validator rejects a sentence with a dollar figure or percent its cited evidence
doesn't print.

## Meeting pages by stage (prep before, summary after)

- `/meetings/<id>` works out the meeting's stage when the page renders (`meetingStage` in `web/src/lib/meeting-page.ts`):
  Scheduled (no agenda) → Agenda posted → Packet posted → Today → Summary coming → Summarized (→ Minutes), or Canceled.
  It shows a rail of those steps and a sticky section nav. Before the meeting: Before you go, Agenda, Background, Still open.
  After it: Summary, What happened, Dates and people, On the agenda, Background, Transcript.
- The agenda guide comes from meeting previews (Pass P, `worker/towndigest/ai/preview.py`, table `meeting_previews`,
  migration 0035): one entry per agenda item with its plain meaning, what's asked, public input, decision due date, topic and
  packet pages (verbatim quotes, checked). Written by the nightly `previews` enrichment step (API) or the agent hand-off
  (`towndigest previews --export/--validate/--import`, town-refresh step 2b). Stale when the agenda or packet changes.
  Without one the page shows the agenda as posted.
- "Last time" on an item or topic is the latest meeting-summary item on that topic, this board's own session first.
- Connections (`web/src/lib/activity.ts`): every board's activity on a topic, as discussed / on the agenda / mentioned. Drawn as
  the Elsewhere line under agenda and summary items, the meeting page's Connections grid, and the topic page's "Coming up on
  agendas". Mention board names go through `boards.board_name` (worker) / `boardLabelSql` (web); keep the two in step.
  Design: [docs/meeting-page-design.md](docs/meeting-page-design.md).
- Video in the page (`components/meeting-video.tsx`): "Watch the meeting" between the summary and the outcomes, chapters from the
  summary items, and every time link built with `seekLink` (`web/src/lib/video.ts`) plays there instead of opening
  YouTube; on desktop it floats as a mini player while you scroll. New time links must use `seekLink`.
  A video YouTube won't play on other sites (`documents.meta.embeddable = false`, else the player's own error) shows a
  "Watch on YouTube" box and its time links open there; clips under 60 s beside a longer video are left out
  (`meetingVideos`, `web/src/lib/video.ts`).

## Discussion notes (Pass N): who argued what, and why

`worker/towndigest/ai/discussion.py`, table `item_notes` (migration 0047). For each meeting-summary item, from that item's
slice of the transcript only (`item_segments`: runs of the item's `transcript_times`, 30 s before, up to 4 min after):
positions (who, for / against / concern / question, the point, a verbatim quote and time), the reasons given for the
outcome, consensus (unanimous / broad / split / unclear / none), changes said out loud, public comment as a count and
themes, and what was left open. Slices are about 18% of the full transcripts. A meeting recorded in two videos has two transcripts whose clocks both start at zero: each item takes the slice
that shares the most words with it (`best_part`), and its time links follow that video. Privacy: only speakers with an official
role at that meeting (`speaker_roles` kinds chair, member, liaison, staff, official_guest, applicant) keep a name in the
slice; everyone else is "Other speaker" and their names are masked in the text; residents are always "Resident" and the
check rejects a masked name. `towndigest discussion --town X --export DIR (--meeting ID | --topic ID | --since DATE)` →
`town-reader` (Haiku) writes `discussion-out-<meeting>.json`, `discussion --validate` (quotes in the slice, times inside
it, no masked names) → `--import` (skips an item whose title or slice changed since export). Keyed by item index with
`item_title`; the web uses a row only while the title still matches. `input_hash` covers the slice, so a new enhanced
transcript or a speaker fix makes notes due again. Shown as "The discussion" under each item on the meeting page
(`components/item-discussion.tsx`, `lib/discussion.ts`). Not yet: a nightly/API step, and the topic story pass that
reads them across meetings (docs/topic-story-design.md §3.3).

Transcript text for the model (`clean.clean_transcript`) also drops speech noise (`tidy_speech`: fillers, stutters,
"you know," / "I mean," as fillers) and writes a speaker's name only when the speaker changes; "Okay." / "Correct." /
"uh-huh" stay (they can be agreement). Stored text and hashes stay raw.

## Topic story (Pass S): the story told forwards

`worker/towndigest/ai/story.py` → `topics.data.story` (no migration): `latest` (2-4, newest first), `drivers`, `issues`
(choices on the table: options, points for / against with who said them, agreement, consensus, still open), `stances`
(body × proposal, with the vote when there was one), `shifts` (a position that moved, cites the before and after item)
and `chapters` (2-6, the past). Input: the topic's meeting items oldest first with their discussion notes (Pass N),
the roadmap, key numbers and document pages. `towndigest topics export --town X --story DIR [--topic ID] [--redo]` →
`town-writer` (Sonnet) writes `story-out-<topic>.json`, `topics validate` (refs `mi:` / `doc:` exist, figures printed in
what's cited, a stance's vote matches the record, points cite an item with notes or a document page, chapters run
forwards) → `topics import`. Dossier imports keep it; `by = 'human'` is never overwritten. Without `--topic`, export
picks topics with no story or new evidence since it was written. The topic page (`components/topic-story.tsx`,
`lib/story.ts`) uses it for The latest (+ items newer than it, marked New), What's driving it, What's being decided,
Where everyone stands and the chapters atop How we got here; without one it falls back to the rule-picked latest.
Not yet: a nightly step, and a cheaper refresh of `latest` alone.

## Headlines, the Calendar and meeting headlines (Pass H)

- Every meeting summary carries `news_headline`: a 6-14 word newspaper headline for the Headlines page and the meeting
  page (`worker/towndigest/ai/headlines.py`; style in docs/ai-writing-guide.md, "Meeting headline"). New summaries write it
  in the same call (added without bumping `PROMPT_VERSION`, which would re-summarize everything); the nightly enrich step
  `headlines` fills any still missing from the stored summary via the API. Hand-off: `towndigest headlines --town X
  --export DIR` → `town-reader` (Haiku) writes `headlines-out-NNN.json`, `headlines --validate` (length, no hype, every
  number printed in the summary) → `--import` (keeps existing ones unless `--force`). Editors correct it like any summary text.
- Top bar: Topics · Headlines · Calendar · Boards ▾ · Departments ▾ · Schools ▾ · More ▾ ("Menus and page families" below). `/headlines` (`web/src/lib/headlines.ts`): summarized
  meetings as stories by day (news headline, start of the summary, a fact strip read off the summary: main vote, money,
  next decision date, residents who spoke), board / time / Votes-only filters and full-text search, and a Today card from
  the day's agendas and previews (no AI). `/decisions` is retired: `/calendar` has the meetings, dated decisions on their
  day and undated decisions; `/decisions?q=` goes to `/headlines?q=`. The meeting archive (`/meetings`) is under More.
  Home shows the newest four beside the Five (`components/latest-headlines.tsx`, routine ones left out). Design and next steps: [docs/headlines-and-navigation-design.md](docs/headlines-and-navigation-design.md).

- Both pages run by day under a date leaf (`DayGroup` / `DateLeaf`, `components/date-leaf.tsx`; docs/visual-language.md §14). `/calendar`:
  `lib/agenda.ts` builds one entry per board per day (meeting with time and preview line, decisions and deadlines due), drawn as the month
  (`calendar-month.tsx`), the list (`calendar-list.tsx`), or the board grid (`?cal=grid`, `agenda-grid.tsx`), with undated decisions by topic beside it.
  The figure strip (`Stat`, `StatStrip`) is in `components/stat-strip.tsx`, shared with the Schools pages.

## Town Meeting article by article

Design: [docs/town-meeting-design.md](docs/town-meeting-design.md) (ROADMAP §14). Step 1 built: migration 0046
(`town_meetings`, `tm_articles`, `tm_recommendations` (many per article: each board, each source), `tm_outcomes`,
`tm_debate`; `warrant_articles` is a view of them, unused by the site). `worker/towndigest/town_meeting.py` reads the
warrant ("Proposed by", "<Board> Recommendation: Support (5-0-0)") and Advisory reports by rules; which documents belong
to which meeting, and hand-kept results, live in `towns/<slug>/town_meetings.yaml` (counts as `count: "85-80"`, quoted:
YAML reads `yes`/`no` as booleans). `towndigest town-meeting --town X --load | --check | --discover | [--meeting KEY]`;
also loaded on worker start. Vote counts are always for the article – against – abstaining (warrants print both ways). Results come from the Town Clerk's minutes (`minutes_doc`, `parse_minutes`: consent list, declared majority / two thirds, clicker counts, amendments, AG approval; certified); the yaml adds `result_note` / `next_steps` on top and gives a hand `result` only where the minutes miss one (the loader warns on a disagreement).
2013-2025 come from the annual reports' Town Clerk section: `warrant_pages` / `minutes_pages` point at one meeting's
pages (same readers; `tidy_report` fixes the PDF's odd letters; no summary-matching of headings there). Rulings are
tricky: a bare "Motion passed" answers the motion before it (postpone, refer, bring an article forward), so after
changing `parse_minutes` diff `tm_outcomes` before and after.
**The list** (`/town-meeting`, More → Town votes): every article with both boards' latest recommendation and the result,
filters in the address, CSV at `/town-meeting/download` (`web/src/lib/town-record.ts`, `town-record-shared.ts`). It shows no
spending totals ([docs/town-record-design.md](docs/town-record-design.md)).
**Article cards and pages** (`/town-meeting/<meeting>/<num>`; [docs/town-article-design.md](docs/town-article-design.md)): Pass U,
`worker/towndigest/tm_cards.py`, table `tm_article_cards` (migration 0067): plain title, bottom line, what it is, how the vote went, points for
and against with sources, subject area. Once after each Town Meeting (after results and Pass T): `python -m towndigest.tm_cards --town X
--export DIR [--meeting KEY]` → `town-writer` (Sonnet; `town-reader` for light files) → `--validate` → `--import`; only articles whose evidence
changed are exported. Article rows everywhere come from `components/article-story.tsx` (docs/visual-language.md §15). Never say why voters decided.
**Money** (`worker/towndigest/tm_money.py`, table `tm_money`, migration 0065): rebuilt on every load, by rules for the plain
cases (one amount, one source, one motion), else from `towns/<slug>/tm_money.yaml` (`by: agent`, or `human` for a fix; each
line quotes the text and prints its amount). New meetings: `python -m towndigest.tm_money --town X --export DIR` → one
`town-reader` (Haiku) agent per few files → `--validate` → `--merge` → `town-meeting --load`.
The meeting page of a Town Meeting session shows "Article by article" (`web/src/lib/town-meeting.ts`, `components/town-meeting.tsx`); Simple folds articles that don't stand out. Debate speakers: Simple shows the role only, Research adds the name, never a house number. Pass T (reading the
transcripts) is `worker/towndigest/tm_debate.py`, table `tm_debate`: `python -m towndigest.tm_debate --town X --export DIR
[--meeting KEY]` → `town-reader` (Haiku) agents write `debate-out-*.json` (quote, side, one sentence) → `--validate` →
`--import DIR/debate-out-*.json` (replaces that night's agent rows). Time, speaker, name and role come from the transcript
line the quote is found on, never from the model. Each row says what it was about (`motion`: the article, an amendment,
postponing, sending back; for / against are about that; migration 0066; `--motions` / `--apply-motions` re-mark stored rows). Run it after each Town Meeting's enhanced transcript is imported. Shown as
"What was said" on each article (Simple: role only; Research adds the name and the words). Topic pages (tagged articles) and
board pages (articles it proposed) list them (`components/tm-article-list.tsx`). Ask about the record through MCP:
`town_meeting_articles`, `town_meeting_article`, `town_elections` (`worker/towndigest/town_record.py`).

**How the town votes** (`/town-meeting/votes`, `web/src/lib/town-votes.ts`): counts and dollars only, no conclusions;
routine and consent apart. After each Town Meeting add any ask that came back to
`web/content/town-meeting/returns.json`, and check new "failed" results against the minutes.

**What moved the tax bill** (`/budget#moved`, `web/src/lib/levy-moves.ts`): computed from the Databank levy limit report;
mark a new ballot question that borrows outside the limit with `exclusion: true` in `elections.yaml`.

**Elections** (`/elections`, More → Town votes; `worker/towndigest/elections.py`, `towns/<slug>/elections.yaml`): after each
town election add its results document and pages to `SOURCES`, then `python -m towndigest.elections --export DIR` → one
`town-reader` (Haiku) agent → `--validate` → `--merge` → add `about` and `article` to each ballot question by hand →
`python -m towndigest.elections` (writes `web/content/elections/elections.json`; rebuild the web image).

## Why taxes rose (/budget/why)

Summary page `web/src/app/budget/why/page.tsx`; the full research record is `web/content/taxes/research.md` (rendered at
`/budget/why/research`): read it before researching staffing, headcount or tax growth again. Money is live from
`fiscal_metrics` in FY2026 dollars (`web/src/lib/tax-why.ts`); staffing, enrollment and CPI are the CSVs in
`web/content/taxes/data`, rebuilt with `scripts/research/headcount_data.py`. Its sentences are hand-written and dated:
check them when the data changes.

## Headline figure (the dollar figure on the Five and topic lists)

`worker/towndigest/headline_number.py` (web twin `web/src/lib/headline-number.ts`, keep in step) picks one figure from the
topic's `key_numbers`: its own whole figure first, then its biggest part, never `related` money. `scope` (whole / part /
related) comes from the dossier writer. With no figure about the town, the card shows none (no "biggest figure" fallback).
The figure links to the page that prints it (`figureHref`). Whole figures the writer missed and scope fixes are hand-kept in
`towns/<slug>/headline_figures.yaml`: `towndigest topics figures --town X [--check]`, merged again on each dossier import; a
newer or further-along whole figure still wins. A document card's amount counts for a topic only when its label or the
topic's quote is about it (`topics.initiative_usd`); `topics sync` re-reads stored cards.

## Topic roadmaps (decision path)

Home's Five and the topic page's decision path read the same stages: `topics.data.roadmap` (3-7 stages of the
current round, each with the meeting items behind it), written by the roadmap pass (`worker/towndigest/ai/roadmap.py`,
`topics export --roadmap DIR`, `town-writer`, validate, import; dossier imports keep it). Done / next is worked out at
render time from today, the linked items and `next_deadline` (`roadmapPath` in `web/src/lib/decision-path.ts`), so the
rail and "What happens next" agree. "Last done" is only ever a step with a meeting behind it (`lastOnRecord`); the step bar still counts undated steps before the next date. The topic page condenses it (`components/path-now.tsx`: Last done, Next, After that, then
"See all N steps", folded); a link to a `#stage-N` card opens the fold. Home and `/topics` show Last, Next and "Step 5 of 7" (`lib/topic-cards.ts`). Topics
without a roadmap fall back to `decisionPath` (steps read off meeting items). `by = 'human'` roadmaps are never overwritten.

## Freshness: links live, writing on a schedule

Design: [docs/freshness-and-connections-design.md](docs/freshness-and-connections-design.md). Lists on pages are live; AI-written
blocks show "written <date> · N meetings since" (`components/written-note.tsx`). `topics.sync_meeting` / `sync_document` keep a
mention's `created_at` when it says the same thing, so a re-summary isn't new evidence. Posted agendas link to topics by rule
before any preview (`agenda_links.py`, table `agenda_links`, enrich step `agenda-links`). What's behind: view `ai_freshness`
(migration 0051) + board profiles from the board files (`freshness.py`, web twin `lib/freshness.ts`, keep in step), shown on
Admin → What's behind; enrich step `freshness` alerts when a Five topic (or a decision within 7 days) is a week behind.
Only material evidence makes a topic page due (`topic_mentions.material`, migration 0052). Topic rewrites go in daily
slices, not all at once: `freshness.tonight` (daily token allowance, weekly cool-down per topic)
→ `topics export --dossier/--roadmap/--story DIR --tonight` (dossiers, import, then roadmaps, then stories).
A re-summary moves every stored `mi:` ref, source, curation, correction and note with its item (`item_refs.py`).
Between full rewrites, a topic with only new meeting items (page under 30 days old, or in cool-down) gets the partial
pass (`ai/latest.py`, Haiku): The latest + next step only (`topics export --latest DIR [--tonight]`, validate, import;
stores `story.latest`, `story.latest_at`, `next_deadline`). Rule links (`links.py`, table `entity_links`, migration
0054, enrich step `links`, no AI): board → board referrals, addresses, warrant articles, case numbers; view `links` joins
every edge (AI tags, agenda rule, schedule, rules). Board pages show "Works with", topic pages "Also in the record"
(`web/src/lib/links.ts`).

## Master refresh plan (hand-kept pages)

Design: [docs/refresh-plan-design.md](docs/refresh-plan-design.md). `towns/<slug>/refresh.yaml` has one entry per page or list kept by hand: its files, when it was last
`checked`, and what makes it due (`every` N months, `expect` a yearly date, `watch` meeting items / document titles / new topics). `worker/towndigest/refresh_plan.py`
(no AI) works it out in the nightly `freshness` step, alerts once when something becomes due, and Admin → Refresh plan shows why, with a prompt.
**A new feature with hand-kept data must get an entry**: `tests/test_refresh_plan.py` fails for any file in `towns/<slug>/` or `web/content/` that no entry lists. After
refreshing a page, or finding nothing to change: `towndigest refresh-plan --town X --done ID`. A later `as_of` in the file counts too.

## Home page

Design: [docs/home-page-design.md](docs/home-page-design.md). `web/src/app/page.tsx`; no AI, everything is read from data other
pages show. First screen on desktop: the Five as one list (`components/home-five.tsx`: Last / Next / step bar per topic), This week
(`home-week.tsx`: seven day tiles, that day's meetings and steps due, then dates to watch) and Latest headlines. Phones stack them
in that order with jump buttons on top. Below: "Get to know your town" (`learn-deck.tsx`), Under the radar, decisions and ways to
help, "Look something up". A lesson is a function in `learn-deck.tsx` returning question, answer, picture and link from the
page's own data (null when the data is missing); the open lesson and the word of the day (`GLOSSARY`) turn over daily by date.
`PickOne` (`pick-one.tsx`) is the pick-one-see-it-in-place control. The `short:` CSS variant trims lines on short laptop screens:
check 1440x900, 1280x720, 1024x768 and 375x812 after changing the first screen.

## Walkthrough for new readers

Design: [docs/tour-design.md](docs/tour-design.md). Stops in `web/src/lib/tour.ts`, each pointing at an element marked `data-tour="..."` on a real page
(`components/tour.tsx`, in the root layout). Keep the mark when you redraw one of those elements (`worker/tests/test_tour.py` checks). Home offers it
until the reader takes or declines it (cookie `toured`); any link to `/?tour=1` opens it. A new main section should get a stop or a mention in the last one.

## Select Board goals (retired 2026-12-24)

The goals page, goal tags, the MCP `get_goals` tool, the +50% goal weight in topic ranking and the goal list in AI prompts were removed:
every topic near the top matched a goal, so they told topics apart from nothing, and the page was the slowest on the site. Kept in case that changes:
`towns/<slug>/goals.yaml` (still loaded into `goal_plans` / `goals`), and `goal_ids` in stored summaries, cards and `topic_mentions`. New summaries
and cards leave `goal_ids` empty. `/goals` redirects to `/boards/select-board`, which links the Board's own goals PDF. Don't bring
`goal_ids` back into prompts by bumping `PROMPT_VERSION`: that re-summarizes everything.

## Topics list and folding

`/topics` is ranked by activity in both views (`?area=`, `?board=`, `?sort=soon`); cards and lines are `components/topic-row.tsx`,
last done / next per topic comes from `lib/topic-cards.ts` (roadmap stage, else newest vote, else a posted agenda). Rank movement
(`trail`, `moved`, `week` in `lib/priority.ts`) is recomputed with today's formula for each past week, not read from
`topic_score_history`: the number of topics tracked changes, which moves saved ranks on its own. Sections fold with `Fold` / `FoldLine` /
`More`: Simple starts folded, Research open (docs/visual-language.md §10). Use the same on new pages.

## Site search: pages and boards

`/search` and the suggestions under the search box also find the site's own pages, by name only (`web/src/lib/pages.ts`,
matcher `lib/page-match.ts`). Schools, boards, departments and explainers come from their own data. A new page goes in
`web/src/lib/site-pages.ts` (the menus read it too; `OTHER_PAGES` for one no menu lists), with other words people use for it in
`names`. Design, and people search (next): [docs/search-design.md](docs/search-design.md) §9-10.

## Local news articles as topic evidence

MySouthborough posts (kind `news`) are matched to topics but are not town records. `textutil.news_publisher` labels them (`publisher`) in the
topic writer's evidence and in MCP `get_topic`; the dossier validator rejects a key number, dollar figure or percent printed only in one,
and a sentence that rests on articles alone must name the publication. Give any new pass that reads `topic_mentions` documents the same
label. Reader comments and the Facebook group are not collected (docs/community-pulse-design.md).

## When an item becomes a topic

Design: [docs/topic-promotion-design.md](docs/topic-promotion-design.md). Nothing creates a topic but an editor (Admin → Review queue, Admin → Topics,
MCP `create_topic`): a summary, card or digest id that isn't a topic is only held (its `topic_mentions` rows have no `topics` row; `/topics/<id>` goes to
its newest meeting item). `topics.propose_unknown` (after each summary or card import) recommends one when it keeps coming back (`topics.recommend`:
2+ boards at 2+ meetings 14+ days apart, or 3+ meetings over 30+ days, within a year, still open; early for a coming warrant article or $1M+).
Held ids are offered to the model with the known topics (`held_matters`), so the next item reuses the id; previews get real topics only.
`topics.watch_topic` takes a topic off the site and holds its matter again (hidden + `data.watch`; creating it from the queue, or unhiding it, brings the
page back); hidden without the mark = removed. `topics.move_mentions` moves an item for good: the stored summary carries the new id, after a re-summary too.

**Daily is cheap, weekly is careful.** Enrich step `related` (`related.py`, no AI, nightly, table `topic_related`) scores each recent item's wording against every
topic: "Possibly related" on the topic page (unchecked), and hints for step `filing` (`filing.py`, lite model, **weekly**, its own schedule "Weekly topic check"):
items that belong to another topic, separate matters inside a broad topic (`topics.broad`; counted by `propose_unknown`), search terms for topics with none, topics to
close or reopen. All wait in Admin → Review queue (`topic_suggestions`, answers per item in `filing_checks`); nothing moves by itself.
**Routine business is not a topic**: `topics.routine_board` (set with `topics.make_routine`) hides it, `/topics/<id>` opens the board page, and the AI may still file items there.
**Asleep** (view `topic_rest`, migration 0069): no meeting in 90 days, nothing dated in 60, not on an agenda, not featured or boosted, no awake sub-project. Ranked after
the active ones, not rewritten (an explicit `--topic` still works), wakes at the next item. Use `isActive` (`lib/priority.ts`) for "topics in play". Only an editor closes.

## Topic areas (grouping)

Every topic has a home `area_id` (topic_areas: Budgets and taxes, Schools, ...), optional `also_area_ids`, and
`parent_topic_id` only for real sub-projects. Starter areas and groupings: `towns/<slug>/topic_areas.yaml`, loaded with
`towndigest topics areas --town X` (marks them `grouping_by='proposed'`; never overwrites `human`). New topics get a
proposed area from the topics beside them (`topics.propose_areas`, run in sync). Admin → Topic areas.

## Topic pictures (renderings, photos, plans)

Design: [docs/topic-pictures-design.md](docs/topic-pictures-design.md). Table `topic_pictures` (migration 0073), `worker/towndigest/topic_pictures.py`: `python -m
towndigest.topic_pictures --town X --find --topic ID [--fetch] --export DIR` → fill in crop, caption, alt, credit → `--validate` → `--import`. Found pictures wait
at Admin → Topic pictures until an editor approves them; never approve one for the editor. Shown beside a topic's title, under "Pictures and plans", and small on
`/topics` and `/development`. A caption says only what the picture shows.

## Under the radar (blind spots) and development projects

Design: [docs/blind-spots-design.md](docs/blind-spots-design.md) (ROADMAP §12). It covers high-stakes, low-attention items,
information gaps turned into questions for boards, and a capital ledger of deferrals. Steps 1-4 are built:
- Development projects are address-first topics in area `development` (e.g. `0-southville-road`, parent
  `mbta-communities-housing`). `worker/towndigest/projects.py` (rules, no AI) reads Planning, ZBA and ConCom agendas and
  minutes for an address plus a permit, skips addresses a topic already covers, and queues the rest as `new_topic`
  proposals with `payload.project`. Run it with `towndigest topics projects --town X [--dry-run]` or the enrichment step
  `projects` (in `NIGHTLY`). Creating one in Admin → Review queue sets the area, parent and search terms and runs the match.
- `/development` (More menu, `web/src/lib/development.ts`, `components/project-board.tsx`; [docs/development-page-design.md](docs/development-page-design.md)): one numbered
  list, a map with the same numbers, and the dates ahead, on the first screen. **After adding a project**, put its assessor's lot (as the agenda prints it, never
  looked up by street address) in `towns/<slug>/project_places.yaml`, then `cd worker && .venv/bin/python -m towndigest.project_places`. Without it the project is listed but not on the map.
- `topics.move_mentions` moves evidence between topics and marks it `found_by='human'`, so a resync keeps it there.
- YouTube auto-transcripts hear "Southville" as "South Hill"; the printed packets are right.
- Gaps ("Questions the record doesn't answer yet", table `gaps`, migration 0036, `worker/towndigest/gaps.py`): what the
  record says (cited), what's missing, `who` (department id, or a board slug like `cipc`) and a neutral `ask`.
  Hand-kept ones live in `towns/<slug>/gaps.yaml`; `assets.yaml` department gaps and `schools.yaml` `algonquin.gaps`
  load too. `towndigest gaps --town X --load` (`--check` validates: cited page exists, every $ figure printed on it,
  trailing-$ spreadsheet figures included). Editor-made and answered gaps are never overwritten; a loaded gap that leaves
  its file is marked dropped. MCP: `list_gaps`, `add_gap`, `answer_gap`. Shown on topic pages (`#unanswered`) and
  the board's or department's page (`bodyHref`, `components/open-gaps.tsx`). The site never sends a question; it offers a copy button.
- Capital ledger (`/capital`, More → Money; table `capital_requests`, migration 0037, `worker/towndigest/capital.py`,
  `web/src/lib/capital.ts`): one row per capital item per stage (planned, requested, recommended, warrant, voted,
  not_funded, deferred, removed, reduced, reassigned) per source page, with a verbatim quote that prints the amount.
  `towndigest capital --town X --export DIR --doc ID ...` (capital pages found by keyword, or `--pages 30-32`) →
  one `town-reader` (Haiku) agent per few docs writes `capital-out-<doc>.json` and runs `capital --validate` →
  `capital --import FILES` (replaces that doc's agent rows, keeps item keys). The same need across years shares an
  `item_key` (`<dept>:<what>`), set with `capital --keys FILE` (`[{item_key, ids, note}]`, the note says why: unit
  number, wording); `--by human` keys are never changed by the model. The page folds rows into one entry per item per
  year (`toEntries`): put off / cut / taken out and whether it came back, and items that came back at a higher cost.
- Under the radar (Home band under the Five; `worker/towndigest/radar.py`, `web/src/lib/radar.ts`,
  `components/under-radar.tsx`, tables `radar_picks` / `radar_overrides`, migration 0038): candidates are development
  projects, other moving topics with a lasting change (zoning, land, borrowing, override), capital items put off in the
  last two fiscal years and open gaps. Stakes (homes, sq ft, dollars, lasting change, what it affects) and attention
  (meetings in 180 days, Select Board / Town Meeting time, reader interest; a policy topic counts its projects') come
  from counts with reasons; radar = stakes × (1 − attention/100), stakes ≥ 40. Weekly picks (enrich step `radar`, after
  `rank`, in `NIGHTLY`): 1-3 cards, one per kind, none from the Five, never a topic and its parent or own gap together,
  nothing from the last 4 weeks without new activity. `towndigest radar --town X [--list | --force]`;
  editors: Admin → Under the radar (`/admin/topics/radar`: this week's cards, every scored item with its reasons,
  Pin / Hide / Clear, each picking the week again through the worker API action `radar`), or the CLI `--pin REF` /
  `--hide REF` / `--clear REF` (REF = `topic:<id>`, `capital:<row id>`, `gap:<key>`).

## Money page: capital outlook and the town's accounts

- The money pages (`/budget`, `/budget/why`, `/borrowing`, `/capital`, `/about`) share one layout and set of pictures: docs/visual-language.md §19
  (`components/money-pictures.tsx`). Keep the anchors other pages link to: `/budget#moved`, `#capital`, `#accounts`, `/capital#next`,
  `/capital?fy=N#year` (`radar.py`), `/about#money`.
- `/borrowing` ([docs/borrowing-design.md](docs/borrowing-design.md)): the planner first (`components/borrowing-planner.tsx`: nothing new / likely votes / everything / your own
  mix, a stacked column per year (FY03 to the last loan's end, on a slider; past years count only what taxes paid; after FY37 our estimate) for the whole town or per home, with an inflation checkbox, and what changes in the year picked; `borrowing-projects.tsx`: the panel beside the chart, a pop-up on small screens,
  to tick and edit projects, change assumptions and save scenarios, kept in the tab only), then what is approved, the roads loan, each loan, interest rates (`#rates`; add each bond or note sale to `capital.rates`), what taxes don't repay, how approval works,
  our math. `money_plan.yaml` `capital.proposed` has one entry per project on the bond plan (bond year, term, who `pays`, `likely`, `why`, cite). **`likely` means likely
  to come to a vote, never likely to pass**; the written test is in the yaml. Only `pays: general` is drawn.
  State aid (`capital.proposed.aid`, a project's `aid` / `try`) is counted from the start only for projects the schools' plan marks MSBA eligible; Neary counts none and offers 18.5% and 41% as presets. The check fails when a bond-plan line has no
  entry. Once a project is approved and in `debt_outlook`, take it out of `proposed` and `bond_plan`.
- `/borrowing/waiting` (What does waiting cost?; [docs/cost-of-waiting-design.md](docs/cost-of-waiting-design.md)): one building project built now or later, with the wait, yearly price growth,
  the state's share and other costs of waiting to change. Data: `money_plan.yaml` `capital.waiting` (each rate cited), math `lib/waiting-shared.ts` (tested from `worker/tests/test_waiting.py` in Node),
  tool `components/waiting-tool.tsx`. Show plain dollars and today's money; when they disagree the answer is "It depends how you count". Neary's wait counts from June 2028, because its estimate
  already includes price growth to then. When a board gives a state share or repair cost for Neary, change it there and reread the page's sentences. Linked from a project's topic page (`lib/waiting.ts`).
- `/borrowing` groups payments and projects by `capital.categories` (what the money is for): every proposed project names one, every loan in the town budget
  matches exactly one (the check fails otherwise). A new capital plan: [docs/capital-plan-intake.md](docs/capital-plan-intake.md) (`money_plan --sheet` / `--compare`).
- `/budget` chapters: your own bill (`components/home-share.tsx`), where it comes from (`income.tsx`), where it goes (Town by the numbers' seven
  groups, `SPENDING_GROUPS` in `lib/town-numbers.ts`), the limit, what moved the bill (`levy-moves.tsx`), the town's accounts
  (`town-accounts.tsx`), borrowing (`capital-outlook.tsx`, shared with `/capital`), what meetings said. This year's tax rate is the one set
  (Databank), not the spring projection.
- `/capital`: the list heading to Town Meeting, borrowing, one year at a time (`?fy=`), what was put off, open questions.
- `/about` (Town by the numbers): one figure over time, then spending, state aid, taxes, savings and debt, schools, people, nearby towns.
  Student totals come from the state's October count; the school budget books count preschool differently from year to year.
- Hand-kept, cited: `towns/southborough-ma/money_plan.yaml` (CIPC spend trend, FY28 totals, 10-year debt outlook, bond
  plan, draft reserve-policy targets, latest figures said at meetings) → `cd worker && .venv/bin/python -m towndigest.money_plan`
  (writes `web/content/money/plan.json`; `--check` with `DATABASE_URL` confirms every figure is printed on its cited page).
  Update it after each CIPC presentation and each free cash certification. Account balances (free cash, stabilization,
  levy room) come live from the Databank.
- Why debt payments rise (`/borrowing#debt-rise`, `#roads-loan`; the same anchors on `/budget` are link cards to them; `components/debt-rise.tsx`): each part of the jump ties to its `loan` (amount, years, article, ballot
  question, topic) in `money_plan.yaml`, and `roads` holds the payments by stage, the contracts and DPW's road list by year. A loan with a `topic` also shows on that
  topic's page. `debt_outlook` (December 2026) and `debt_plan` (March 2026) are different plans: never add them together. Update `roads.status` when a
  paving contract is awarded or finished, and `roads.plan` when DPW reissues its list (yearly).
- The capital ledger's `priority` column (migration 0042) holds the CIPC's marks: `priority` (P) or `discussion` (PD,
  priority with discussion). Set by a person from the slide (the text layer loses the checkboxes); `/capital` shows the
  marked year as "the list heading to Town Meeting".

## Enhanced transcripts (Whisper + speakers, on the Mac)

YouTube auto-captions are the default transcripts. For chosen meetings, `tools/mac-transcribe` re-transcribes the
audio natively on the Mac (mlx-whisper on the Apple GPU, pyannote speaker labels; needs `HF_TOKEN` in `.env`), outside
Docker: `towndigest transcribe --export DIR --meeting ID` (worker venv on the Mac, DB on :5433) → `transcribe.py` →
`transcribe --compare` / `--import [--names FILE]` (`worker/towndigest/enhanced_transcripts.py`). Import adds a
transcript doc (source `enhanced-transcript`, `meta.caption_kind = 'whisper'`, `meta.speakers`) and marks the YouTube
one `meta.superseded_by`; summaries, chunking and the meeting page skip superseded transcripts, and the YouTube
adapter doesn't count the Whisper copy as another video. Prompt vocabulary: board members, agenda names,
`towns/<slug>/vocabulary.yaml`. Speaker names: `transcribe --speakers` matches each speaker's voice fingerprint with people already named
(`speaker_voices`, migration 0044, `worker/towndigest/speaker_voices.py`; import enrolls named speakers) and writes a short digest for one Haiku
agent; `--apply-suggestions` checks its quotes. Speaker roles (`worker/towndigest/speaker_roles.py`): a role belongs to
a person at one meeting and never goes in the name. Import adds `role`, `role_kind`, `role_board`, `role_source`,
`role_as_of` to each `meta.speakers` entry from the seats in effect on the meeting date (board page, then the Town Clerk
roster snapshot for that date, and the board's minutes: `worker/towndigest/attendance.py` reads "Members present / Also
present: Town Planner Karina Quinn" by rules, plus a title written after a listed name further down ("Keith Lavoie,
Assistant Superintendent of Operations, reviewed"), the meeting's own minutes first, else the nearest within 180 days;
school leaders and principals from `schools.yaml` (within a year of its `as_of`) count as staff anywhere;
ex-officio = staff, "Rep." = liaison, another board's seat = official_guest). A names-file object
`{"name", "role", "role_kind"}` sets one by hand (`role_source = 'editor'`, kept on re-import); the speaker digest's agent
may add roles for people the rosters don't cover (`role`, `role_kind`, `role_quote`, checked; written as `role_source:
'agent'`). `transcribe --roles` and the nightly enrich step `roles` (no AI) redo the rest. Editors fix a speaker's name or role,
or mark a voice not identified, on `/meetings/<id>?edit=1` ("Fix who is speaking", `components/speaker-editor.tsx` →
worker action `speaker_save` / `speaker_undo`, `worker/towndigest/speaker_edits.py`, log table `speaker_edits`, migration
0045): it re-renders the transcript from its stored Whisper output, like `--import --names`. The meeting page shows them (Research: "Who's speaking" above the
transcript, the role on each speaker's first line; Main voices; Who spoke: `speakerGroups` / `speakerRoles` in
`web/src/lib/speaking.ts`). The summary input (API and agent hand-off) puts a SPEAKERS list with these roles above an
enhanced transcript (`speaker_block` in `ai/summarize.py`); it is not in the input hash, so new roles don't redo a summary. **Flag, review, import in the app** (Admin → Transcripts, `/admin/transcripts`): an editor presses "Flag for enhanced transcript" on a
meeting page (table `transcription_flags`, migration 0048; `et.flag` / `unflag`, worker actions `transcribe_flag` /
`transcribe_unflag`). The Mac pulls the queue with `mac-transcribe --server URL --flagged` (`towndigest transcribe --list|--export
--flagged` too); importing clears the flag. The admin page then lists every `transcribe-out-*.json` under
`DATA_DIR/enhanced-transcripts/` (`worker/towndigest/transcript_review.py`, GET `/transcribe/outputs` and `/transcribe/output`).
"Review speakers" (`/admin/transcripts/review?file=`) shows the meeting video (`MeetingVideo`) beside each voice: pick one to see
every turn (click a time to play it), its voice-match / AI hints, and save a name and role into the names file beside the output
(`transcribe_names_save`, same format as `names-<meeting>-<video>.json`). "Import transcript" (`transcribe_import`) is
`transcribe --import FILE --names NAMES` (blank names left out, so they never wipe a name set on the meeting page) and can start
the summaries step. After import, fix speakers on the meeting page (`?edit=1`) as before. Rebuild the worker and web images.
**One list, then clean up.** `/admin/transcripts` is one table with a stage per meeting: Waiting for the Mac (flagged), Ready to review
(output on disk, not imported or a newer run), Imported. After an import the site holds everything it needs: the full Whisper
output in `DATA_DIR/enhanced-transcripts/<video_id>.json` (words, voice fingerprints) and the text, names and roles in the
database. "Delete working files" / "Clean up all" (`transcribe_cleanup`, `transcript_review.cleanup`) removes the run's
`transcribe-out/-job`, `names`, `compare`, `review`, `speakers-in/-out` files and `work/<video_id>/` (audio, 16 kHz PCM, word
chunks; the 21 GB), only after `check_imported` proves the stored copy is the same run. Unimported runs are never touched.
"Clean up all" also takes `work/<video_id>/` folders whose `transcribe-out` file is gone (`transcript_review.orphans`: imported, same
run stored, no job file beside it, nothing newer than the stored copy). The page shows the one Mac command (`--flagged --no-push`)
with the worker's address from `MYTOWN_SERVER` (default `http://localhost:8077`).
Voices: import and meeting-page corrections enroll every named speaker with 60 s+ of talk (`speaker_voices.enroll`); opening a
review and importing re-match unnamed voices against the library as it is now (the Mac only has the library from when it pulled
the job), filling strong matches into the names file.
**Meeting range (dead air and music before/after a meeting).** `meetings.content_start_s` / `content_end_s` (migration 0049,
`range_by` auto|human, `worker/towndigest/meeting_range.py`) say where the meeting really runs inside its video. The
transcribe job carries `content_range`; `tools/mac-transcribe` crops the audio to it (nothing outside is transcribed or
diarized; times stay absolute to the video, cache in `work/<video>/range.txt`). Import also trims any output to the range
(`apply_to_out`: a voice that only spoke in the dead part is not a speaker), and the summary input drops caption lines
outside it (`trim_body`). `towndigest transcribe --town X --range [--dry-run|--force]` proposes ranges for Town Meetings from
the YouTube captions (a call to order / welcome after little real speech; cautious, leaves it empty if unclear);
`--range --meeting ID --start 37:56 --end -` sets one. Editors set or fix it on the meeting page ("Meeting runs ...",
worker actions `range_save` / `range_detect`); a human range is never overwritten, and saving one redoes the stored enhanced
transcript from its Whisper output. Changing a range does not by itself redo summaries or already-imported transcripts
(auto ranges don't touch them either); re-import to apply.
Whole runbook: [docs/manual-processes.md](docs/manual-processes.md). Runbook: [tools/mac-transcribe/README.md](tools/mac-transcribe/README.md).

## Asking questions (MCP server)

`.mcp.json` registers the `mytown` MCP server (`towndigest mcp --town southborough-ma`, stdio): topics and the Five,
full-text search over document pages, meeting summaries and cards, meetings, documents by page, goals, decisions, money,
and admin tools for topics, the refresh hand-off and editor curation (`list_curations`, `curate`,
`add_editor_content`, `correct_source`, `undo_editor_change`, `add_gap`, `answer_gap`). `--read-only` drops the admin tools. `--http` serves it to other
devices with bearer tokens (`MCP_TOKENS`, scopes read/admin; compose service `mcp`, profile `mcp`). Design and tool list:
[docs/enrichment-design.md](docs/enrichment-design.md) §5 and §10. `worker/towndigest/rank.py` must stay in step with
`web/src/lib/priority.ts` (activity, boosts, reader interest).

## Schools page (/schools, top bar)

- Layout (docs/visual-language.md §13): `/schools`, `/schools/<id>` and `/schools/algonquin` open the same way (`app/schools/shared.tsx`: `SchoolHead` with
  the school tabs, figure strip, `DecidingCard`, this week), then run as chapters: who goes here, money, results, building, what's ahead.
  `topicsFor` / `datesFor` pick a school's topics and dates by name (its own first, then district-wide). A new section is a `Chapter` or a
  `Fold sub` inside one; keep the anchors other pages link to (`#money`, `#compare`, `#doing`, `#people`, `#long-term`, `#circuit-breaker`).
- The school committees (`lib/school-committees.ts`, `app/schools/committees.tsx`; rules, no AI): `CommitteeCard` on the first screen (headlines of the
  School Committee, Regional, joint, subcommittee and building committee meetings) and the `#committees` chapter: meeting by meeting, "What they were
  shown" (packet pages: the meeting preview's items when there is one, else title pages read by `paperOf`: memo "Re:" lines, budget decks,
  improvement plans, capital plans, enrollment projections, budget priorities) and school topics at other boards. A school's page leaves out meetings and papers mostly
  about another school. `decidingNow` (shared.tsx) shows at most 2 topics under What's being decided, only ones with a step within 120 days or a vote in the
  last 45. The committee card shows four meetings as tiles (three on a phone), with the start of each summary when fewer than two topics qualify, and six when none
  do (the decisions card goes away). A new kind of packet paper = a rule in `paperOf`.
- Tables come live from the database: education share and school lines (`fiscal_metrics`), building-level spending
  (`budget_lines`), enrollment/staff (`school_stats` from the budget books and DESE), rosters, topics in area `schools`.
- State comparisons: the `dese-profiles` source also pulls statewide district reports for every district
  (`comparison_years` in the town yaml: ppx, teacherdata, teachersalaries, mcas, accountability) into `school_stats`
  as kinds `dese_*` (school = district name, e.g. `Southborough`, `Northboro-Southboro`, `State Total`). Ranks are
  computed on the page. `getSchoolStats` skips `dese_*` kinds.
- Monthly spending: the `school-expenditures` source (`adapters/school_expenditures.py`, no network) reads the "Monthly
  General Fund Expenditure Report" out of every stored School Committee packet into `expenditure_reports` /
  `expenditure_lines` (budget, spent, committed, left per account, with school, DESE function, object and program
  `9` = special education). Kept only when every column adds up to the Grand Total; first packet wins per month.
- School pages (`/schools/<id>`, K-8 only, `web/src/app/schools/[id]/page.tsx`): classes vs targets, the building's budget
  split into People (object 51xxx) / Programs and materials / Building (function 4xxx) with special education (program 9)
  as a part, shared district costs, this year so far from the latest expenditure report, staff, capital plan and projects.
  Bucket rules live in `getK8Money` (`web/src/lib/schools.ts`); budget-book years show only where every account has its
  full code (books before FY25 print short codes).
- Plans (FY27 status, FY28 budget stages/drivers/offsets, capital plan, Neary options, priorities, risks, calendar):
  `towns/southborough-ma/schools.yaml`, one citation per entry (`{doc, page}` or `{meeting}`). After editing it run
  `cd worker && .venv/bin/python -m towndigest.schools` (writes `web/content/schools/schools.json`; `--check` only
  validates: cited pages exist, dollar figures appear on the cited page, no comma-split YAML). Update it after each
  School Committee budget presentation, capital plan or enrollment sheet.
- Budget proposal page (`/schools/budget/fy28`, `web/src/app/schools/budget/[fy]/page.tsx`): next year's proposal on one page
  from `next_year.proposal` in schools.yaml (who proposed it, adds / gives up, drivers, Committee vote and questions,
  `topic` = the topic page that links back) plus `next_year.sped_tuition`. Each new budget year: refresh `next_year`
  and its `proposal`. A cite with `image: true` means a person read the figures off a chart with no text layer;
  `schools --check` then skips the printed-figure check for that cite only.
- Algonquin Regional High School (`/schools/algonquin`, `web/src/app/schools/algonquin/page.tsx`): the `algonquin:` section of
  schools.yaml (hand-kept, not patchable) holds both towns' numbers side by side (`nb` = Northborough, `sb` = Southborough):
  students by grade and town, share history (regional budget book Table A), grade 9 intake (Table B), assessments by town
  (Table D), the FY28 first draft, this year's finance report, results, strategy, initiatives with status, capital plan, and a
  `gaps` list of what no source gives (state demographics are not published by town). Update it from each Regional School
  Committee packet; `schools --check` validates the cites and printed dollar figures. The printed town shares in the packet
  (61.52/38.48) don't match its headcounts; the page shows headcounts and says so.
- Glossary words in schools.yaml text: write `{{circuit-breaker}}` or `{{circuit-breaker|Circuit Breaker}}`; the page renders a
  tap-for-definition term (`Rich`, `web/src/components/rich.tsx`). Keys live in `GLOSSARY` (`web/src/lib/budget-help.ts`; an entry
  can carry `more`, a link to a longer explainer). Mark a term once per block, at first use. `schools --check` fails on an unknown key.
- Drafting that update from a new packet (town-refresh step 9): `towndigest.schools --pending` lists uncited school-board
  packets since `as_of`; `--export DIR --doc ID` writes `schools-in-<ID>.md`; a `town-reader` (Haiku) agent writes a
  patch `schools-out-<ID>.yaml` and runs `--validate` (cite on every entry, dollars printed on the cited page);
  `--draft DIR/schools-out-*.yaml` writes `schools.draft.yaml` + `.diff` for the main model to review; `--apply DRAFT`
  copies it in and rebuilds the JSON. Only the plan sections are patchable; `district`, `schools`, `decision_path` stay
  hand-kept.

- State open data (no AI): source `dese-open` (`adapters/dese_open_data.py`, Socrata at educationtocareer.data.mass.gov) writes
  `school_stats` kinds `dese_chronic_absent_pct`, `dese_el_pct`, `dese_flne_pct`, `dese_swd_pct`, `dese_nss_*`,
  `dese_resident_enrollment`, `dese_grad_rate_4yr` (percents stored as percents, school year ending in `fiscal_year`);
  source `state-payments` (`adapters/cthru_payments.py`) fills `state_payments` (migration 0040) from CTHRU, summed on the
  server for vendor "TOWN OF SOUTHBOROUGH". Both skip themselves for 7 days after a clean run unless the run has chosen dates,
  as do `dese-profiles` and `permits` (Census building permits), which report a change only when a stored figure differs.
  Shown on /schools ("How students are doing"), /schools/algonquin (Results) and Town by the numbers (`web/src/lib/state-data.ts`).

## Boards and committees (/boards, /boards/<slug>)

Design: [docs/boards-design.md](docs/boards-design.md). One file per body in `towns/<slug>/boards/<board>.yaml` (52: every
Town Clerk roster heading and meeting board; identity by hand: `roster_names`, `meeting_boards`, `history`, `area`,
`parent`). Two sections an agent drafts and an editor can take over (`by: human` is never overwritten): `charter` (kind,
elected/appointed and by whom, legal basis, charge, powers, end point; every fact on a cite: a doc page whose quote the
validator finds, a roster heading, or a law link; unknown stays null/"unknown", never guessed) and `profile` (what it
does in practice, focus, pattern, dated outcomes with `mi:`/`doc:` refs). `python -m towndigest.board_profiles --export DIR [--due]`
→ `town-reader` (Haiku) writes `board-charter-out-*.json`, `town-writer` (Sonnet) `board-profile-out-*.json`, `--validate`
→ `--import` (stores agent sections in `board_sections`, migration 0053; the web reads them live, `getBoardDefsLive`)
→ `--build` (writes `web/content/government/boards.json`: identity and human sections). `--due` exports only charters
never written and profiles 3+ summarized meetings behind. Seats, meetings, vote counts, "decided by someone
else" and members over time (annual-report names by year + roster) are live/rules in `web/src/lib/boards.ts`.
`/boards` (`components/board-browser.tsx`, `lib/board-news.ts`): live search and filters kept in the address; key boards first (`key: 1..6` in the
board file, then `--build`), then every board in eight groups (`area:` in the board file; titles in `AREAS`, `web/src/lib/boards.ts`), or `?by=latest` by latest meeting. A board's page: figures, What it is working on (`TopicSteps`, shared with Schools) beside
Meetings, then folded chapters (`components/board-work.tsx`: What has it done?, Who makes the final decision?; `lib/final-say.ts` reads who decides); a topic's dated step with no posted agenda gets a dashed leaf and is never called a meeting. A board's annual
reports are its `#reports` chapter (`components/body-reports.tsx`); only departments (`isDepartment`: `lib/org.ts`) have
`/departments/<id>`, and `next.config.ts` redirects the rest. Link to either with `bodyHref`.

Two boards that sat together get one video and one summary, filed under one of them. The view `joint_meetings` (migration 0071) says whose
summary the other's meeting should use (the video's or meeting's title must name it); board pages, `/boards`, profiles and freshness read it.

## Departments (/departments, /departments/<id>, top bar)

Design: [docs/departments-design.md](docs/departments-design.md). No AI of its own: everything is read from data other pages show (`web/src/lib/departments.ts`).
`web/src/lib/org.ts` is the one list of departments (17, in four groups), kept by hand: plain-words line, budget line names (newest name first), topic ids,
the words that find it in meeting items (`match` / `skip`, checked against real titles), staff-list and asset names, links, and figures for the first
screen. The Town Administrator is one of them. Planning, Health, Conservation and Zoning are `BOARD_OFFICES`: their page is the board's.
The budget shown is the newest year on file; a year not voted yet is drawn dashed and called "asked". When a budget document renames a line, add
the new name to that department's `budget`. A new department = one entry there (and an icon in `visual.ts`); menu, search and overview follow.
`/government*` addresses redirect.

## Menus and page families

Design: [docs/menus-and-boards-design.md](docs/menus-and-boards-design.md); rules: docs/visual-language.md §16. Pages about one subject are a family
(`FAMILIES` in `web/src/lib/site-pages.ts`: boards, departments, schools, money, votes): one menu entry, one tab row on every page (`FamilyHead`).
A new page joins a family there if it can; the menus, tabs and site search all read that file. Only `/boards` lists the boards:
`/who-serves` is people and seats (`components/seat-finder.tsx`: key boards first by `key:`, then ones that met in the last 90 days, then quiet ones, each A to Z; `?q=`, `?show=ending`), `/departments` the departments and who decides what, `/involved` how to take part.

## News Flash posts and the files they link to

- Source `news-flash` (`adapters/civicplus_newsflash.py`, runs after `documents`) reads every post on the town's News Flash
  page daily (the RSS feed leaves some out) and stores it as kind `town_post`: text, date, department, `meta.links` (kind
  document / agenda / town_page / outside). A post the town takes down stays, with `meta.archived_on`. Posts taken down
  since `archive_since` are read once, a few a run. Nothing outside the town's site is fetched.
- A linked Document Center file (viewer links are unwrapped) gets `doc_catalog.linked_by` / `linked_at` (migration 0057) and is
  downloaded in the same run, ahead of the queue, if triage keeps it. The linked copy is the current one: earlier uploads with
  the same name are set aside (`superseded_by`; `catalog.link_from_post`), and ones already read leave search and the AI
  steps (`settle_copies`, only when the text really matches). A file that was new when posted and has no date takes the
  post's date (`date_from_post`).
- Posts are searchable but not topic evidence yet (`sweep.match_topics` skips them). Next: sort posts by type so reports,
  decisions, hearings and rates count and closures and events don't; "From the town" on the site.
- Word and PowerPoint files are read by turning them into PDFs (`worker/towndigest/office.py`, LibreOffice in the worker
  image); the PDF is kept as `original.pdf` so page cites and slides work (`meta.converted_from`). Page numbers can differ by
  a page or two from Word's. Spreadsheets are still skipped. Without LibreOffice (worker venv on the Mac) that one test skips.
- The catalog downloads `fetch_per_run` kept files a night (25). Its scan for new IDs resumes from `source_state scan_top`,
  not the highest ID on record, so files added by a folder listing or a post don't hide the ones between.

## Police activity page (/police, More menu)

- Source `police-logs` (`adapters/police_logs.py`, runs after `documents`) downloads the log PDFs the document catalog lists
  into `DATA_DIR/police-logs/` and parses them by rules (`worker/towndigest/police.py`, no AI) into `police_calls` /
  `police_log_files` (migration 0056). **Never store names, home addresses or the log's location codes**, and don't turn
  the logs into `documents` rows (search and AI steps would read the names). Bump `PARSER_VERSION` to re-read every file.
- The public log is only part of dispatch (about 12,500 of 22,303 entries for 2025), and records written citations and
  written warnings as one action, so don't present a "ticket rate". Locations are a corner or a street name only.
- Web: `web/src/app/police/page.tsx`, `components/police-dashboard.tsx` / `police-map.tsx` (client; filtering in
  `lib/police-shared.ts`), `lib/police.ts`. Street map: `python -m towndigest.police --streets` (OpenStreetMap, one
  request) writes `web/content/police/streets.json`. Yearly department totals are hand-kept and cited in
  `web/content/police/annual.json`; add a year with each annual report.
- The map has its own type buttons, and `components/police-events.tsx` lists the calls behind it (sort, search, filter,
  link to the log page). Rows carry no names; well-being and missing-person calls are in neither. A corner is one place
  whichever street the log names first (`cornerKey`).

## Town assets page (/assets, More → Money)

- Buildings, land, vehicles and equipment by department, one cited row each: `towns/southborough-ma/assets.yaml` ->
  `cd worker && .venv/bin/python -m towndigest.assets` (writes `web/content/assets/assets.json`; `--check` only validates).
  Numbers the list sorts by have their own field: `year`, `sqft`, `acres`, `cost` (new, from the insurance schedule), `assessed` (must be
  printed in one of the row's own facts). `owner: state|offered|unconfirmed` keeps a place out of the acreage; `na: [sqft]` says a blank is not a gap;
  `page: {href, label}` links a row to its own page. No row ships without a cite.
- Map: `python -m towndigest.assets --map` asks MassGIS for the town's own parcels (about 20 s) and writes `web/content/assets/parcels.json`.
  A row claims a parcel by `parcel:` or its MassGIS link. Parcels no row claims show as "no stated use here".
- Page ([docs/assets-design.md](docs/assets-design.md)): figures, map, what's being decided and deeper pages, then the one list
  (`components/asset-list.tsx`: search, sort, `?kind=&q=&dept=&missing=1#list`, `#<asset id>` opens a row), then chapters. Link to an asset by its
  id, don't list it twice. Gaps: `expects` kinds with nothing listed, `gaps:` entries, blank fields and unclaimed parcels, all under
  `#missing`; a signed-in editor also gets the list of blanks to fill. A new page about some assets goes in `DEEPER` (`app/assets/page.tsx`).

**Parks, fields and trails** (`/assets/parks`; [docs/assets-design.md](docs/assets-design.md)): the same land rows, for a resident. `offers: [playground, walk, ...]` on a
row is what is there now, never what is planned (`OFFERS` in `assets.py` and `lib/assets-shared.ts`, keep in step; the build rejects a tag the row's own text
doesn't support); `access: closed` = no public access. `components/park-finder.tsx`: `?do=` and `?near=<street>` drive the map and list together. "What's changing" is every fact
naming a month in the past year, so write the month into a dated fact ("In December 2026 ...").

## Town golf course page (/assets/golf, linked from Town assets)

- Hand-kept, cited: `towns/southborough-ma/golf.yaml` -> `cd worker && .venv/bin/python -m towndigest.golf` (writes
  `web/content/golf/golf.json`; with `DATABASE_URL` every dollar figure must be printed on its cited page or meeting).
  Update it after each Golf Committee season report, revolving fund update, irrigation step and management contract step.
  The town's share is worked out from the 12% / 20% formula (`townShare` in `web/src/lib/golf.ts`); change it with the new
  contract. The signed 2021 agreement and bid papers are cited by their public records portal
  address (not imported, so their figures aren't machine-checked); the company's statements are not in the record yet (listed on the page).
- Page: chapters like `/assets` (docs/assets-design.md, "Golf course page"). Fields the pictures read: `fund.now`, `irrigation.funding`, `operator.years` / `pays`,
  `usd` + `source` on `money_in_the_course`, `key: true` for the short timeline. Some answer sentences in `page.tsx` are hand-written: check them when the
  irrigation or contract moves. Photo: `scripts/research/golf_aerial.py` (federal NAIP summer photo, public domain, cropped to `aerial.bounds`; colors enhanced
  and everything outside the parcel blurred, which the caption says; the outline, labels, holes and markers use the same bounds).
- Course map (`components/course-map.tsx`): `scorecard.holes` in golf.yaml (par, yards by tee, difficulty, tee-bend-green line, cited notes per hole) and
  `aerial.greens` / `fairways` / `bunkers` / `trees`, traced on the photo. After changing a tracing or the bounds, run the script again. When a tee
  or green moves, change the hole's line and yards, and add a note; `tests/test_golf.py` checks the card's totals and each line's length.

## Town history page (/history, More → Records)

Hand-kept, cited: `towns/southborough-ma/history.yaml` -> `cd worker && .venv/bin/python -m towndigest.town_history` (writes
`web/content/history/history.json`; with `DATABASE_URL`, document and meeting cites must print the entry's year and dollar
figures; web pages are not checked, so read them first). `big: true` = a turning point shown at the top. The main source is
the town's 2000 narrative history (Document Center 1308; its PDF page numbers are the printed ones). Keep disagreements
between sources under `disputes`, gaps under `missing`. After a 2027 anniversary event changes, update `anniversary`.

## Town staff (/departments/staff)

`towns/southborough-ma/staff.yaml` → `cd worker && .venv/bin/python -m towndigest.staff` (writes `web/content/government/staff.json`;
`--check` validates). Names, titles and departments from the town's 2025 employee list (records request 26-287). **Never add pay.**
Casual, seasonal and student jobs and the senior tax work-off program are counts only. Shown on department pages ("Who works here")
and `/departments/staff`. Replace it from a newer release, not by hand-editing from memory.

## School newsletters and each school's Five

- The `school-news` source (`adapters/smartsite_feed.py`, type `smartsite_feed`) reads the posts each school marks public
  on its ParentSquare Smart Site (`<school>.nsboro.k12.ma.us` and the district site): the weekly principal's newsletters
  and the Superintendent's "NSboro News", stored as documents of kind `school_post` (`meta.school`, `meta.links`,
  `meta.parentsquare_url`). Home pages list only the latest ~4 posts, so history builds from the first run. Click-tracker
  links are dropped. Posts are not indexed for search (`sweep.chunk_documents` skips them: snippets would show students'
  names) and never become topic evidence, so they don't move the town ranking. The reader shows a post only as the
  quoted passage with names masked (`meta.republish = false`, `meta.mask_names`, `excerptFor` in `highlight.tsx`).
- Summaries: `towndigest school-posts --town X --export DIR` → one `town-reader` (Haiku) agent per few posts writes
  `post-out-<doc>.json` and runs `school-posts --validate` (quotes in the post, figures in quotes, dates near the post date,
  known schools / links / topic ids, and **no student names**: `student_names()` lists the names to leave out) →
  spot-check → `school-posts --import`. Stored in `school_post_cards` / `school_post_items` (migration 0034).
- The Five: `school-posts --five` (and enrich step `school-five`, in `ENRICH_NIGHTLY_STEPS`) applies fixed slot rules
  (`pick_five`: do this, coming up, being decided from a school topic's `next_deadline`, went well, being worked on;
  items under 14 days old, no reminders, no committee notices, repeats shown once) into `school_fives` per Monday.
  Shown on `/schools` (`SchoolWeek`: pick a school, "Yours" first), `/schools/<id>` and `/schools/algonquin` (`OneSchoolWeek`), all in
  `components/school-five.tsx`; Research adds a "From the newsletters" fold: why each line is there and every item of the last 75 days. Lines link to `/documents/<id>?q=<quote>`, which marks the
  quote. For these posts the reader is its own page (`app/documents/[id]/post.tsx`): 1 our summary line, 2 the passage, 3 the original,
  with a small drawing of where the passage sits. Links to an original go through `originalOf` (`web/src/lib/original.ts`): a web page opens
  at the words (`#:~:text=`), a PDF at its page. The school sites refuse to load in a frame, so "Open in a side window" uses a real
  window (`components/original-link.tsx`). Design: [docs/school-updates-design.md](docs/school-updates-design.md).
- "My schools" on `/schools`: a family picks schools (cookie `myschools`, no account; `getMySchools` / `FOLLOWABLE_SCHOOLS`
  in `web/src/lib/view.ts`, picker `components/my-schools.tsx`) and gets "Your Five": their Fives merged by `mergeFives`
  (`web/src/lib/school-news.ts`: a shared line shows once with every school it applies to, schools take turns, at most 7).
  RSS of each school's Five: `/schools/feed/<school>` (one entry per week; absolute links from `WEB_URL`).

## Admin sign-in and editor curation

- `/admin` needs a signed-in editor: `towndigest editors add --email X --name "Y"` (in Docker:
  `docker compose exec worker towndigest editors add ...`), and `ADMIN_SESSION_SECRET` (32+ chars) in `.env`.
  Every admin server action must start with `actionEditor()` (`web/src/lib/auth.ts`); server actions can be called from
  any page, so the route guard (`web/src/proxy.ts`, which confirms the editor in the database) is not enough.
- Editors hide or remove key numbers, timeline entries and evidence on a topic page (`?edit=1`). Decisions live in
  `curations`, never in `topics.data`, and every AI pass reads them (`worker/towndigest/curation.py`; web twin
  `web/src/lib/curation.ts`, keep in step).
- Editors also add summaries, notes, key numbers and timeline events (`editor_content`, `worker/towndigest/editor_content.py`):
  each figure is checked against the page it cites, and the topic writer gets them as EDITOR ADDITIONS. Design and
  later steps (visuals, schools/money placement, corrections, MCP tools):
  [docs/admin-curation-design.md](docs/admin-curation-design.md).
- "What to read" shelf on topic pages (`web/src/lib/reading.ts`, `getKeyDocuments`): the 3-5 whole documents worth opening
  (Research: 10, with pages and a "why" line), one row per document from the topic's accepted evidence, ranked by rules (type
  weight + high value + "about" passages + passage count + recency; no AI). Editors pin (first, in pin order, "Editor's pick")
  or hide a document with `CurateMenu`; stored as `curations` target_kind `document` (target_key = document id) with action
  `pin` or `hide` (never `remove`), MCP `curate` takes `document_id`; `worker/towndigest/curation.documents()` / `curationIndex`
  in `web/src/lib/curation.ts` read them. Migration 0039 widens the two CHECKs. In Simple it replaces "In the town's documents".
- Editors pick slides from a stored PDF (kind `slides`): `worker/towndigest/page_images.py` gets the PDF (kept copy, else one
  polite download, Drive links included) and stores the picked pages as JPEGs in `page_images`, served by
  `/api/page-image/<doc>/<page>`. Summaries, notes and slides with `also_on` (`page:schools`, `page:budget`) also show on
  /schools and /budget (`EditorPlaced`). Chart blocks (kind `chart`: bars, before/after, line) come from pasted rows,
  every value printed on a cited page; drawn by `web/src/components/editor-chart.tsx`. Uploaded graphics (kind `image`,
  `worker/towndigest/uploads.py`): PNG/JPEG/WebP by header, 5 MB, no SVG, alt text + caption + credit required, stored in
  `uploads` and served by `/api/upload/<id>`.
- Editors correct the AI's reading of a source everywhere it is used (`worker/towndigest/corrections.py`): a meeting
  summary item (correct a phrase or figure, or remove the item) or a deadline under What's next (correct only, migration 0072) on `/meetings/<id>?edit=1`, or what a document card says
  about a page on `/documents/<id>?page=N&edit=1`. The AI's own version is kept in `summary_ai` / `card_ai` and the
  corrected one written to `summary` / `card`, so every reader sees it; `store_summary` / `store_card` re-apply
  corrections after each AI rewrite, and ones that no longer fit go to `needs_review` (Admin → Corrections). Lists of summary
  items must skip `it->'editor_removed'`. Rebuild the worker and web images, and run `towndigest migrate` (0029-0032).

## Backup, restore and moving to another site

- `scripts/backup.sh -o DIR` writes a compressed `pg_dump` (checked with `pg_restore -l`) plus an rsync mirror of the data folder
  (`--db-only` when the files live on a share you back up anyway, `--to user@host:/path` to copy it on, `--pause` to stop
  worker+ocr meanwhile, `--keep N` dumps). `scripts/restore.sh DIR` replaces the database and files, runs `towndigest migrate`
  in a one-off container, and starts the stack again (`--into-db NAME` = safe trial into a scratch database, `--db-only`).
- Both find the stack by its Docker Compose labels (`--project NAME` if there are several), so they work the same for plain
  `docker compose`, Dockhand or Portainer: no compose file or `.env` needed. Run them on the Docker host. They warn when the
  stack has writable mounts other than `/data` and the database folder (state the backup would miss).
- Secrets (`.env` / Dockhand variables) are not in the backup; set them again on the new site (`POSTGRES_PASSWORD`,
  `ADMIN_SESSION_SECRET`, `WORKER_API_TOKEN`, `WEB_URL`, `MCP_*`).
- Two copies (e.g. laptop + Docker host): only the system of record (Admin → Schedule) runs timed jobs; a restore
  carries that choice, so the copy stays quiet until you pick it.
- Moving: deploy the stack on the new host (database folder `PGDATA_DIR`, files folder `HOST_DATA_DIR`), `touch <files>/.mounted`,
  then `scripts/restore.sh <backup> --db-only` (add files with rsync, or drop `--db-only`). Editors, curations, uploads and
  slide images are in the database. Keep one site as the master after cutover; don't sync both ways.
- Network-share guard: the scripts refuse to copy files unless `<data folder>/.mounted` exists (`--no-guard` skips it), and with
  `REQUIRE_DATA_MARKER=1` the worker, ocr and mcp services refuse to start without it (`cli.py`), so an unmounted share can't
  look like an empty data folder. Create the marker once on the share; it is carried in backups.
- Build sources: `WORKER_CONTEXT` / `WEB_CONTEXT` (unset = this checkout; Dockhand clones the repo, so leave them unset there; a
  GitHub URL context also works). `towns/` and `db/migrations/` are baked into the worker image.
- Run `scripts/backup.sh --db-only` nightly from cron on the production host. Document paths in the DB are relative to the data folder.

## Collection runs (admin page)

- Admin pages and their groups are listed once, in `web/src/lib/admin-nav.ts` (sidebar, phone menu, ⌘K quick find). Overview is an inbox of what
  waits for an editor (`web/src/lib/admin-attention.ts`, also the sidebar counts); a review queue leads to the next one (`NextUp`). Add new
  admin work as a `Task` there, a new page to `ADMIN_NAV`, and use `AdminHeader` + `FilterList` (search, filters, paging) on it.
  Runs start on `/admin/run` (run now, custom runs, enrichment steps); `/admin/collection` lists the sources and files too large to
  download. Design: [docs/admin-design.md](docs/admin-design.md).
- Timed jobs (Admin → Schedule, `/admin/schedule`; `worker/towndigest/schedules.py`, `web/src/lib/schedules.ts`): a list of named
  schedules, as many as wanted, each a collection (all or chosen sources), an enrichment (chosen steps) or a digest. Each: on/off, a time and
  days, a cron, or right after another schedule, and a one-time "next run at" that replaces the regular times until it. Runs never overlap: one
  that comes due during another waits its turn (`scheduler.py`; the line is in memory), schedules that follow the same one run in list order,
  and nothing follows a failed collection. The old three-job shape is converted on read (`from_jobs`; web twin `lib/schedule-shape.ts`). Stored as `app_settings` key `schedules` (defaults: the town yaml `schedule:` and `ENRICH_NIGHTLY_STEPS`
  until saved); the scheduler rereads it every 30 s. Saves go through the worker (`GET/POST /schedules`), which checks them.
  A saved step the worker doesn't know is kept, not run, and warned about (schedule page, admin Overview, a notice on the run).
  CLI: `towndigest schedule --town X [--runs-on NAME|'*'] [--pause|--resume]`.
- System of record: each worker has a name (`INSTANCE_NAME`, else the host name); `runs_on` = `*` (every instance) or one
  name, and only that instance runs timed jobs. It lives in the database, so a copy restored from the master's backup
  stays quiet. After moving to a new host, set `INSTANCE_NAME` there and `towndigest schedule --runs-on <name>`.
  `SCHEDULER=off` stops a worker's timed jobs whatever the database says. Run now and custom runs work everywhere.
- Custom run = chosen sources over exactly the chosen dates: the admin form, or
  `towndigest run --town X --sources agendacenter,youtube --since 2026-01-01 --until 2026-03-31`.
  Only the Agenda Center, YouTube and Drive folder sources use the dates; the rest check their whole page every time.
- Runs write live progress to `runs.progress` and stop when `runs.stop_requested` is set (Stop button, `POST /run/stop`).
- A "minutes" file that is only a notice is stored as document kind `notice` by rule (`worker/towndigest/notices.py`),
  so it never counts as minutes: the Town Clerk's overdue-minutes email, or a notice of no meeting (cancellation form,
  "no quorum" email, agenda stamped CANCELLED / NO QUORUM). The second sort sets `meta.no_meeting` and the meeting is
  canceled (kept that way by `db.upsert_meeting`) unless it has a transcript. The Agenda Center asks for a notice's
  link again in case real minutes replace it. Stored ones: `python -m towndigest.notices [--apply]`.
- Notices (`errors[].level = "notice"`) are things the worker handles on its own: a file over `max_pdf_mb` (noted once in
  `source_state too_large:<key>`, not retried until the limit is raised) and the shared YouTube cool-down
  (`source_state _youtube/rate_limited`; see "YouTube: queue and pacing"). They don't make a run partial or send an alert.
- Zoom details (link, webinar ID, passcode) come from the `zoom` source (the town's Virtual Meetings page) and are stored on
  the meeting as `source_refs.zoom`; the meeting page and list show them for upcoming, non-canceled meetings.
- Board rosters come from the `board_roster` source (the Select Board page): current members, chair and emails go in
  `board_members` and refresh with the daily run. The government pages name that chair instead of the annual-report one
  (`getRosters` in `web/src/lib/government.ts`, keyed by board slug = department id). A chair change shows as a run notice;
  people who drop off the page stay on record with `current = false`. To cover another board, add a `board_roster`
  source to the town yaml.
- Who serves on every board and committee comes from the `roster_pdf` source (the Town Clerk's "Board and Committee Members"
  PDF, parsed from `pdftotext -layout`): members, roles, term ends and vacant seats go in `roster_snapshots` / `roster_entries`
  (one snapshot per change of the PDF), shown on `/who-serves` (Boards → People and seats). The Select Board page roster above still wins for the
  current chair. The annual report's Town Officers page (page 12) is the cross-check.
- Request pacing to a host is shared by every client in the worker process, so a catalog run beside the daily run
  still keeps the site's 3-second pace.

## Visual language (web UI guardrails)

Every new or changed page follows [docs/visual-language.md](docs/visual-language.md). In short:

- Icon + word, never an icon alone (dense rows: icon-only with a `Help` tooltip and `aria-label`). One icon per item, at the
  start of the row.
- One meaning per color, site-wide, and every status color also has a glyph or word. Status colors come from
  `STATUS` in `web/src/lib/visual.ts` via `StatusPill` / `Legend`; don't hand-pick `bg-red-50`-style classes for status.
- Identity (board, topic area, document type) gets an icon and at most a pale tint; status gets a status color. Money is
  ink + `$` glyph, not green (green = done).
- Boards and departments: `BodyIcon` / `BodyName` (slug → Lucide icon in `visual.ts`; add new boards there, a test checks).
  Topic areas: `AreaChip` (icon and tint from `topic_areas.yaml`). Who sits on a board: `BoardSeats` (by slug or name) or
  `SeatGrid` (`names` where there is room), `MemberCards` for a full list, all from components/seats.tsx: round initials, chair solid
  and first, open seats dashed and last, one contact card on hover/tap. Data: `getRoster` only, which drops non-town emails.
  Who decides: `BodyChain`. Meeting attachments: `AttachmentIcons` + `AttachmentLegend`. Votes: `VoteDots`.
  Document types: `docTypeIcon`. Section headings with an icon: `IconHeading`.
  Departments and their groups: `web/src/lib/org.ts`.
- Tooltips explain but never carry what you need to read the page; use `Help` / `Term` (popover, opens on tap).
- Amounts as small shapes (bars, seat rows, vote dots) with the number beside them. No stock photos; pictures from the record go through review (§18).

## YouTube: queue and pacing

A listing saves every video it finds (`source_state yt:<id>`, `queued`); the scheduler's `queue` run takes up to 6 every 20
minutes, only on the system of record and not during a pause. `worker/towndigest/youtube_queue.py` holds the order, pause and
pace (no network); `adapters/youtube_channel.py` asks. Every answer is a row in `youtube_log` (migration 0060). **Admin →
YouTube** (`/admin/youtube`, worker GET/POST `/youtube`) shows and changes all of it.

- Pause: a bot check, or a caption 429 on two different videos in a row: 2, 4, 8, 12 h. The next batch is one video (never
  the one that tripped it first), doubling per clean batch; a full clean batch clears the count. A 429 on one video sets only
  that video aside for a day (some always answer 429).
- A deep listing (over 120 per tab) only fills the queue, and its dates aren't listed deep again for 7 days: both bot checks on
  2026-12-22 came right after listings of 700-1,400 videos. One process asks at a time (Postgres advisory lock).
- `mac-transcribe` audio downloads and a second copy of the site share the network's allowance.
- No cookies, proxies or PO tokens. Don't raise the pace without a week of runs with no pause.

## Security and deployment rules

- The web container gets only the settings listed under `web:` in `docker-compose.yml`, never all of `.env`. A new
  `process.env.X` in `web/src` must be added there, or it is empty in production.
- Security headers and the content policy are in `web/next.config.ts`. A page that loads anything from another host (script, picture,
  frame, fetch) must have that host added to `CSP`, or the browser blocks it.
- Ids from an address go through `dbId` (`web/src/lib/db.ts`). SQL values are always `$1` parameters. `/api/health` is the web health check.
- School newsletters: the reader shows a passage only when `?q=` is a quote one of our own summary lines uses (`app/documents/[id]/post.tsx`).
- The worker API checks the token once for every address but `/health` (`_authorized` in `api.py`; `tests/test_api_auth.py`).
- `worker/constraints.txt` pins the worker's Python packages (not yt-dlp); its first lines say how to refresh it.
- Going public: put an HTTPS reverse proxy in front, set `WEB_URL=https://...` (that makes the sign-in cookie HTTPS-only) and leave `WEB_BIND`
  at `127.0.0.1`. Publish only port 3000; the worker (8077), Postgres (5433) and MCP (8078) stay private.

## Working notes

- The town site needs a 3-second request pace (`PoliteClient`). Don't burst it.
- The worker and web images bake in the code. After changing worker or web code, the containers stay stale until rebuilt.
  Rebuilding the worker ends a catalog run in progress. Rebuild the `ocr` service alone with `--no-deps`, or compose
  restarts the worker too.
- Tests: `cd worker && .venv/bin/python -m pytest -q`. The database tests need `DATABASE_URL` pointing at `localhost:5433`.
