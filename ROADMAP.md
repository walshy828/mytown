# Roadmap

A place to get ideas out and work out how they fit. Not a commitment list.

**How to use it**
- New idea → drop one line in [Inbox](#inbox). No need to justify it yet.
- When an idea is worth thinking through, give it its own section: **Idea · Why · Challenges · Proposal · Open questions · Next steps**.
- Status tags: `idea` → `shaping` → `ready` → `building` → `shipped` / `parked`.

| # | Item | Status |
|---|---|---|
| 1 | [Audiences: one site, several ways in](#1-audiences-one-site-several-ways-in) | `shaping` |
| 2 | [Town knowledge base: ingest everything, connect the dots](#2-town-knowledge-base-ingest-everything-connect-the-dots) | `shaping` |
| 3 | [Text from scanned documents, as a service](#3-text-from-scanned-documents-as-a-service) | `shipped` (API vision tier parked) |
| 4 | [MCP server: let Claude work on the town data directly](#4-mcp-server-let-claude-work-on-the-town-data-directly) | `shipped` 2026-12-09 (stdio + HTTP), editor tools 2026-12-11; design in [docs/enrichment-design.md](docs/enrichment-design.md) §5 |
| 5 | [Refresh process, topics admin (boost, custom topics), ranking from all evidence](docs/enrichment-design.md) | `shipped` 2026-12-09 (`town-refresh` skill, nightly enrichment) |
| 6 | [Visual language: icons, colors and badges that read at a glance](#6-visual-language-icons-colors-and-badges-that-read-at-a-glance) | `shipped` 2026-12-09 (all five phases), plan in [docs/visual-language.md](docs/visual-language.md) |
| 7 | [Schools money and the December 2026 refresh: finish what's open](#7-schools-money-and-the-december-2026-refresh-finish-whats-open) | `building`, updated 2026-12-11 |
| 8 | [Editor curation: remove, hide, add, correct](docs/admin-curation-design.md) | `shipped` 2026-12-11 (all seven steps) |
| 9 | [What's next: everything left, in order](#9-whats-next-everything-left-in-order) | `ready`, written 2026-12-11 |
| 10 | [School newsletters and each school's Five](docs/school-updates-design.md) | `building`: steps one and two shipped 2026-12-12 (collector, summaries, Fives, My schools + Your Five, RSS); next: /schools/updates, monthly focus page |
| 11 | [Visit analytics: what residents look at, what nobody sees](#11-visit-analytics-what-residents-look-at-what-nobody-sees) | `idea`, added 2026-12-13 |

---

## 1. Audiences: one site, several ways in

`shaping` · opened 2026-12-05

### Idea

Let the same content be read by different kinds of residents, each getting what they need without the site
going overboard for any one of them. Three starting personas:

| Persona | What they say | What they need |
|---|---|---|
| **Newcomer**: new to government | "I don't get this. Tell me why I should care." | Plain language, the *so what*, what a term means, one thing to do next |
| **Follower**: knows a little | "Show me what's going on, what's trending, what matters, who's driving it, and whether the town is making progress on its plan." | A feed of what's new and coming up, trends, priorities, influence, strategy vs progress |
| **Deep diver**: wants it all | "Give me the details on everything." | Full minutes and transcripts, votes, numbers, documents, history, sources |

The thread running through all three: **help people see what's in front of the town, how they can improve
things, and how local decisions affect their taxes and life here, now and over the long run.**

### Challenges (pushing back)

**1. "Persona" mixes up two separate things: how much you know, and what you care about.**
The three personas are really levels of *knowledge*. But people come to a town site because of a *stake*:
a development next to their house, their kid's school, a tax bill that jumped. A newcomer who lives next to
a proposed 40B project will read the zoning board minutes line by line. An expert may only care about the
schools. If the site is organised around knowledge level alone, it misses why people actually show up.
→ Treat it as **two dials**: *depth* (how much detail) × *interests* (what I follow). See Proposal.

**2. Don't make people choose a persona up front.**
People switch modes. The same person skims the home page as a Follower, then dives into one budget line.
A "which persona are you?" gate makes people label themselves, and it splits the site into three versions to
maintain. → **One page, three depths, never three sites.** Every page reads top to bottom from plain to
detailed, and the depth setting only decides how much is open by default.

**3. "Who's influencing it" is the riskiest feature here.**
It's valuable and it's where credibility gets lost. Done badly it reads as gossip or as taking sides,
especially once the site is public. → Show only what's on the public record: who made and seconded motions,
how people voted, who presented, who spoke in public comment and how often, campaign finance (OCPF),
appointments. Describe actions, never motives. Keep `name_confidence` visible, since captions misspell names.
Decide the neutrality rules before building this.

**4. "Strategy and progress" needs a strategy to measure against.**
That only works if the town has written goals: Master Plan, Select Board annual goals, Capital Improvement
Plan, Housing Production Plan, school district strategic plan. We collect none of these yet. → This is a
data-sourcing job first and a UI job second. Start with one document (probably Select Board goals or the
Capital Plan) and track items as `not started / in progress / done / stalled`, with evidence links to meetings.

**5. "How it affects me" is the actual product, for every persona.**
Turning a decision into "about $X a year on a typical single-family tax bill, for N years" is what makes
the Newcomer care, gives the Follower context, and is what the Deep diver will check. Short term vs long term
matters a lot here: a debt exclusion ends, an operating override is permanent, and a capital plan item now
can mean a borrowing vote in three years. This should be shared plumbing, not a persona feature.

### Other personas to consider

| Persona | Why they're different | Verdict |
|---|---|---|
| **Triggered resident** ("something is happening near me / to my kid / to my bill") | Probably the most common real way in. Arrives mid-story on one issue, from a link or a search, and needs the backstory fast | **Add.** Topic pages are their home; they need "catch me up in 60 seconds" at the top |
| **Would-be participant** (volunteer, committee seat, running for office) | Wants to know what a board actually does, time commitment, open seats, how to apply or run | **Fold into interests** ("Getting involved"). We already have vacancies and `/involved` |
| **Household budgeter** (fixed income, senior, young family) | Cares about one number: what does this cost me? | **Fold into interests** ("Taxes & household cost") + a tax-bill calculator |
| **Parent** | Schools: budget, buildings, policy, regionalisation | **Fold into interests** ("Schools") |
| **New arrival to town** (just moved here) | Not new to government, new to *this town*: who runs what, when Town Meeting is, how to register | **Partly**: a "New to Southborough" explainer in `/learn`; don't drift into trash-day/services territory |
| **Officials, staff, local press** | Deep divers who need citations, exports and accuracy, and are likely to criticise | **Treat as Deep diver**, plus a "cite this" link and source links on every number |
| **Business owner** | Permits, zoning, commercial tax rate | **Park** for now |

### Proposal

**Depth: three levels.** Extend the existing `basics | deep` cookie in [web/src/lib/view.ts](web/src/lib/view.ts) to
`start | follow | deep`. The default comes from how someone arrives (home page → `follow`, `/learn` →
`start`), and it can be changed on any page.

**Interests: three or four lenses** someone can follow, which reorder and filter the feed:
*Taxes & household cost* · *Schools* · *Land, housing & development* · *Getting involved*.
These already line up with the summary categories (`money`, topics, `volunteer_opportunities`).

**What each depth shows by default** (same page, more open as you go down):

| Page | Start | Follow | Deep |
|---|---|---|---|
| Home | "3 things that affect you this month", each with *why it matters* and one action | This week's digest, coming up, trends, topic status | Plus every meeting, run history, data gaps |
| Meeting | Headline + "why should I care" | Summary, decisions, votes, deadlines | Detailed summary, transcript with timestamps, documents, people, caveats |
| Topic | What it is, why it matters, what happens next | Timeline, key numbers, who decides, open questions | Every source meeting, full numbers history, risks/opportunities |
| Budget | Your estimated bill and what drives it | Trends, levy vs limit, overrides and exclusions | Raw Databank series, line items, source files |
| Decisions | What was decided, in one line each | Vote, body, next step | Full motion text, vote by member, links to minutes |

**Shared building blocks** (help every persona, build these first):
1. **Plain-language layer**: hover/tap definitions for terms (levy, free cash, debt exclusion, 40B) from the existing `/learn` content.
2. **Household impact**: one function that turns an amount + type (override / exclusion / capital / grant) into $/year on the average single-family bill, and for how many years. Show it wherever `tax_impact` appears today.
3. **"Catch me up"** block at the top of every topic page (for the Triggered resident).
4. **"What can I do?"** on anything still open: comment by date X, attend meeting Y, contact body Z, apply for seat W.

**Data/AI changes**
- Meeting summaries already come in layers (`headline` → `summary` → `detailed_summary`). Add a
  `why_it_matters_to_residents` field and a `start`-level one-liner per item, so Start doesn't just get a shortened Follow.
- Topics already have `what_it_is` / `why_it_matters`. Add `what_you_can_do` and a household-impact estimate.
- Influence: derive from structured fields (motions, votes, presenters, public comment), not from free-text model output.
- Strategy: new source type for plan documents, plus a `goals` table with status and evidence links.

### Open questions for you

1. Is the long-term audience Southborough residents generally, or people already curious about government? It changes how much effort goes into Start.
2. How far should "who's influencing" go? Public-record actions only, or also patterns (e.g. "most frequent public commenters on housing")?
3. Which town plan should "strategy vs progress" start from?
4. Should someone be able to *follow* things (topics, boards, interests) and get them in the weekly digest / ntfy, or is the site read-only for now?
5. Once it's public, is neutrality a written rule (published methodology page)? I'd recommend yes.

### Decided 2026-12-08: site structure v2

- **Two modes, not three:** Simple and Research, switched in the header on every page (cookie `view`; old `deep` reads as Research).
- **Topics are the hub.** Menu: Home · Issues · Decisions · Money · Your government, plus a Reference menu (meetings, documents, goals, about, learn).
- **"The Southborough Five"** on the home page: the top five issues by priority, each with what it is, why it matters, what happens next, who decides and the biggest dollar figure.
- **Priority score (balanced)**, in [priority.ts](web/src/lib/priority.ts): each mention × where (Select Board/Town Meeting ×3, finance/capital/school committees ×2, working boards ×1.5, others ×1)
  × item importance × 0.5^(age/30 days); then +50% for a Select Board goal and up to +50% for money at stake. Shown 0–100 against the top issue; Research shows the working.
- **Decisions ranked by importance:** 45% issue priority, 20% Select Board goal, 20% money/tax impact, 15% deciding body.
- **Topic pages:** catch-me-up, status strip (first raised, last discussed, 16-week trend, boards), decision path (who has the final say + steps taken + steps ahead), risks / opportunities / open questions.
- **/government:** who decides what, plus department and board profiles from the latest carded annual report.
- **Phase 2 done (2026-12-08): the Money page** opens with the average tax bill, the room left under the levy limit (FY25 +$3.7M → FY28 −$2.6M),
  what's driving it (spending vs revenue, FY25 → FY28), and every general-fund loan with its yearly payment and estimated payoff year.
  [money.py](worker/towndigest/money.py) parses the town's own documents (the REVCAP sheet and the Treasurer's debt page in the FY27 budget detail,
  and the debt note in the FY24 audited statements) into `web/content/money/money.json`. Re-run it when new documents arrive:
  `python -m towndigest.money --budget-doc ID --audit-doc ID --out ../web/content/money`. Payoff years are estimated from how interest falls, and labelled as estimates.
  Not covered yet: CPA, water and Algonquin regional debt.
- **Phase 3 done (2026-12-08): department histories.** All 13 annual reports (2013–2025) are carded. Each department
  with 3+ years has a page at `/government/<id>`: year-by-year summaries, trend charts of what it counted, and
  "Did it do what it said it would?" (334 plans checked against later reports: 97 done, 50 under way, 19 promised again,
  1 dropped, 167 never mentioned again). [history.py](worker/towndigest/history.py) merges department ids across years,
  exports per-department tasks for Haiku agents (verdicts and series can only cite item ids, and `--validate` checks them),
  and builds `web/content/government/history.json`. Re-run `--export`, the agents, then `--build` after a new report is carded.
- **Done since:** who's appointed and the vacant seats (`/who-serves`, 2026-12-10); the report readers' topic ids
  (review queue empty, 2026-12-11); editor curation, all seven steps ([docs/admin-curation-design.md](docs/admin-curation-design.md)).
- **Still to do:** an AI decision-path pass per topic (the current path is put together from votes and next steps in meeting summaries, so some steps are loosely related); interest lenses.

### Next steps (smallest useful first)

1. Agree on depth × interests. Rename `basics/deep` → `start/follow/deep` and add the depth switch to every page.
2. Household impact helper + show it next to every `tax_impact`.
3. Glossary tooltips from `/learn`.
4. "Catch me up" + "What can I do?" on topic pages.
5. Interest lenses on the home page.
6. Summary schema additions (bump `PROMPT_VERSION`; summaries get regenerated as inputs change).
7. Scope influence (after Q2) and strategy tracking (after Q3) as their own roadmap items.

---

## 2. Town knowledge base: ingest everything, connect the dots

`shaping` · opened 2026-12-07

### Idea

Stop adding sources one at a time. Take in everything the town publishes, systematically, and build an AI
layer on top that answers the questions that matter:

- **How does the government work?** Which bodies exist, what they do, who's on them, what they spend, what they produce.
- **What is the town trying to do?** Goals and plans: Select Board goals, Master Plan, Housing Production Plan, Open Space plan, capital plan, studies.
- **What is it actually spending time on?** Meetings, decisions, money, and whether that lines up with the goals.
- **Why does it matter?** For each initiative: what it costs, who it affects, and what happens if it doesn't happen.
- **Is it moving the needle?** Is the town getting safer, better run, more cost-efficient, and a better place to live? Show the evidence.

### Where we are (2026-12-07)

| What | Count |
|---|---|
| Meetings known | 109 (38 boards) |
| Meetings with an AI summary | **1** |
| Topics | **0** |
| Documents collected | ~150 (~10M characters: minutes, transcripts, packets, 3 annual reports, warrants) |
| Goals | Select Board FY27, entered by hand in `towns/southborough-ma/goals.yaml` |

Collection is ahead of understanding. Most of what's already collected hasn't been through the AI layer yet.
So the plan has two halves of similar weight: **gather more**, and **build the layer that connects what we have.**

### What's on southboroughma.gov (surveyed 2026-12-07)

The site runs on CivicPlus. Its documents sit in four places:

| Place | Size | How to get it | Have it? |
|---|---|---|---|
| **Document Center** (`/DocumentCenter/View/<id>`) | IDs 1 → ~6,580, numbered in order. ~20% of a random sample are deleted (404), so **~5,000 live files** | `GET /DocumentCenter/View/<id>` answers with a 301 whose `Location` holds the file's title (e.g. `/View/6039/FY27-Select-Board-Goalspdf`). **The whole site can be listed from titles alone, without downloading anything.** New files: check IDs above the highest seen each night (~25 a week). | Only the handful we point at by hand |
| **Agenda Center** | All board agendas & minutes | Existing `civicplus_agendacenter` adapter | Yes (rolling window) |
| **Archive Center** (`/Archive.aspx?ADID=<id>`) | Small. Holds the 2013–2022 annual reports (ADIDs 97–106) | Redirects to `/ArchiveCenter/ViewFile/Item/<id>` | No |
| **Web pages** (`/sitemap.xml`) | ~450 pages + ~136 FAQs | Plain HTML. Department and board pages say what each body does, who staffs it, and how to contact it | No |

`robots.txt` allows all of these (it blocks `/admin`, search, and calendar views). Keep the polite 3-second pace:
listing 6,600 IDs takes about 5½ hours once, then a minute a night.

What the Document Center holds (random sample of 45 IDs): tax commitments by year, water master plans (1996,
Hopkinton 2014), audit management letters, Open Space & Recreation Plan chapters, feasibility studies,
ZBA/Planning decisions, subdivision plans, police policies, police logs, bid documents, MVP designation,
historic district maps, licence applications, plus a lot of noise (flyers, forms, "Domino's Pizza" licence
notices, bird pictures). **The title alone is usually enough to decide whether a file is worth reading.**

Outside the town site (some already collected): YouTube (SAM, NMC), school Drive folders, MySouthborough,
DLS Databank, DESE, Census, SHI. Worth adding later: MassDOT project pages, MEPA filings, state grant awards
(MVP, Green Communities, Chapter 90), MassGIS parcels (to put places on a map).

### The approach: catalog → triage → read → understand → connect

```
 1. CATALOG    list every file (ID, title, URL, first seen, alive/deleted)      cheap, no downloads
 2. TRIAGE     classify by title: type, body, year, keep/skip                  rules + a small model in batches
 3. READ       download kept files, extract text (OCR the scans), dedupe        one-time backfill, then nightly
 4. UNDERSTAND one "document card" per file: what it is, who, when, numbers,    small model, cached by hash
               commitments, projects, places, goals it touches
 5. CONNECT    merge mentions into initiatives, bodies, people, places; link    strong model + you approving
               every link to its evidence; write dossiers and alignment reports
```

**1–3: gathering**

- New adapter `civicplus_document_center`: walks IDs, stores a `doc_catalog` row per ID
  (`id, slug_title, status, first_seen, last_checked, doc_type, body, year, triage, document_id`).
  The catalog is useful on its own: a searchable index of every file the town has posted, which the town's own site doesn't give you.
- **Triage first, download second.** Rules catch most of it (`Police-Logs`, `Agenda`, `Minutes`, `Bid-Documents`,
  `Fiscal-Year-YYYY-...-Commitment`, `Decision-`, `Plan`, `Report`, `Study`). Send the rest to a small model in batches of
  ~200 titles. Types: `plan · report · study · budget · audit · policy · decision · warrant · minutes · agenda · bid · legal_notice · map · form · flyer · log · other`.
  Skip forms, flyers and logs (police logs could become a separate statistics feed later).
- **Dedupe against the Agenda Center.** Lots of agendas and minutes are posted in both places (e.g. `20261209-SB-School-Committee-Agenda`).
  Match on content hash and attach to the existing meeting, rather than making a second copy.
- **OCR fallback.** Older annual reports and plans are often scans. If a page gives back almost no text, OCR it. See [section 3](#3-text-from-scanned-documents-as-a-service).
- **Web pages** become one `board_profile` / `department_profile` document per body, and feed the existing `boards` table (what it does, members, staff liaison).

**Priority order for reading** (most value per page):

1. **Annual Town Reports 2013–2025.** This is the core for "how does the government work". Every department and board
   writes each year about what it did, its staff, its numbers, and what it plans next. Thirteen years of that gives
   department profiles, trends (calls for service, permits, inspections, circulation, enrolment), and **commitments**
   ("next year we will…") we can check against the following year's report.
2. **Plans and studies.** Master Plan, Housing Production Plan, Open Space & Recreation Plan, water master plan,
   capital plan, feasibility studies, MVP. These are the town's longer-term goals, beyond the Select Board's yearly list.
3. **Town Meeting** warrants and results (back-fill `warrant_articles` for past years), plus budgets and audits.
4. **Decisions**: ZBA, Planning Board, Conservation Commission. Each ties to a place and a project, including 40B.
5. Everything else that triage kept.

**4–5: the AI layer**

The key idea is to **make the structure first and the chat second.** A "chat with the town's documents" bot
by itself gives fluent answers that are hard to check and don't add up to a big picture. Instead, build a small
**graph of the town where every link has evidence**, and let the AI write summaries on top of that graph.

*The model.* The topic (initiative) is the hub everything connects to:

```
 Plan ──has──> Goal ──pursued by──> Initiative <──about── Document / Meeting item
                                     │   ▲
              decided by: Body ◄─────┤   ├── funded by: Warrant article / budget line ($)
              led by:     Person ◄───┤   ├── located at: Place (parcel, street, school)
                                     └── outcome: Metric (fiscal_metrics, report stats)
```

Most of this already exists: `topics`/`topic_events` are the initiatives, plus `goals`, `goal_plans`,
`warrant_articles`, `boards`, `fiscal_metrics`. New tables:
`entities` (person, place, organisation, project), `mentions` (entity/initiative ↔ document, page or timestamp, short quote),
and `edges` (typed link + evidence ids + confidence + `approved_by`).

*The AI passes*, each cached by input hash like `summarize.py` does today:

| Pass | Input → output | Model | When |
|---|---|---|---|
| **A. Document card** | one document → type, body, date, summary, entities, money, commitments, initiatives mentioned, goal ids, each with a page/quote | small, cheap | once per document version |
| **B. Meeting summary** | (existing) meeting docs → `MeetingSummary` | as today | backlog first: 108 meetings waiting |
| **C. Resolve & cluster** | new mentions + current initiatives → "same as X" / "new initiative" suggestions | strong | nightly. **You approve** merges and new initiatives in a review queue, the same way `goals.yaml` is curated today |
| **D. Initiative dossier** | all evidence for one initiative → what it is · why it matters · **what happens if it doesn't happen** · cost & household impact · who decides · status · next decision & date · how it's tracked over time | strong | when new evidence arrives |
| **E. Alignment report** | goals × initiatives × meetings × money → see below | strong | monthly, plus a year-end review |
| **F. Ask** | question → hybrid search (Postgres full text + `pgvector` on chunks) narrowed by the graph → answer with citations | strong | on demand |

*Pass E answers "is the effort lined up with the strategy?"* It works from counts, with the model only writing the commentary:

- **Coverage:** for each goal, how many meeting minutes/items, decisions and dollars it got in a period, and when it last showed up.
- **Stalled:** goals with no evidence in N months, or a promised deliverable whose date has passed.
- **Off-plan:** initiatives taking a lot of meeting time or money that aren't tied to any written goal. (Not bad in itself. It can mean the goals are out of date.)
- **Promises kept:** "next year we will…" in annual report year N, checked against year N+1.
- **Moving the needle:** each initiative tagged against a short, published outcome rubric (*safe · financially sustainable ·
  well-run & cost-efficient · good schools & services · livable: housing, open space, community*), with a real metric
  wherever there is one (tax rate, levy headroom, free cash, response times, enrolment, housing units / SHI %).
  Show evidence and trends. **Don't** give a single score; that's where neutrality breaks down.

*Rules that keep it trustworthy* (follows from roadmap item 1, Q5):

- Every AI claim carries its source (document ID + page, or transcript timestamp). If a claim has no source, it isn't shown.
- Raw facts (votes, dollars, dates) come from structured fields, not free text the model wrote.
- Separate "the record says" from "analysis", and label the analysis.
- The model *proposes* initiatives, merges and goal links; you *approve*. Approved links are stored, so they don't drift when a model or prompt changes.

### Rough size and cost

~5,000 live files, of which maybe 1,500–2,000 survive triage. Annual reports run to hundreds of pages each × 13 years.
Order of magnitude: **tens of millions of input tokens** for the one-time backfill of Pass A. That's affordable
on a small model and wasteful on a large one, so pick the model per pass: small for A (extraction), strong for C–F
(judgement and writing). Use batch APIs for the backfill. After that, the nightly additions are small.
Check current pricing before the backfill run and set a token budget in config.

### Challenges

1. **Noise.** Most files are forms, flyers and notices. Triage has to work well, or the graph fills up with junk.
2. **Scans.** Older material needs OCR, and OCR'd tables (budgets) are unreliable. For numbers, prefer DLS/Databank, which we already import.
3. **Entity resolution is the hard part.** "Main St project", "Route 30 reconstruction" and "the Main Street job" are the same thing;
   two people may share a surname. Without the review queue, this goes wrong quietly.
4. **Versioning.** The town replaces files (revised agendas, final reports). Keep every version (we already hash content) and say which one a claim cites.
5. **"Why it matters" is analysis.** Keep it to consequences the record states (deadlines, grant expiry, state mandates,
   cost escalation, safety findings) and label anything beyond that as analysis.
6. **Load on the town's server.** Stay at the 3-second pace, run the backfill overnight, and cache everything.

### Proposal: phases, smallest useful first

| Phase | Build | You get |
|---|---|---|
| **0. Use what we have** · `done` | Run Pass B on the 108 unsummarised meetings; let topics start to fill | Topics and digests that actually work, before adding more sources |
| **1. Catalog** · `building` | `civicplus_documents` adapter (list + triage only) + an Archive Center lister + a `/documents` page to browse and search the catalog | A complete, searchable index of everything the town has posted, with types, bodies and years |
| **2. Annual reports** · `done` | Download + OCR 2013–2025; Pass A per department section; pull out metrics and commitments | Department profiles ("how the government works"), 13-year trends, a promises-kept list |
| **3. Plans → goals** | Read the plans and studies; the AI drafts entries in `goals.yaml` for you to approve | A strategy frame wider than one Select Board year |
| **4. Graph + dossiers** · `done` | `entities`/`mentions`/`edges`, Pass C review queue, Pass D dossiers on topic pages | "Catch me up", "why it matters", "what if it doesn't happen", with sources |
| **5. Alignment + Ask** | Pass E monthly report, Pass F `/ask` | Effort vs strategy, and questions answered with citations |

### Open questions for you

1. Phase 0 before Phase 1? I'd say yes: the existing backlog will show what the AI layer needs before we pour in 5,000 more files.
2. Which AI provider for the backfill? (`providers.py` already does Gemini / Claude / OpenAI / Claude Desktop.) Is there a monthly budget cap?
3. How much curating will you do? The review queue (Pass C) needs a few minutes a week from you to stay accurate.
4. The outcome rubric (safe · sustainable · well-run · schools/services · livable): is that the right set of five, and should it be published as part of the methodology page?
5. Police logs, permits and inspections as statistics feeds: in scope, or parked?

### Next steps

1. ✅ Phase 0 (2026-12-08): 81 meetings summarized (Haiku/Opus agents), 52 topic pages built from them.
2. Phase 1 (building, 2026-12-08): `doc_catalog` table ([0008](db/migrations/0008_doc_catalog.sql)), `civicplus_documents` adapter
   ([civicplus_documents.py](worker/towndigest/adapters/civicplus_documents.py)), rules + Haiku triage hand-off
   ([catalog.py](worker/towndigest/catalog.py), `towndigest catalog --export/--import`), and `/documents`.
   Listing is limited to the last ~5 years (`min_id: 1500`, ~5,100 IDs, ~4,000 live files); lower `min_id` later to go further back.
   Reading is built: `fetch_per_run` downloads rows marked keep (must-read first), stores them as `catalog_doc` documents
   (text, page images, and the original PDF for must-read), links a file another source already stored instead of copying it,
   and skips non-PDFs (`doc_catalog.fetch_status` / `fetch_note`). It is off (0) until the catalog is reviewed.
   Listing and Haiku triage are done (2026-12-08); reading is started by hand from the admin page.
   **Reading is split in two (2026-12-08):** the documents source only downloads, at the site's pace, into a read queue
   (`ocr_jobs`, [0011](db/migrations/0011_ocr_jobs.sql), [ocrqueue.py](worker/towndigest/ocrqueue.py)). The `ocr` service
   (`towndigest ocr-worker`) reads the queue: `OCR_JOBS` files at once per container, `OCR_PAGE_THREADS` scanned pages
   at once per file, one single-threaded Tesseract each; more containers with `docker compose up -d --scale ocr=N`.
   Jobs are claimed with `FOR UPDATE SKIP LOCKED` and a 15-minute lease renewed every page, so a dead worker's job
   goes back to the queue (3 attempts). Must-read files go first. The admin page shows the queue and each worker.
   `ocr_inline: true` on the source reads right after download when no OCR service runs.
   **First full read done (2026-12-08):** 4,153 rows sorted, 1,508 marked keep; 1,257 read (799 text, 239 mixed,
   217 OCR), 113 linked to existing documents, 134 skipped (mostly non-PDF: 45 budget spreadsheets/decks among them),
   9 gone from the site. One file (1096, ConCom plans 2020) is truncated on the town's server. 1,086 OCR pages are low
   confidence (315 of them in 64 must-read documents). ~1.9 GB on disk.
3. Pass A (building, 2026-12-08): `DocumentCard` in [schemas.py](worker/towndigest/ai/schemas.py), prompt `CARD_SYSTEM`,
   `document_cards` table ([0012](db/migrations/0012_document_cards.sql)) and [cards.py](worker/towndigest/ai/cards.py).
   One card per part: long documents are split at page markers into ~60K-character parts (an annual report is 7-9).
   A card has one section per department/board, each with staff, metrics, money, commitments, accomplishments,
   challenges, initiatives and goal ids. Every metric, money item, commitment and initiative cites a page and a verbatim
   quote; `towndigest cards --validate` and `--import` reject a card whose quote isn't on the cited page, or whose number
   isn't printed in its quote (no computed totals). A number read from the page image because the OCR text is garbled is
   kept with `read_from: page_image`, so the site can say so.
   Part hashes cover only that part's text (spacing ignored), and carded page ranges are kept, so re-reading a document
   with OCR re-cards only the parts whose pages changed.
   Hand-off to Haiku agents like triage: `towndigest cards --export DIR --doc ID` → `card-out-*.json` → `--import`.
   **Done for the 2023-2025 annual reports (2026-12-08):** re-read with OCR (13-17 scanned table pages each), 28 parts,
   198 sections, 920 figures (28 read from page images), 152 commitments, all quote-checked. Cash totals disagree
   between the Accountant and Treasurer pages in each year; the cards keep both. **2013-2022 reports carded too (2026-12-08/09)**:
   all 13 reports, every page, 95 parts; the topic ids the readers made were all decided in the review queue (checked
   2026-12-11). Still to do: an API provider path for nightly cards, merging a section split across two parts, and a
   page that shows cards (the document reader shows a card's notes per page only to editors).

---

## 3. Text from scanned documents, as a service

### Idea

Some PDFs the town posts are scans: page images with no text layer. Today `pdf_to_text` ([textutil.py](worker/towndigest/textutil.py))
uses `pypdf`, which returns nothing for those pages, and the meeting is quietly summarized as "no readable text".
Make "get the text out of any PDF" one capability of the app, so that the same code can be used by:

- the adapters, automatically, while ingesting;
- you and Claude Desktop, when processing summaries on this Mac;
- later, an MCP server ([section 4](#4-mcp-server-let-claude-work-on-the-town-data-directly)).

### Why

- **It already happened.** In Phase 0 (2026-12-08), both Cemetery Expansion Committee minutes (Sep 24 and Oct 8) were scans.
  They were read only because a Haiku agent turned the pages into images and read them by eye. That worked well. It even
  caught a 3.02 vs 3.20 acre mismatch between the minutes and the attached map. But it was a one-off script in a temp folder.
- **Phase 2 depends on it.** The older annual reports (2013 onward) are likely to be mostly scans.
- **It fails silently today.** A scan looks like a normal document with an empty body.

### Proposal: three tiers, cheapest first, per page

| Tier | How | When | Cost |
|---|---|---|---|
| 1. Text layer | `pypdf` (as now) | always first | free |
| 2. OCR | `pdftoppm` (poppler) → Tesseract, or `ocrmypdf` | a page gives back fewer than ~20 words | free, ~1–3 s/page on CPU |
| 3. Vision model | page image → a small vision model (Haiku / Gemini Flash) through `providers.py` | OCR confidence is low, or the page is handwritten, rotated, or a table/map | ~cents per page |

- **One function, per page.** `extract_pdf(data) -> ExtractResult(text, pages=[{n, method, words, confidence}])`.
  Mixed documents are common (typed minutes + a scanned attachment), so decide per page, not per file.
- **Record how the text was got.** Put `text_method` (`text`/`ocr`/`vision`/`mixed`), the OCR page numbers and the mean confidence in `documents.meta`.
  The meeting-summary prompt then adds a caveat automatically ("read from a scan; names and numbers may contain errors"),
  and the web app can show a small "scanned" badge next to the source.
- **Keep the images.** Save page PNGs under `data/<town>/raw/pages/<doc_hash>/` only for tier-2/3 pages, so that a human or Claude can check a reading against the page.
- **Never fail silently.** If all three tiers give back nothing, set `meta.unreadable = true` and skip summarizing,
  instead of writing a "no readable text" summary.

### In the worker container

- `apt-get install poppler-utils tesseract-ocr tesseract-ocr-eng` (+ `ocrmypdf ghostscript` if we use it) in [worker/Dockerfile](worker/Dockerfile).
  That adds roughly 100–150 MB to the image.
- PDFs from the town are untrusted input. Run OCR in a subprocess with a timeout and a page cap (e.g. 300 pages), and with no shell.
- **Backfill command:** `towndigest extract --missing` re-reads every document whose body is near-empty (now 2 known) and every PDF with
  pages under the word threshold. If the text changes, the document's hash changes, and the meeting is re-summarized on the next run.

### Ways in (so Claude Desktop and others can use it)

1. **CLI, now:** `docker compose exec worker towndigest extract <file-or-url>` prints the text and per-page methods as JSON.
   This works from Claude Desktop today, with no new ports.
2. **HTTP on the worker API (:8077):** `POST /extract` (PDF upload or URL; returns JSON) and `POST /documents/<id>/reextract`.
   The API only listens on the Docker network today. To call it from the Mac, publish it on `127.0.0.1:8077` only,
   and require the same shared token the web app uses before it goes beyond localhost.
3. **MCP tool:** `extract_pdf_text`, in section 4.

### Open questions

1. Tier 3 provider: Haiku via the Claude API, or Gemini Flash (already configured)? Or should tier 3 be "hand it to Claude Desktop" only, with no API cost?
2. `ocrmypdf` (more robust: deskews, rotates, writes a searchable PDF) or plain `pdftoppm` + `tesseract` (smaller image)?
   Plain is enough to start with. Switch if the annual reports come out poorly.
3. Store the searchable PDF that `ocrmypdf` produces, so the site can link to a text-selectable copy?

### Status (2026-12-08)

Shipped:

1. ✅ `extract_pdf()` ([textutil.py](worker/towndigest/textutil.py)): text layer first, then poppler + Tesseract per page, with automatic page rotation.
   Every PDF adapter records `text_method`, `ocr_pages`, `ocr_confidence`, `low_confidence_pages` and `empty_pages`/`unreadable` in `documents.meta`.
2. ✅ OCR packages in the worker image, `towndigest extract <file|url>`, and `towndigest extract --missing | --doc ID`.
   The first backfill read 4 documents that had been stored empty: the two cemetery minutes, the Oct 17 Special Town Meeting minutes
   and the Regional Dispatch agreement. OCR confidence was 92–96%.
3. ✅ OCR text changes the meeting's summary input hash, so re-read scans get re-summarized. Summary prompts label OCR'd documents
   and add a caveat. Meeting pages and the goals page show a "scan" badge.
4. ✅ Tier 3, the Claude Desktop way: images of pages below 80% confidence (or with no text) are kept under
   `data/<town>/raw/pages/<hash>/`, and `meta.page_images` points to them. The `town-reader` agent (Haiku,
   [.claude/agents/town-reader.md](.claude/agents/town-reader.md)) checks just those pages.

Storage policy (2026-12-08): ordinary documents keep only their text (the originals stay on the town's site);
must-read documents also keep the original PDF, as `raw/pages/<hash16>/original.pdf` (`meta.original_pdf`).
Page images are 150 dpi JPEGs (~170 KB a page). Ordinary documents keep images of hard-to-read pages only, at most 20.
Must-read documents keep every scanned page with no cap: `high_value: true` on a source (annual reports, Town Meeting),
or `doc_catalog.high_value` (set by rules for annual reports, plans, budgets, audits and warrants, by Haiku triage, or by hand).
Estimate for the 5-year catalog (~4,000 files listed, ~1,400 read, ~650 must-read): catalog ~5 MB, text ~150-200 MB,
page images ~0.5-3 GB (~50 MB per fully scanned 300-page annual report), must-read originals ~2-6 GB. Plan for ~6-10 GB.

Parked until Phase 2 shows the need: tier 3 through an API vision model in the worker (open question 1), and `ocrmypdf` searchable PDFs (question 3).
Known gap: `--missing` finds documents that are short or flagged. A long typed PDF with a scanned attachment needs `--doc ID` until the Phase 1 catalog re-checks every PDF.

---

## 4. MCP server: let Claude work on the town data directly

### Idea

The Claude Desktop hand-off is file-based today. The app writes prompts to `for-claude/`, Claude writes JSON to `inbox/`,
and an import step loads it. In Phase 0 that meant ad-hoc scripts (build prompts → validate → copy → import).
An MCP server in the worker would make these steps tools that Claude Desktop (or any MCP client) can call directly.
It would also be the base for later public uses ("ask the town data", [section 2](#2-town-knowledge-base-ingest-everything-connect-the-dots) Pass F).

### First tool set (local, for you)

| Tool | Does |
|---|---|
| `list_meetings_needing_summary(since, until)` | what `meetings_needing_summary` returns |
| `get_meeting_prompt(meeting_id)` | the exact prompt the app would send (system + context + goals + known topics + documents) |
| `submit_meeting_summary(meeting_id, summary)` | validates against `MeetingSummary` and stores it (same path as `import_from_claude`); returns errors to fix |
| `extract_pdf_text(url or document_id)` | section 3's extractor; returns text + per-page method, and page images for low-confidence pages |
| `search_documents(query, board?, since?)` | full-text search over documents and summaries |
| `get_goals()` / `get_topics()` | the goals and topics, for tagging |

This would have made Phase 0 a loop of three tool calls per meeting, with no scratch scripts.
It also lets subagents (Haiku for bulk summarizing) do the same work through tools.

### How

- Python MCP SDK, inside the worker package (`towndigest mcp`), so it reuses `db`, `schemas` and `summarize` directly.
- **Local first:** run over stdio from Claude Desktop with `docker compose exec -i worker towndigest mcp`. Nothing is exposed on the network.
- **Later, remote:** streamable HTTP behind the web app's auth, with read-only tools only (search, get, goals), for other people's clients.
  The write tools (`submit_*`) stay local.

### Open questions

1. Read-write for local use (submit summaries, re-extract) and read-only for anything remote: is that the right split?
2. Should the remote version be public (residents asking their own Claude about the town) or just for you?

### Next steps

1. Build after section 3's extractor, since `extract_pdf_text` is one of the tools.
2. Start with `get_meeting_prompt` + `submit_meeting_summary` + `extract_pdf_text` over stdio, and use it for the next batch of summaries.

---

## 6. Visual language: icons, colors and badges that read at a glance

### Idea
Text-heavy pages (Your government, meetings, decisions, department cards) should let people recognise before they read:
an icon per board and department (police, fire, library …), an icon and pale tint per topic area, one status palette with a
glyph for every color, small shapes for amounts (bars, seat grids, vote dots), and tap-friendly tooltips for meaning.

### Why
Board names are the most-repeated nouns on the site and have no visual identity; colors mean different things on different
pages (red = "Must know", "Hot", "Challenges", "dropped"); and the "?" tooltips may not open on an iPhone tap.

### Proposal
Full plan, principles, icon map, palette and page-by-page changes: [docs/visual-language.md](docs/visual-language.md).
Phase 1 foundation (Lucide icons, `lib/visual.ts` registries, `BodyIcon` / `AreaChip` / `StatusPill` / `Legend`, `Help`
on the `popover` attribute, one color palette) → Phase 2 Your government, Who serves, Get involved → Phase 3 Meetings,
Decisions, Home → Phase 4 topic and meeting pages, goals, documents, search → Phase 5 review on desktop and phone.

### Open questions
Lucide vs. a warmer icon set; same visuals in Simple and Research; pale tints for topic areas or icons only
(recommendations in the doc, §8).

---

## 7. Schools money and the December 2026 refresh: finish what's open

_Updated 2026-12-11._

### Done
- Schools steps 1-4: `schools.yaml` fixes from the Dec 9, 2026 packet; the monthly expenditure report parsed into
  `expenditure_reports` / `expenditure_lines` (committed c6c123d); a page per K-8 school (`/schools/<id>`: people,
  programs, building, special education, this year so far); the one-page FY28 proposal (`/schools/budget/fy28`), linked
  from /schools and the school budget topic.
- Dec 9 School Committee meeting re-summarized from its transcript: the Committee voted 5-0 on Dec 9 to support the
  $26,893,215 FY28 budget (not Jan 13). The school budget topic page was rewritten to match.
- Nine meetings summarized and imported (Housing Authority Sep 21 and Oct 19, Stewardship Nov 12 and Nov 30, Select
  Board Sep 15 and Nov 17, Planning Board Nov 16, ZBA Nov 18, Personnel Board Sep 8). No meeting with minutes or a
  transcript is left without a summary.
- Document cards for the short high-value documents (up to 4 parts): batches 0-38 of 57 written and validated, in
  `data/southborough-ma/work/2026-12-11-refresh/cards/` (`batches.txt`, `BRIEF.md`). All agents stopped after batch 38.

### Left to do
1. ✅ **Commit** the schools steps 3-4 work (committed e05a12f and a19a4ae).
2. **Rebuild** the worker and web Docker images so :3000 and the nightly run pick up the new code.
3. **Cards:** run batches 39-56 (one `town-reader` Haiku agent per batch, about 6 at a time: 14 at once hit the
   5-hour usage limit). Then `cards --validate` every `card-out-*.json`, spot-check, and `cards --import`.
   Nothing has been imported yet.
4. **Reconcile the proposed topic ids** from the cards and summaries: public-safety-complex / -facility / -building
   (one building, merge), causeways, hazard-mitigation-plan, historic-preservation, climate-action-plan,
   emc-i495-campus, economic-development-plan, townhouse-renovation, fy27-town-budget,
   village-business-district-wastewater, roadside-vegetation-management, police-staffing, hipaa-data-privacy,
   local-revenue-options, financial-management-review; discovered topics housing-authority-operations,
   planning-board-general, zoning-board-general. Possible new topic: town pool / indoor community center (2020 survey).
5. **Topic pages:** rewrite the ~85 stale topic pages (`town-writer` Sonnet), read one against its evidence, import,
   `topics rank`. Check these source conflicts before a page states either figure: FY22 audit OPEB contribution
   ($5,075,423 required vs $1,854,815 paid); 2026 warrant Art. 13 road totals ($22,255,000 / $22,225,000 / $25,000,000);
   Housing Production Plan, SHI homes lost at 120 Turnpike (15 vs 60); FY25 budget brief free cash ($1,602,386 vs $2,339,466).
6. **Catalog fixes:** doc 362 is the state finance glossary, not a budget; doc 204 "2024 ATM Warrant" is the
   April 7, 2025 warrant; docs 176/177 and 197/198 and 236/237 are duplicates; doc 312 has a broken 65 MB text layer; doc 281 "2017 Annual Report" is the stormwater (MS4) permit report.
7. **Later, optional:** the longer high-value documents (5+ parts, set aside in `cards/later/`, about 390 parts);
   ~60 meetings flagged only because an agenda was re-fetched (they already have minutes or transcripts).
8. **Schools step 5:** strategy → investment → results (MCAS, rankings) for the district and each school.

---

## 9. What's next: everything left, in order

_Written 2026-12-11. Section 7 is the short-term list; this is the whole picture. Done so far, for reference:
collection and catalog, OCR, meeting summaries, document cards for all 13 annual reports (2013-2025), department
histories and "did it do what it said" (/government), topics with dossiers, ranking and the Five, Money, Schools
(incl. school pages and the FY28 proposal), /who-serves, the MCP server, the visual language, editor curation._

### A. Finish and keep it running (do first)
1. **Section 7 items 2-6:** rebuild the Docker images and run `towndigest migrate` (0029-0032 plus the schools
   migrations); card batches 39-56, validate, import; reconcile the proposed topic ids; rewrite the ~85 stale topic
   pages; catalog fixes.
2. **Nightly summaries are failing:** the Gemini summaries hit 503s on 2026-12-11. Add a retry with back-off and a
   fallback provider, or the nightly run silently falls behind again.
3. **Topic areas:** confirm or change the 71 proposed groupings (Admin → Topics → Grouping). Yours to decide.
4. **Curation follow-ups (small):** a unit test for the key-number label refresh after a correction
   (`corrections._refresh_sources`); uploading pictures through the MCP tools (site only today).

### B. Make topic pages more reliable

- **Unfinished (2026-12-13): rewrite every topic page with sentence sources.** The dossier format now lists the evidence
  behind each sentence and a role per key number (docs/ui-review-2026-12.md step 6). fy28-town-budget is imported. The
  other 96 are exported to `data/southborough-ma/work/2026-12-13-topic-sources/` in 22 batches (`batches.json`):
  batches 0-11 written by town-writer agents (39 topics, all validate), **batches 12-21 not
  run, nothing imported**. Agent brief, pre-import checks and the figures Dan should decide are in that folder's
  `BRIEF.md`. Run 2 agents at a time.
5. **AI decision-path pass per topic:** the "who decides / steps ahead" strip is pieced together from votes and next
   steps in meeting summaries, so some steps are loosely related. A `town-writer` pass that writes the path from the
   topic's evidence, every step cited, checked by a validator. Recommended next build: no decisions needed.
6. **Document cards, remaining pieces:** an API provider path so new documents get cards in the nightly run; joining a
   department section split across two parts; a reader-facing view of a document's card (today editors see it per page).
7. **Longer high-value documents** (section 7 item 7, ~390 parts: Master Plan, Water CIP and others), when the usage
   budget allows.

### C. Goals and strategy (Phase 3 and 5 of section 2)
8. **Per-goal running summary:** roll goal-tagged meeting items, cards and topics up into a short "where it stands"
   per Select Board goal on /goals.
9. **Plans → goals (Phase 3):** read the town's plans and studies (Master Plan, Housing Production Plan, Open Space
   and Recreation Plan, Hazard Mitigation, Climate Action) and draft goals for approval. Needs you to pick which plans
   count and how they sit beside the Select Board's yearly goals.
10. **Schools step 5:** strategy → investment → results (MCAS, rankings) for the district and each school; school-level
    MCAS; the Algonquin FY28 recommended budget.
11. **Alignment (Phase 5, Pass E):** a monthly report on whether the town's time and money match its goals.
12. **Ask (Phase 5, Pass F):** an `/ask` page that answers residents' questions with citations, on the MCP read tools.
    Needs a decision on public access and cost limits (section 4, open question 2).

### D. Audiences (section 1)
13. Household tax impact next to every tax figure; "What can I do?" on open topics (comment by, attend, contact, apply
    for a seat); interest lenses on the home page; follow a topic or board and get updates (section 1, open question 4).

### E. Waiting on you
- Databank, Schedule A and SHI exports for /about.
- Section 1 open questions (audience, influence, following) and section 2 open questions 4-5 (outcome rubric,
  police logs and permits as statistics feeds).
- Money page gaps: CPA, water and Algonquin regional debt need their source documents.

---

## 11. Visit analytics: what residents look at, what nobody sees

_Added 2026-12-13. Status: `idea`._

### Idea
Today only topic pages count readers (`topic_views_daily`, unique readers per day, feeding up to 10 points of "reader
interest" in the score; `web/src/lib/views.ts`, `worker/towndigest/rank.py`). Widen that to every kind of page, then use
it two ways: show residents what is getting attention, and show editors where attention is missing.

### What to count
One privacy-safe view event per page kind and item, same method as today (daily salt, hashed viewer, Do Not Track and
Global Privacy Control honored, bots and editors skipped, no accounts, nothing personal stored):
- Topics (already done), decisions, meetings (and a meeting item), documents (and the page read), budget pages and
  budget documents, goals, `/schools` and each school page, Algonquin, /who-serves, /government departments.
- Also useful, still anonymous: searches typed (terms only, no IDs), what a "What can I do?" or follow click leads to,
  and the quoted passages and key-number source links people open.
- Needs a generic table, e.g. `page_views_daily (town_slug, kind, item_id, day, uniques)`, next to the topic one.
  The topic table can stay as is or be folded in.

### Use 1: bubble up what's hot (for residents)
- A "Hot right now" strip on the home page: the items with the biggest jump in unique readers over the last 7 days
  versus their own normal, across kinds (a topic, a decision, a budget document, a school). Show the kind icon and
  word, never a bare count. Needs a floor (like the current 25 readers in 14 days) so a handful of visits can't
  surface anything.
- "Recently viewed by others" and "most read this week" on topic, school and budget pages.
- Ranking: extend reader interest in `rank.py` / `priority.ts` (kept in step) from topics to other ranked lists, with the
  same cap so attention never outweighs what the record says matters.

### Use 2: see what's being missed (for editors)
- A coverage view in Admin: each Select Board goal and strategic initiative (`goals.yaml`, /goals) next to its
  readers, its meeting and document activity, and the date it last moved. Flag the ones with real activity and few
  readers ("important, unseen") and the ones with readers and no activity ("people care, nothing is happening").
- Goals with no views at all in 30 days, and topics tagged to a goal that nobody opens, become a to-do list for what
  to feature, rewrite or promote (Five boost, home page placement, newsletter).
- Trend lines per kind and goal so a board can see whether a push on an issue changed attention.
- Optional later: a MCP read tool (`attention`) so Claude can answer "which goals get no attention?"

### Challenges
- **Small town, small numbers.** A few hundred readers means noisy ranks and, worse, a possible way to single people
  out. Keep a minimum count before showing anything, show ranges not exact counts, and never show per-person paths.
- **Popularity is not importance.** A sewer-bill scare out-reads a zoning bylaw that matters more. Show attention
  beside importance, and keep the cap on how far it can move the score.
- **Gaming and bots.** Reuse the bot filter, one count per viewer per day, ignore editors. A shared link spike should
  count once per person, not once per refresh.
- **Privacy promise.** Say what is counted on the About page. No cookies beyond the existing random viewer id, no
  third-party analytics scripts, no IP storage. Delete raw hits after a day (as now); keep only daily counts.
- **Feedback loop.** Hot items get more visits because they are shown as hot. Rank the jump against an item's own
  baseline and decay it quickly.

### Proposal: smallest useful first
1. Generic page-view table and a `recordView(kind, id)` for meetings, documents, budget, goals and schools; reuse the
   existing skip rules. Counts only, nothing shown yet.
2. Admin → "Attention" tab: goals and initiatives against readers and activity, flagged as above.
3. "Hot right now" on the home page with the floor and cross-kind ranking; extend `rank.py` and `priority.ts` together.
4. Per-page "most read this week" and the search-terms report.

### Open questions for you
1. Which goes first, the editor view (goals nobody sees) or the public "Hot right now" strip?
2. Show readers publicly (ranges, "popular this week") or only use them to order things?
3. Minimum readers before something can surface (25 in 14 days today; same for other kinds?)
4. Should the Select Board get a periodic attention report on its own goals?

---

## 12. Under the radar: what matters but isn't getting attention

_Added 2026-12-14. Status: steps 1-4 built 2026-12-14 (step 4: stakes vs attention scores and Home's "Under the radar" band, weekly picks; editors pin and hide in Admin → Topics → Under the radar) (project sweep, `/development`; gaps and questions on topic and board pages; capital ledger and `/capital`, 400 rows FY14-FY28 from warrants, minutes, Advisory and annual reports); step 5 `idea`. Ledger gaps: FY26 table amounts (annual report 2025 pp. 99-101 have no text layer), FY18-FY20 thin, 2014 report p. 94 not read. Design: [docs/blind-spots-design.md](docs/blind-spots-design.md)._

The Five shows what's hot. This shows the other half, in three kinds:
- **Quiet but consequential:** high stakes, low attention. Example: 60 apartments at 0 Southville Road, hidden inside the
  MBTA Communities topic.
- **Information gaps:** what the record doesn't answer yet, each turned into a neutral question for a board.
- **Deferred consequences:** a capital ledger tracking requests by year, deferrals, items that come back larger, and an
  end-of-life chart from assets.yaml.

Build order:
1. Development pipeline: address-first project topics, a permit-filing sweep, and `/development`.
2. A `gaps` table plus "questions the record doesn't answer yet" on board and topic pages.
3. Capital ledger and the `/capital` page.
4. Stakes score and the rotating "Under the radar" home band.
5. Feed §11 attention data into the attention score.

---

## 13. Speakers in enhanced transcripts: what's left

_Added 2026-12-17. Built: speaker names by voice match plus a Haiku digest, roles at each meeting from rosters, board
pages, minutes and schools.yaml (`speaker_roles.py`, `attendance.py`), agent roles with checked quotes, roles on the
meeting page and in the summary input, the nightly `roles` step, and editors fixing names and roles on
`/meetings/<id>?edit=1` (`speaker_edits`). Runbook: docs/manual-processes.md._

1. **Who spoke on each item, by role (small to medium, no AI).** Each summary item's Main voices as "3 residents, the
   applicant's engineer, 2 board members" from the role kinds and the item's time window, and the Headlines fact
   strip's "residents who spoke" counted from the transcript instead of read off the summary.
2. **One record per person (larger, later).** A `people` table with known spellings ("Debbie / Deborah DeMuria",
   "Houlihan / Hoolahan") that links speakers, roster seats, board-page members and minutes attendance, so matching
   stops being by name. Allows a person page from `/who-serves`: seats held, meetings spoken at. Worth it once people
   search by person.
3. **Open naming doubts (needs a listen):** Dec 14 Planning Board (meeting 630): SPEAKER_19 is named Chris Teaser
   but introduces himself as "Chris Heisler with Kittleson and Associates"; SPEAKER_03 is voice-matched to Alan French
   but runs the meeting like the chair; SPEAKER_09 (John Vardalini Jr) rests on a voice match only. Fix them with
   "Fix who is speaking".

## 14. Town Meeting article by article

_Added 2026-12-19. Status: steps 1-3 built 2026-12-19 (tables, readers, back-fill of 7 meetings; article view on the meeting page; certified results from the clerk's minutes for Oct 2026 and April 2026, Art. 30 of April missing); steps 4-5 open. Design: [docs/town-meeting-design.md](docs/town-meeting-design.md)._ Each warrant
article with every board's recommendation (count, source, changes), the debate pulse for and against, amendments and
the outcome (method, threshold, count), plus "does the town follow its boards?" across meetings. Steps 1-3 (warrants,
Advisory reports, clerk results; mostly rules) need no transcripts; Pass T reads the transcripts once the Town Meetings have
enhanced transcripts.

---

## Inbox

- _(drop ideas here, one line each)_
- Create an ability to add comments to items within the interface. So this could be to a topic or a meeting or different information, think of it as a way to allow for adding context, whether it's adding additional data or correcting the record. I should also think about how the that information kind of think through what to do if there's a conflict between the common that's added over time if other more accurate information keeps coming up when does what wins out but the goal is to be able to comment and change a summary or change a topic notes or a timeline or something right to allow us to provide context
- For the simple mode, look at ways to pare down information a little bit more simply. So for example, maybe we don't have citations and references where things were found or where data points found in regular simple mode. So we can remove all that and remove the sourcing links or, you know, and maybe hide it behind like more info or something or But the goal would be to remove the noise, so all that information doesn't need to be on there. Similar for the under the radar, you know, the sourcing could come off and maybe the meetings where it's heard from On the topics page, there might be maybe there's a way to simplify how the search bar and the buttons for the categories are. Also Maybe make the most active the default view there versus by area so they can see all the issues by default and then switch over to area if as a secondary option, but look at how the description on topics the search bar the buttons and clean that up so it's a little bit more condensed or a little bit you know more of a tidy user experience.
- Summary of meetings needs to be a bit better on meetings allowing for either sectioned write up/overview of the meeting aligned to the chapters identified through meeting.  Want to come up with a format by meeting topic/section to show summary of what was discussed, was there a vote and result, outcomes from conversations, things to know from conversation.  So taking into account the packet transcription from meetings, you know, I want to write that better summary so the sections, you know, have some structure to them so we can think about it from a standpoint of what's this the overview, what's the discussion, major points, risks and outcomes. So a user can read and understand what occurred within a meeting. If there's a better way you think to organize that let me know but think of it as a reader of this is trying to understand okay how do I break the meeting into those different areas how do I then read the summary but also you know below have the sections for I can watch the video of that section as well if needed. If we have enhanced transcription for that section as well or for the meeting and who the speakers were and how long they spoke we can include that as well from some of the advanced or enhanced transcription is available, which is the whisper and processing that occurs on some meetings. But the overall goal here is to have better insight into the meeting flow and outcomes and so someone reading this can figure out what's what's going on in the meeting.
- Instead of the decisions window, let's maybe move Almost create a section called headlines, which has the spirit of the decisions are really around, I think, meetings. And I wouldn't want to reprocess all the meetings, but the goal would be in the meetings processing we create a headline that has almost like what you'd have on a blog or a newspaper that kind of summarizes or entices someone to read the spirit of what's in the meeting An example is fire station completion slips to April as resident questions architect fee or Auto shops overdue permit held until January's chair raises wider site plan problems. So the goal of this would be to create a headline for the meeting and then provide a way almost like to to to view the meeting information, but more in like a headline, where you can thenhen click on a meeting and see the meeting summary as more of the main item and then information, maybe major data points, outcomes, speakers and things like that as part of the the headline. This I think will be more useful so it allow a user to keep track of meetings that have occurred and major events that are happening. You know, maybe it could also include one article for the current day, which has a summary of things that are being discussed or meetings for the current day. So think of it almost as here's what's happening, here's, you know, a summary of the agendas and information that's already collected. So the spirit of this is really to provide more of like a storyboard view that's sorted by the most recent stories first allows you to search you know by keyword in an efficient way, maybe allow us to sort or see, you know, different committees in a in a simple way. And I don't want to overwhelm this page, I like it to be simple. So the dates and recency and the what and the searching would be important. We would then be able to see the headline, the starting of a summary, you know, which we have in the meeting notes, and then the information that may be important to a user, right, that's looking to stay in tune to what's happening in in the meeting
- For the top five in cards that have the attribute for the biggest dollar value. Let's change that and make it something along the lines the most important number. So that should be the latest number we have. So if we're doing a budget, the latest budget amount that's being budgeted, if there's revenue on a project, it should be the revenue. If it's the cost of a plan, the cot the the latest cost figure. So the goal instead of the biggest dollar VAT figure, which seems to be misleading a lot of times. I wanna come up and approach the show again that total budget, total revenue, total cost of a project, show the latest information and that way it's more aligned to a relevant number to the project or topic.
