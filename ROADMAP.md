# Roadmap

Where the project stands and what is left. Not a commitment list. Cleaned up and checked against the code, git history and
database on 2026-12-20. How things work today lives in [CLAUDE.md](CLAUDE.md) and `docs/`; this file tracks status, open
work and ideas.

**How to use it**
- New idea → one line in [Inbox](#inbox). No need to justify it yet.
- Worth thinking through → its own section: **Idea · Why · Challenges · Proposal · Open questions · Next steps**.
- Status tags: `idea` → `shaping` → `ready` → `building` → `shipped` / `parked`.
- Section numbers are linked from CLAUDE.md and the design docs (§12, §14 and others). Don't renumber; retire a section by marking it `shipped`.

| # | Item | Status |
|---|---|---|
| 1 | [Audiences: one site, several ways in](#1-audiences-one-site-several-ways-in) | `building`: modes, Five, catch-me-up shipped; household impact, "What can I do?", lenses, following open |
| 2 | [Town knowledge base: ingest everything, connect the dots](#2-town-knowledge-base-ingest-everything-connect-the-dots) | `building`: phases 0-2 and 4 done; plans → goals, alignment, Ask open |
| 3 | [Text from scanned documents](#3-text-from-scanned-documents-as-a-service) | `shipped` (API vision tier parked) |
| 4 | [MCP server](#4-mcp-server-let-claude-work-on-the-town-data-directly) | `shipped` 2026-12-09, editor tools 2026-12-11 |
| 5 | [Refresh process, topics admin, ranking](docs/enrichment-design.md) | `shipped` 2026-12-09 |
| 6 | [Visual language](#6-visual-language-icons-colors-and-badges-that-read-at-a-glance) | `shipped` 2026-12-09; guardrails in [docs/visual-language.md](docs/visual-language.md) |
| 7 | [Schools money and the December refresh](#7-schools-money-and-the-december-2026-refresh) | `building`: data work done; schools step 5 open |
| 8 | [Editor curation](docs/admin-curation-design.md) | `shipped` 2026-12-11; two small follow-ups in §9 |
| 9 | [What's next: everything left, in order](#9-whats-next-everything-left-in-order) | `ready`, rewritten 2026-12-20 |
| 10 | [School newsletters and each school's Five](docs/school-updates-design.md) | `building`: collector, Fives, My schools, RSS shipped; /schools/updates and monthly focus open |
| 11 | [Visit analytics](#11-visit-analytics-what-residents-look-at-what-nobody-sees) | `idea` (only topic views are counted) |
| 12 | [Under the radar](#12-under-the-radar-what-matters-but-isnt-getting-attention) | `building`: steps 1-4 shipped; step 5 waits on §11 |
| 13 | [Speakers in enhanced transcripts](#13-speakers-in-enhanced-transcripts-whats-left) | `building`: names and roles shipped; items left |
| 14 | [Town Meeting article by article](#14-town-meeting-article-by-article) | `building`: steps 1-3, money, elections, How the town votes and What moved the tax bill shipped; Pass T and follow-the-boards open |
| 15 | [Comments and context from editors](#15-comments-and-context-adding-and-reconciling) | `idea`, from Inbox 2026-12-20 |
| 16 | [Simple mode: less noise, tidier Topics page](#16-simple-mode-less-noise-tidier-topics-page) | `built` 2026-12-20 |
| 17 | [Meeting summaries by section](#17-meeting-summaries-by-section) | `building`: "The discussion" per item built 2026-12-20 (§20's discussion notes) |
| 18 | [Headlines](#18-headlines-a-newspaper-view-of-meetings) | `shipped` 2026-12-17 (from Inbox) |
| 19 | [The Five's "most important number"](#19-the-fives-most-important-number-not-the-biggest) | `built` 2026-12-20 (pin built; data gaps open) |
| 20 | [Topic pages that tell the story](#20-topic-pages-that-tell-the-story) | `building`: reorder, discussion notes and story pass built 2026-12-20 (FY28 written); other topics and a nightly step next; [docs/topic-story-design.md](docs/topic-story-design.md) |
| 22 | [What residents are saying (community pulse)](#22-what-residents-are-saying-community-pulse) | `parked` 2026-12-23: comment volume too low to collect; blog labeling fix built; [docs/community-pulse-design.md](docs/community-pulse-design.md) |

---

## 1. Audiences: one site, several ways in

`building` · opened 2026-12-05

### Idea

One site that works for a newcomer ("tell me why I should care"), a follower ("what's going on, what matters, is the town
making progress") and a deep diver ("give me everything"), always tied to what residents care about most: what's in front
of the town, how to help, and how decisions hit taxes and daily life now and later.

### Decisions (2026-12-08, still in force)

- **Two modes, not three:** Simple and Research, switched in the header (cookie `view`). One page, more open as you go
  down; never separate sites. (The earlier `start | follow | deep` idea was dropped.)
- **Topics are the hub.** Menu now: Topics · Headlines · Calendar · Schools · Reference.
- **"The Southborough Five"** on Home: top five by the balanced priority score (`web/src/lib/priority.ts`; `worker/towndigest/rank.py`
  stays in step).
- Challenges that still apply: depth × interests are two separate dials; never make people pick a persona; influence
  ("who's driving it") is the riskiest feature, so describe public-record actions only and never motives; strategy tracking
  needs written goals to measure against; "how it affects me" is shared plumbing, not a persona feature.

### Done

Simple / Research modes; the Five; topic pages with catch-me-up, status strip, decision path (roadmaps for 56 of 104
topics, the rest fall back to votes and next steps), risks and open questions; glossary tap-for-definition terms (`Rich`,
`Help`); `/government` department histories with "did it do what it said" (13 annual reports); `/who-serves`; `/involved`;
Money page with the average bill; sentence-level source links on topic pages.

### Still open

1. **Household impact everywhere.** One helper that turns an amount and type (override / exclusion / capital / grant) into $ a
   year on the average single-family bill and for how many years, shown next to every figure that carries a `tax_impact`.
   Today only the Money page has a bill calculation.
2. **"What can I do?"** on anything still open: comment by a date, attend a meeting, contact a board, apply for a seat.
   Topic pages have the next step but not this block.
3. **Interest lenses on Home:** Taxes and household cost · Schools · Land, housing and development · Getting involved.
4. **Following:** follow a topic, board or lens and get it in the weekly digest or ntfy. Needs a decision (open question 4).
5. **Summary schema additions** (`why_it_matters_to_residents`, a Simple-level one-liner per item, `what_you_can_do` on topics).
   Bumping `PROMPT_VERSION` re-summarizes everything, so add fields the way `news_headline` was added (new summaries
   write them, a nightly step fills the rest). See §17.
6. **Influence** and **strategy tracking:** scope each as its own item once questions 2 and 3 are answered. Influence of boards: explored 2026-12-24, tracing trials 71% then 89% right (bar: 90%), kept for an offline report, [docs/board-impact-design.md](docs/board-impact-design.md).
7. A published **neutrality / methodology** page (recommended).

### Open questions for you
1. Is the long-term audience residents generally, or people already curious about government?
2. How far should "who's influencing" go: public-record actions only, or also patterns (most frequent commenters on housing)?
3. Which plan should "strategy vs progress" start from?
4. Should people be able to follow things and get updates, or stay read-only for now?
5. Once public, is neutrality a written rule (a methodology page)? I'd say yes.

---

## 2. Town knowledge base: ingest everything, connect the dots

`building` · opened 2026-12-07

### Idea

Take in everything the town publishes, then build an AI layer that answers: how does the government work, what is the town
trying to do, what is it spending time on, why it matters, is it moving the needle. Build the structure first and the chat
second: a graph where every link carries evidence, with the model writing on top of it.

### Approach (unchanged): catalog → triage → read → understand → connect

```
1 CATALOG    list every file (ID, title, URL)                               cheap, no downloads
2 TRIAGE     classify by title: type, body, year, keep/skip                 rules + Haiku in batches
3 READ       download kept files, OCR scans, dedupe                         read queue + ocr workers
4 UNDERSTAND one document card per part: who, when, numbers, commitments    small model, cached by hash
5 CONNECT    topics, mentions, dossiers, goals, alignment; every link cited strong model, editor approves
```

Rules that keep it trustworthy: every AI claim carries its source (document + page, or transcript time); raw facts come from
structured fields; "the record says" is kept apart from labeled analysis; the model proposes, an editor approves, and
approved links are stored. Polite 3-second pace on the town's site, always.

### Where it stands (2026-12-20)

| Phase | Status |
|---|---|
| 0. Use what we have | **done.** 195 meeting summaries (all with headlines) for 382 non-canceled meetings; the rest have no minutes, transcript or agenda text |
| 1. Catalog | **done.** `doc_catalog` has 4,212 rows (last ~5 years); 1,503 read; 9 titles still wait for triage |
| 2. Annual reports | **done.** All 13 (2013-2025) carded; department histories on `/government` |
| 3. Plans → goals | **open.** Master Plan, Housing Production Plan, OSRP, Hazard Mitigation, Climate Action are not yet drafted into goals |
| 4. Graph + dossiers | **done in practice.** 551 document cards on 254 documents; 104 topics, 94 with sentence-level sources; 56 with decision roadmaps; review queue empty (172 approved, 123 rejected proposals). The generic `entities` / `edges` tables were **not** built: topics, mentions, boards and (later) a `people` table (§13) cover it |
| 5. Alignment + Ask | **open** (see §9 C) |

Corrections to older notes: batches 0-56 of cards and the topic-page rewrite are no longer pending (see §9 A); the 5,000-file
catalog is limited to IDs above 1500 (`min_id`); lowering it goes further back.

### Still open

- **Plans → goals** (needs you to pick which plans count and how they sit beside the Select Board's yearly goals).
- **Pass E, alignment report:** coverage per goal, stalled goals, off-plan work, promises kept, outcome rubric (safe ·
  sustainable · well-run · schools and services · livable). No single score.
- **Pass F, `/ask`:** question → hybrid search → answer with citations, on the MCP read tools. Needs a decision on public
  access and cost limits.
- Document cards: an API provider path for the nightly run, joining a section split across two parts, a reader-facing
  card view (editors see it per page today).
- Police logs, permits and inspections as statistics feeds: decide in or parked.

### Open questions for you
1. The five-part outcome rubric: right set, and publish it on a methodology page?
2. Police logs, permits and inspections: in scope or parked?
3. Public `/ask`, or only for you through MCP?

---

## 3. Text from scanned documents, as a service

`shipped` 2026-12-08

`extract_pdf()` ([textutil.py](worker/towndigest/textutil.py)): text layer, then poppler + Tesseract per page with rotation,
recording `text_method`, `ocr_pages`, `ocr_confidence`, `low_confidence_pages`, `unreadable` in `documents.meta`. CLI
`towndigest extract <file|url>`, `--missing`, `--doc ID`. Scans are labeled in summaries and show a "scan" badge. Pages under
80% confidence keep images for the `town-reader` (Haiku) agent to check (tier 3, the Claude Desktop way). Storage policy:
text only for ordinary documents; must-read documents keep the original PDF and every scanned page. Reading runs through a
queue (`ocr_jobs`, `ocr` service, `--scale ocr=N`).

**Parked:** tier 3 through an API vision model in the worker; `ocrmypdf` searchable PDFs.
**Known gap:** `--missing` finds short or flagged documents; a long typed PDF with a scanned attachment needs `--doc ID`.

---

## 4. MCP server: let Claude work on the town data directly

`shipped` 2026-12-09 (stdio and HTTP with bearer tokens); editor tools 2026-12-11

`.mcp.json` registers `mytown` (`towndigest mcp --town southborough-ma`): read tools (topics, search, meetings, documents,
goals, decisions, money, gaps) and admin tools (topics, refresh hand-off, curation). `--read-only` drops the admin tools. Design:
[docs/enrichment-design.md](docs/enrichment-design.md) §5 and §10.

**Open:** a remote, read-only public endpoint (tied to §2 `/ask`); uploading pictures through MCP; an `attention` read tool
(after §11).

---

## 6. Visual language: icons, colors and badges that read at a glance

`shipped` 2026-12-09 (all five phases). Rules for every new page: [docs/visual-language.md](docs/visual-language.md), summarized in
CLAUDE.md. Open question recorded there: warmer icon set than Lucide; Simple and Research look the same.

---

## 7. Schools money and the December 2026 refresh

`building`

**Done (checked 2026-12-20):** schools steps 1-4 (plan layer, monthly expenditure reports, a page per K-8 school, the FY28
proposal page); Algonquin page; DESE and CTHRU state data; the Dec 9 School Committee re-summarization; all meetings with
minutes or a transcript summarized; document cards for the short high-value documents (batches 0-56, imported: 551 cards);
the proposed topic ids reconciled (review queue empty); migrations through 0046 exist (confirm `towndigest migrate` has run and the images are rebuilt after each code change).

**Still to do**
1. **Schools step 5:** strategy → investment → results for the district and each school (MCAS and rankings by school,
   Algonquin FY28 recommended budget). Update `schools.yaml` after each School Committee budget presentation (`schools --pending`).
2. **Source conflicts to settle before a topic page states a figure:** FY22 audit OPEB contribution ($5,075,423 required vs
   $1,854,815 paid); 2026 warrant Art. 13 road totals ($22,255,000 / $22,225,000 / $25,000,000); SHI homes lost at 120 Turnpike
   (15 vs 60); FY25 budget brief free cash ($1,602,386 vs $2,339,466). Check each is resolved in the stored pages; the open ones
   are yours to decide.
3. **Catalog fixes from December, unchecked:** doc 362 is the state finance glossary, not a budget; doc 204 "2024 ATM Warrant" is the April 7, 2025 warrant; docs 176/177, 197/198, 236/237 are duplicates; doc 312 has a broken 65 MB text layer; doc 281 "2017 Annual Report" is the MS4 permit report. Confirm each is fixed in `doc_catalog`.
4. **Longer high-value documents** (5+ parts, `cards/later/`, ~390 parts): when the usage budget allows. Ask before running (see
   the AI work budget in CLAUDE.md).
5. About 60 meetings flagged only because an agenda was re-fetched: skip; they already have minutes or a transcript.

---

## 9. What's next: everything left, in order

_Rewritten 2026-12-20 after checking each item against the code and database._

### A. Keep it running and finish the loose ends
1. **Ten topics still lack sentence sources** (the rewrite imported 94 of 104): public-safety-staffing,
   department-accomplishments-2026, algonquin-building-capital, elementary-facilities-plan, fayville-park-improvements,
   student-cell-phone-policy, school-hate-and-bias-incidents, algonquin-athletics, 22-turnpike-road, school-calendar (check
   `topics.data` for the full list). Run them through the dossier pass (`topics export --dossier`, `town-writer`). Two
   agents at a time; BRIEF.md in `data/southborough-ma/work/2026-12-13-topic-sources/`.
2. **Nightly runs and provider failures.** Failover across several AI accounts, truncation retries and live run logging were
   built 2026-12-18. Confirm a night of runs finishes after the Gemini 503s (Admin → Run history) and close it out.
3. **Nine catalog titles** wait for triage (`towndigest catalog --export`, `town-triage`).
4. **Curation follow-ups (small):** a unit test for the key-number label refresh after a correction
   (`corrections._refresh_sources`; not in `worker/tests` yet); uploading pictures through the MCP tools.
5. **Back up:** run `scripts/backup.sh --db-only` nightly on the production host (CLAUDE.md, Backup).
6. **Roadmaps for the other 48 topics** (decision path stays loosely related until each has a written one).

### B. Make topic and document pages more reliable
7. Document cards: API provider path for nightly cards, merging a department section split across two parts, a reader-facing card view.
8. Longer high-value documents (see §7).

### C. Goals and strategy (§2 phases 3 and 5)
9. ~~Per-goal running summary~~ and 10. ~~Plans → goals~~: dropped 2026-12-24 with the goals page (nearly every topic matched a goal).
11. **Schools step 5** (§7).
12. **Alignment report** (Pass E), monthly.
13. **`/ask`** (Pass F) once access and cost limits are decided.

### D. Audiences and reader experience
14. Household tax impact, "What can I do?", interest lenses, following (§1).
15. **Simple mode declutter and the Topics page** (§16), **the Five's number** (§19), **meeting summaries by section** (§17), **comments** (§15).
16. Visit analytics (§11), then feed attention into Under the radar (§12 step 5).

### E. Waiting on you
- Databank, Schedule A and SHI exports for `/about`.
- Money page gaps: CPA, water and Algonquin regional debt need source documents.
- Money plan updates after each CIPC presentation and free cash certification (`money_plan.yaml`).
- Open questions in §1, §2, §11, §15, §17 and §19.
- Naming doubts from §13.3 (needs a listen).

_Topic area groupings are decided: all 102 grouped topics are marked `human`; this is no longer waiting on you._

---

## 10. School newsletters and each school's Five

`building`: collector, summaries, weekly Five per school, My schools with Your Five, RSS shipped 2026-12-12. Design:
[docs/school-updates-design.md](docs/school-updates-design.md).

**Left:** `/schools/updates` (all posts, searchable by school) and a monthly focus page.

---

## 11. Visit analytics: what residents look at, what nobody sees

`idea` · added 2026-12-13. Status checked 2026-12-20: only topic pages count readers (`topic_views_daily`); there is no
generic page-view table yet.

### Idea
Count unique daily readers for every kind of page, then use it two ways: show residents what is getting attention, and show
editors where attention is missing.

### What to count
Same privacy-safe method as topics (daily salt, hashed viewer, Do Not Track and Global Privacy Control honored, bots and
editors skipped, no accounts, no personal data): topics (done), meetings and items, documents and pages read, budget pages,
goals, schools, `/who-serves`, `/government`; anonymous search terms; clicks on "What can I do?" and source links. New table
`page_views_daily (town_slug, kind, item_id, day, uniques)`.

### Use 1, for residents: "Hot right now"
Home strip of items with the biggest jump in readers over 7 days against their own baseline, across kinds, with a floor
(today 25 readers in 14 days) and kind icon plus word, never a bare count. "Most read this week" on topic, school and budget
pages. Extend reader interest in `rank.py` / `priority.ts` (kept in step) with the same cap.

### Use 2, for editors: what's missed
Admin "Attention" tab: each topic next to readers, activity and last movement. Flag "important,
unseen" and "people care, nothing is happening"; topics with no views in 30 days become a to-do list. Optional MCP `attention` tool.

### Challenges
Small numbers can single people out (minimum counts, ranges, no per-person paths); popularity is not importance (keep the cap
and show attention beside importance); bots and refreshes (one count per viewer per day); privacy promise on About; feedback
loop (rank against an item's own baseline).

### Next steps
1. Generic page-view table and `recordView(kind, id)`, counts only. 2. Admin Attention tab. 3. "Hot right now" and extend ranking.
4. Per-page "most read" and a search-terms report.

### Open questions for you
Editor view or public strip first? Show readers publicly or only use them to order things? Minimum readers per kind? A
periodic attention report for the Select Board's own goals?

---

## 12. Under the radar: what matters but isn't getting attention

`building` · added 2026-12-14. Design: [docs/blind-spots-design.md](docs/blind-spots-design.md).

**Shipped (steps 1-4):** development project pipeline and `/development`; gaps ("questions the record doesn't answer yet", 18
loaded) on topic and board pages; capital ledger and `/capital` (440 rows FY14-FY28); stakes-vs-attention scoring and the
rotating Home band with Admin pins and hides.

**Open**
- **Step 5:** feed §11 attention data into the attention score.
- **Capital ledger gaps:** FY26 table amounts (annual report 2025 pp. 99-101 have no text layer), FY18-FY20 thin, 2014 report
  p. 94 not read.
- The CIPC priority marks (P / PD) are set by hand from the slides.

---

## 13. Speakers in enhanced transcripts: what's left

`building` · added 2026-12-17. Built: names by voice match plus a Haiku digest, roles per meeting from rosters, board pages,
minutes and `schools.yaml`, the nightly `roles` step, and editor fixes on `/meetings/<id>?edit=1`. Runbook:
[docs/manual-processes.md](docs/manual-processes.md).

1. **Who spoke on each item, by role** (small to medium, no AI): "3 residents, the applicant's engineer, 2 board members" per
   summary item from role kinds and the item's time window; Headlines' "residents who spoke" counted from the transcript.
   This feeds §17.
2. **One record per person** (larger, later): a `people` table with known spellings that links speakers, roster seats and
   minutes attendance; a person page from `/who-serves`. Worth it once people search by person.
3. **Naming doubts (needs a listen):** Dec 14 Planning Board (meeting 630): SPEAKER_19 named Chris Teaser but says "Chris
   Heisler with Kittleson and Associates"; SPEAKER_03 matched to Alan French but runs the meeting like the chair; SPEAKER_09
   (John Vardalini Jr) rests on a voice match only. Fix with "Fix who is speaking".

---

## 14. Town Meeting article by article

**The whole voting record** (2026-12-23): [docs/town-record-design.md](docs/town-record-design.md). Built: 606 articles
(2013-2026) with the money each motion names, `/town-meeting` with CSV, town elections and ballot questions, How the town
votes, What moved the tax bill.

`building` · added 2026-12-19. Design: [docs/town-meeting-design.md](docs/town-meeting-design.md).

**Shipped (steps 1-3):** tables, readers for warrants and Advisory reports, a back-fill of 7 meetings, the article view on the
meeting page, certified results from the clerk's minutes (Oct 2026 and April 2026; Art. 30 of April is missing).

**Also built (2026-12-23):** Pass T debate (`tm_debate`), "What was said" on each article, article lists on topic and board
pages, article / election search in MCP, and a result for every article (March 2026 and April 2026 art. 30 from the
recording, until the clerk's minutes are out).

**Article cards and pages (2026-12-23):** a plain-words card for all 606 articles, a page for each, and the list, votes,
elections and meeting pages redrawn around them ([docs/town-article-design.md](docs/town-article-design.md)).

**Open**
- Amounts for 2022 art. 13 and 14 and 2023 art. 10: the tables are page images and those two PDFs aren't stored.
- Check the March 2026 counts against the clerk's minutes when they are filed.
- Run Pass T, then the article cards (Pass U), after each new Town Meeting (docs/manual-processes.md, E).
- Go through the cards' `check_note` rows and fix the record where they are right.

---

## 15. Comments and context: adding and reconciling

`idea` · from Inbox 2026-12-20

### Idea
Let someone add a comment to almost anything in the interface (a topic, a meeting, a summary item, a number, a timeline
entry) to add context, add data, or correct the record. The comment can change what a reader sees (a summary, a topic's notes
or timeline) rather than only sit beside it. Open problem: what wins when comments conflict or better information keeps arriving.

### What already exists to build on
Editors can already add summaries, notes, key numbers, timeline events, charts and slides (`editor_content`), correct the AI's
reading of a meeting item or a document page (`corrections`, keeping `summary_ai` / `card_ai`), and hide or remove items
(`curations`). Each figure is checked against the page it cites, and corrections that no longer fit after an AI rewrite go to
`needs_review`. Comments should extend this, not replace it.

### Proposal
- **A comment is a typed annotation** on a target (meeting item, topic field, key number, document page): `context` (adds
  information, shown beside), `correction` (replaces the shown text), or `question`. Stored with author, date, and a source
  (a cited page, a link, or "personal knowledge").
- **Precedence, stated simply:** (1) record of what the source prints always stays reachable (AI version kept); (2) a
  correction with a checked citation beats one without; (3) among equals, newer wins, and the older one is kept in a history
  ("superseded by"); (4) an editor's decision is never overwritten by the AI or by a later non-editor comment; (5) when two
  cited corrections disagree, neither wins automatically: the item goes to a review queue and shows both ("sources disagree")
  until an editor decides.
- **When better evidence arrives later:** a new source page that contradicts a stored correction flags it `needs_review`
  with both sides, like the existing "no longer fits" flow, instead of silently replacing either.
- **Who can comment:** start with signed-in editors only; no public comments until moderation is settled.
- **Reader view:** a small "Context added" marker with the comment and its source; Research shows the history.

### Open questions for you
1. Editors only, or can any resident suggest context that an editor approves?
2. Must every correction cite a page, or is "local knowledge" allowed (clearly labeled)?
3. Show comments inline everywhere, or fold behind "More info" in Simple mode (ties to §16)?

### Next steps
Smallest first: a `comments` table (target, kind, body, source, author, status, supersedes), an "Add context" action on topic
fields and meeting items for editors, then the precedence rules and the review queue.

---

## 16. Simple mode: less noise, tidier Topics page

`built` · from Inbox 2026-12-20. Today Research already shows source chips on the Five; the rest of the site shows sources
more widely than Simple readers need.

1. **Simple mode, pare down.** Remove citations, source links and "where this was found" lines from Simple by default; keep them in
   Research, or behind a "More info" fold. Apply to Home, topic pages (including sentence marks), the Five, and **Under the
   radar** (drop sourcing and the meetings it was heard in). The numbers still link to their sources in Research. Keep the
   `seekLink` and `Source` behavior unchanged.
2. **Topics page (`/topics`).**
   - Built 2026-12-22: always ranked by activity, area and board as filter menus, one card per row with last done / next / step bar,
     weekly rank movement (docs/visual-language.md §10). "By area" is gone; the area filter replaces it.
   - Condense the intro text, the search bar and the area buttons into one tidy row; shorter description.
   - Same card in Simple, table in Research (already so).
3. Check against [docs/visual-language.md](docs/visual-language.md); this is removal, not new icons.

Settled 2026-12-22: folds in place, one control in three sizes (docs/visual-language.md §10). Next: use it on meeting pages.

---

## 17. Meeting summaries by section

`shaping` · from Inbox 2026-12-20

### Idea
Make a meeting readable as a flow: each agenda or chapter section gets a structured write-up, a way to watch just that
section, and who spoke and for how long when an enhanced transcript exists.

### Where it stands
Already built: the stage-based meeting page, the in-page video player with chapters from summary items and `seekLink` time
links ([docs/meeting-page-design.md](docs/meeting-page-design.md)), `news_headline`, "Main voices" and who-spoke from the
enhanced transcripts, outcome and vote fields per item. The summary item schema has title, summary (1-2 sentences), kind,
decision (outcome, vote), amounts, risks, opportunities and transcript times; there is no separate "discussion", "major
points" or "things to know" field.

### Proposal: one structure per section
For each chapter / agenda section, in this order:
1. **Overview:** what this item was, in a line.
2. **Discussion and major points:** 2-4 bullets of what was said and by whom (roles, not only names).
3. **Vote and outcome:** vote, count, result, or "no vote"; what happens next.
4. **Things to know:** risks, money, deadlines, what residents should watch.
5. **Watch this section** (video at the chapter's start time), then **who spoke and how long** (enhanced transcripts only).
Simple shows overview, outcome and things to know; Research adds discussion and speakers.

### Challenges
- New fields in `MeetingSummary` mean re-summarizing, which is costly. Add them the way `news_headline` was added: new
  summaries write them, a nightly step fills the rest from the stored summary and the transcript, highest-impact meetings first
  (see the AI work budget); do not bump `PROMPT_VERSION` for all.
- Meetings without a transcript or packet can only get what the minutes say; show fewer sections rather than guess.
- Speaker time per section needs the transcript's time windows (§13.1).

### Open questions for you
1. Which meetings get the new write-up first: new ones only, or the last 90 days, or the Select Board and finance boards?
2. Keep "Why it matters" as its own line or fold it into the overview?
3. Is the five-part structure right, or too heavy for routine meetings (fold those into one paragraph)?

### Next steps
The discussion part now comes from the per-item discussion notes in [docs/topic-story-design.md](docs/topic-story-design.md) §3.2 and §3.5
(positions, reasons, consensus, public-comment themes), shared with the topic pages (§20). Build those first.

1. Define the section schema (additive, optional fields). 2. Write it for new summaries and for 10 recent meetings as a trial.
3. Build the section view with the chapter video and speaker strip. 4. Decide the backfill.

---

## 18. Headlines: a newspaper view of meetings

`shipped` 2026-12-17 (from Inbox). `/headlines` replaced `/decisions`.

Built: a 6-14 word news headline on every meeting summary (all 195 have one; new summaries write it, a nightly step fills
gaps, `headlines --validate` checks length, hype and numbers), the Headlines page (stories by day, newest first, board / time /
Votes-only filters, full-text search, a Today card from agendas and previews), the headline on the meeting page, the latest
stories on Home, `/decisions` redirecting. Design and later ideas: [docs/headlines-and-navigation-design.md](docs/headlines-and-navigation-design.md).

**Left (small):** the meeting page's fact strip could show more outcomes and speakers once §17 lands.

---

## 19. The Five's "most important number", not the biggest

`ready` · from Inbox 2026-12-20

### Problem
Each Five card shows `biggest_usd`, the largest dollar figure in the topic's evidence (`web/src/lib/priority.ts`, shown on Home
and `/topics`). It is often misleading: a bond total or a ten-year plan outranks the number that matters.

### Proposal
Show the **latest headline figure for the topic's kind**: the current budget amount for a budget, the revenue for a revenue
item, the cost for a project or plan, as of its date, with the label and the source link.
- Use the key-number `role` the dossier writer already assigns, plus `as_of`: pick the headline-role number with the latest
  `as_of` (prefer the current fiscal year), and show its label ("FY28 proposed school budget").
- Fall back to the latest figure in the newest meeting item on the topic, then to the old biggest figure.
- Editors can pin a topic's headline number (a curation, like pins elsewhere).
- Keep `biggest_usd` for the "money at stake" part of the priority score until we decide whether the score should change too
  (separate decision; today it adds up to 50%).

### Built (2026-12-20)
`worker/towndigest/headline_number.py` and its twin `web/src/lib/headline-number.ts` pick the headline from `key_numbers`
(roles total / cost / request / revenue; parts and changes such as "increase over FY27" or "10-year average" are skipped):
1. the latest fiscal year (`FY28` in the label, else the year of `as_of`), then
2. the furthest stage inside it: **approved > recommended > proposed** (`stage` from the dossier writer, else read off the label), then
3. total > cost > request > revenue, latest `as_of`, larger value.
A second, labeled figure ("also") shows only when it adds something: the approved figure of the year in force while the lead is
still proposed or recommended, or income beside spending. Home's Five card shows "Proposed figure, Dec 2026" with its label and
source, and the second one under it; `/topics` shows the figure with its stage word.
- Money weight: uses the headline when it is a whole budget or project cost (total / cost); a request or income alone keeps the
  biggest figure (a $2.2M capital request is not the stakes of the whole town budget). `biggest_usd` stays for the radar.
- New dossiers write `key_numbers[].stage`; older pages are read from the label.
- Editor pin: on a topic page with `?edit=1`, a dollar key number's Edit menu has **Pin as headline** (Unpin on the pinned card). Stored as a
  `curations` row, `target_kind = key_number`, `action = pin` (no migration; one per topic, a new pin replaces the old one, never
  hides or removes the figure). It leads whatever its role, stage or date; if the figure leaves the page the rule takes over
  again. MCP `curate` takes it too (`curation.headline_pins`, web `curationIndex().headlinePin`).
- Not built: the "latest figure in the newest meeting item" fallback (a mention only stores the
  largest figure of its item, not the one that matters, so topics with no qualifying key number still show the biggest figure).
- Data gap: topics whose dossier has no whole-budget / whole-cost key number show a part. The writer prompt asks for the
  whole figure; until a page is rewritten, `headline_figures.yaml` can supply it.

### Changed (2026-12-22): the figure that matters to the town
This replaces the order above.
- **Whole before part.** Key numbers carry `scope` (whole / part / related). The topic's own whole figure leads, then latest fiscal
  year and furthest stage; among parts, the larger figure. Money that is another topic's, or not the town's, never leads.
- **No "biggest figure" fallback** on Home or `/topics`: a topic with no figure about the town shows none.
- **Wrong amounts fixed at the source.** A document section's largest amount was stamped on every topic in the section, so the
  $71,077,130 FY27 budget showed as Costco's. An amount now needs a label or quote about the topic (`topics.initiative_usd`).
- **The figure is a link** to the page that prints it, marked, in Simple too; the topic page puts the headline figure first.
- `towns/<slug>/headline_figures.yaml` holds whole figures a writer missed (FY28 budget estimate, Costco's yearly tax) and scope fixes.

## 20. Topic pages that tell the story

`building` · 2026-12-20 · design: [docs/topic-story-design.md](docs/topic-story-design.md) · step 1 built 2026-12-20

### Idea
Topic pages answer three things in order: what's the latest, where every board stands (proposed / recommended / approved,
votes, where they disagree), and how we got here (chapters with milestones). Facets and the source record move lower.

### Why
The FY28 budget page has the parts (roadmap, risks, 23 timeline entries, passages) but no story. Meeting items store
outcomes and votes, not positions, so contention and consensus can't be shown.

### Proposal
No-AI reorder first (entry kinds, vote parsing, number threads, sources grouped by document). Then a per-item `item_notes`
pass (positions for / against / concern, from transcript slices, quotes checked; shared with §17). Then a topic story pass
(`data.story`: latest, chapters, issues, stances). Prototype by hand on `fy28-town-budget` before building the passes.

### Open questions
See the design doc §6.

---

## 24. Borrowing page and the master refresh plan (built 2026-12-26)

- `/borrowing`: what is approved, what is likely to come to a vote and everything on the ten-year list, year by year, with the cost for your home
  ([docs/borrowing-design.md](docs/borrowing-design.md)). Next: Algonquin's own loans beside the town's; state aid as a choice per school project once the state
  answers; a line per project showing what was first listed, asked for and voted.
- Refresh plan: when each hand-kept page needs another look ([docs/refresh-plan-design.md](docs/refresh-plan-design.md)). Next: draft updates for money_plan.yaml from a
  new capital packet, the way schools.yaml has.

## 25. The cost of waiting (page built 2027-01-01)

- For one project: do it now, or later, with or without state aid (Neary and the MSBA first)? A page at `/borrowing/waiting`, a card on topic pages, and price growth
  in the `/borrowing` planner. Design and build order: [docs/cost-of-waiting-design.md](docs/cost-of-waiting-design.md).

## 23. Simpler menus and boards pages

`built` 2026-12-24. Design: [docs/menus-and-boards-design.md](docs/menus-and-boards-design.md). Pages about one subject are one menu entry with
tabs; Boards is in the top bar; the boards list and each board's page have the Schools layout; the pages that repeated the boards are trimmed.

## Inbox

- _(drop ideas here, one line each)_

---

## 21. News Flash: what the town announces

`building` · added 2026-12-22.

**Built (steps 1-3):** nightly downloads of kept catalog files (25 a night), Word and PowerPoint reading, the `news-flash`
source with link following, and the linked copy winning over earlier uploads (CLAUDE.md, "News Flash posts").

**Open**
1. **Sort posts by type** (report, decision, hearing, rates / closure, outage, event), so the first group can be topic evidence
   and the second shows as notices that expire. Check a week of posts first.
2. **Topic updates:** a newly posted report makes its topic page due, and figures from a final report replace ones heard at a
   meeting (governance study: 41 vacancies, not 48; $400,000 to $1,000,000, not $750,000).
3. **On the site:** "Town posted the final report" under The latest, and a small "From the town" list on Home or Headlines.
4. **Spreadsheets:** 42 kept Excel files (mostly FY2011 and FY2014 budgets) are still unread.

---

## 22. What residents are saying: community pulse

`parked` · 2026-12-23. Design and the numbers behind the decision: [docs/community-pulse-design.md](docs/community-pulse-design.md).

**Decision (Dan):** don't collect MySouthborough comments. There are too few (148 reader comments in six months, over half from five people).
An editor brings one in by hand if needed. The Facebook group is private and Meta bars collection, so nothing there either.

**Built:** topic writers are told when evidence is a MySouthborough article, and the validator won't let one back a figure alone.

**Left as ideas:** show residents' public-meeting comments together on topic pages (already stored for 195 agenda items, no AI needed);
stop a blog post alone from making a topic page due; skip the blog's weekly calendars as topic evidence.
