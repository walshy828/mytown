# Site search: design

Status: steps 1–2 built 2026-12-09 (see §7–8); pages, boards and suggestions built 2026-12-22 (§9); people next (§10);
advanced filters and the search log proposed.

## 1. What we have today

| Piece | Where | State |
|---|---|---|
| Full-text index over every document page | `doc_chunks.tsv` (GIN), 59,366 passages from 1,680 documents | built for topic sweeps; "Costco" finds 1,015 passages in ~180 ms |
| Ranked search across pages, meeting summaries and cards, with snippets, board/date/topic filters | `search()` in `worker/towndigest/mcp_server.py` | MCP only; the site can't call it |
| Meeting summaries (106), document cards (123) | `meeting_summaries.summary`, `document_cards.card` (jsonb) | searched with `to_tsvector(...)` on the fly: no index (~110 ms now, grows with every meeting) |
| Topics (71) with `search_terms`, aliases, brief, dossier | `topics` | no text index; the `/topics` page filters by area only |
| Evidence linking content to topics | `topic_mentions` (1,788 accepted; `meeting_id`, `document_id`, `page`, `quote`) | this is what lets a search hit roll up to a topic |
| People | `summary.people[]` in each meeting summary: 889 mentions, 420 distinct names | names only, per meeting; auto-caption misspellings and first-name-only rows ("Mark") |
| Document title search | `/documents?q=` | titles only |

So the engine is mostly there. What's missing is (a) indexes on summaries, cards and topics, (b) a people index,
(c) a web API over the same query, and (d) the UI.

## 2. How search fits the site

One query, one results model, three entry points.

### 2.1 Global search: the header box and `/search`

- A search box in the header on every page (an icon on phones that opens a full-width field). `/` focuses it.
- Enter goes to `/search?q=costco`. Typing shows a short dropdown of **quick hits**: matching topics, people and boards
  (cheap: title/alias/name match), with "See all results for *costco*" at the bottom.
- The results page answers "what is this and where has it come up?" in this order:

```
 Costco                                                        [ Simple | Research ]
 ┌───────────────────────────────────────────────────────────────────────────────┐
 │ TOPIC  Costco Project (21 Coslin Drive)          #1 of the Southborough Five  │
 │ "A proposed Costco on the former Dell site..."   142 meetings & documents  →  │
 └───────────────────────────────────────────────────────────────────────────────┘
 Also: Route 9 commercial development · Planning Board · Coslin Drive

 Meetings (38)   Documents (204)   Decisions (6)   Money (3)   People (2)        ← tabs with counts
 ───────────────
 Planning Board · Nov 18, 2026  "...the applicant presented a revised traffic study for Costco..."
 Select Board · Nov 4, 2026     "...voted to send the host community agreement..."
 ...
```

  - **Best match first**: topics (and people, boards, goals) whose name, alias or search terms match go in a card above
    everything else, with their rank and how much evidence they have. This is what makes "Costco" land on the #1 topic.
  - **Then content, broken out by kind** with counts: Meetings, Documents (by page), Decisions, Money, People, Topics.
    "All" interleaves the best few of each.
  - Each hit shows a highlighted snippet, date, board, and **the topics it feeds** (chips from `topic_mentions`), so a
    page found by keyword leads back into the topic it belongs to.
- Simple view: the best-match card, then the top 5 meetings and top 5 documents, newest first. No scores.
- Research view: tabs, filters and sorting (§2.3), the rank, and a "why this matched" line.

### 2.2 Search within a section

Each section gets a box that searches **only that section** and keeps its existing filters. Same backend with a
`kind` (and topic/board) fixed; a link at the bottom says "Search the whole site for *X*".

| Page | What "search here" finds | Notes |
|---|---|---|
| `/topics` | topics whose title, aliases, search terms, brief or dossier match; **and topics whose evidence matches** (§3.2) | the "Topics" tab of global search, with the area filter kept |
| `/topics/[id]` | "Search within this topic": pages and meetings linked to this topic | `search(topic_id=…)` already does this |
| `/meetings` | summaries (headline, items, people, decisions) and the meeting's own documents and transcripts | board filter kept |
| `/documents` | titles **and** page text (today it's titles only); a toggle "titles only" stays for the catalog use | type/board/year facets kept |
| `/decisions` | decision items, deadlines and votes | text of the item + board |
| `/budget` (Money) | money items from summaries and mentions (`max_usd`), budget lines | dollar amounts as a filter (Research) |
| `/government/[body]` | that board's meetings and documents | board fixed |

### 2.3 Advanced search (Research view)

Inline on `/search`, not a separate form page. All of it lives in the URL so a search can be bookmarked or shared.

- **Dates**: presets (past month, 3 months, this fiscal year, last 2 years) and a from/to range.
- **Board / body**, **document type** (agenda, minutes, packet, report, budget, transcript), **topic**, **area**,
  **person**.
- **Sort**: best match (default), newest, oldest; for topics also by priority.
- **Query syntax** (already supported by `websearch_to_tsquery`): `"exact phrase"`, `or`, `-exclude`. A one-line help
  under the box says so.
- **Group by** (Research): flat list, or grouped by meeting (a meeting's agenda, packet, minutes and transcript collapse
  into one row with page hits beneath).

## 3. The two "connected" searches you asked about

### 3.1 People: "who was at these meetings?"

A name search over raw text already finds pages that say the name, but it misses the connection *meeting → topic*, and
misspellings split one person into several. Add a small people index:

- `people` (`person_id`, display name, `aliases[]`, current roles) and `meeting_people` (`meeting_id`, `person_id`, role
  in that meeting, `name_confidence`, `source`: summary / minutes / board roster).
- Fill it from `summary.people[]`, board membership pages, and minutes "Present:" lines. Name matching: exact and alias
  first, then trigram similarity (`pg_trgm`) to propose merges ("Kathy Cook" / "Kathryn Cook"), confirmed in admin
  like topic merges. First-name-only rows stay unlinked unless the meeting's board roster makes them unambiguous.
- A **person page** `/people/[id]`: roles, boards, meetings attended, and *topics they've been involved in*:
  `meeting_people → topic_mentions (meeting_id) → topics`, counted and ranked. That is exactly "search a person, see
  the topics they show up in".
- Privacy: residents who speak at public comment are named in the record, but a resident's page is a different thing
  from an official's. Index **officials, staff and applicants/presenters**; leave residents (role = "resident") out of
  people pages and the quick-hit dropdown. They're still findable through plain text search of the minutes, as on the
  town's site.

### 3.2 Topics found through their content

On `/topics`, a query should also return topics whose *evidence* matches even if the topic's own text doesn't. Example:
searching "traffic study" returns Costco because accepted mentions for Costco point at pages that match.

Score = direct match (title/alias/terms/brief, weighted high) + evidence match (count of matching passages and meetings
linked to the topic through `topic_mentions`, capped and log-scaled) + a small nudge from the topic's priority score so
ties go to the more important topic. Show *why*: "Matches its name" vs "Mentioned in 12 meetings and 30 pages that
match". The same scoring makes topics the first block on global search.

## 4. Backend

### 4.1 Indexes (one migration, `0019_search.sql`)

- `meeting_summaries.tsv` generated from headline (weight A), summary and item titles (B), detailed summary, decisions,
  people (C). GIN.
- `document_cards.tsv` likewise (title/summary A, the rest C). GIN.
- `topics.tsv` from title + aliases + search terms (A), brief (B), dossier text (C). GIN.
- `documents.title` trigram index for quick-hits and "titles only".
- `people`, `meeting_people` (§3.1), `pg_trgm` extension.
- Optional later: `doc_chunks.event_date` and `board` denormalized so date/board filters don't need the joins.

### 4.2 One query module, two callers

The web app talks to Postgres directly (`web/src/lib/*.ts`), not through the worker, so a Python-only search module
wouldn't help the site. Rather than keep two copies in step by hand (as `rank.py` and `priority.ts` are), write the
SQL once as functions in the migration:

- `search_hits(q tsquery, town text)`: a SQL function returning `(kind, id, page, date, board, rank, snippet)` across
  pages, summaries, cards, decisions and money.
- `search_topics(q tsquery, town text)`: the topic scoring of §3.2.

Then MCP `search()` and `web/src/lib/search.ts` both call those functions and only add filters, paging and links. One
ranking, two front ends.

### 4.3 Web API

- `GET /api/search?q=&kind=&board=&topic=&person=&from=&to=&sort=&page=` → `{best: [...], counts: {...}, hits: [...]}`.
  Server components on `/search` call the lib directly; the route exists for the header's typeahead.
- `GET /api/search/suggest?q=` → topics, people, boards for the dropdown. Title/alias/trigram only, < 50 ms.
- Ranking tweaks on top of `ts_rank_cd`: recency decay (half-life ~1 year, off when sorting by date), minutes and
  summaries above raw packets, and at most 3 pages per document in the "All" list with "+12 more pages" to expand.
- Log queries (text, kind, result count, clicked kind) into a `search_log` table. Searches with zero results are the best
  list of missing topics; frequent queries can feed reader interest (`topic_views`) when a click lands on a topic.

### 4.4 Later: meaning-based search

Postgres full text matches words, not meanings ("traffic" won't find "congestion on Route 9"). The roadmap's Pass F
(`pgvector` on `doc_chunks`, hybrid ranking) slots in behind `search_hits` without changing the UI. Do it after the
logs show what keyword search misses.

## 5. Build order

1. **Search page and header box.** Migration (tsv on summaries/cards/topics), `search_hits`/`search_topics`, `/search`
   with best-match topic card + Meetings/Documents tabs, header box. MCP `search()` switched to the shared function.
2. **Section search.** Boxes on Topics (incl. evidence match), Meetings, Documents (full text), Decisions, Money; topic
   chips on every hit; "search within this topic".
3. **Advanced filters + sort** in the Research view; grouped-by-meeting results; typeahead.
4. **People**: tables, fill from summaries and rosters, merge review in admin, person pages, person filter.
5. **Search log** and zero-result report in admin; then decide on `pgvector`.

Steps 1–2 reuse what exists and give most of the value. Step 4 is the one that needs data cleanup (420 raw names) and
an admin review step.

## 6. Open questions

1. Should resident speakers be searchable by name at all on this site (§3.1)? Proposed: text search yes, people pages no.
2. Header box on phones: icon that opens a field, or a full-width bar under the header on the home page only?
3. `robots.txt` already blocks search pages; keep it that way (they'd be infinite crawl space).

## 7. Step 1 as built (2026-12-09)

- `db/migrations/0019_search.sql`: weighted `tsv` columns + GIN on `meeting_summaries` and `document_cards`;
  helpers `search_summary_text` / `search_json_text` / `search_doc_date` / `search_recency`; and the shared functions
  `search_matches`, `search_counts` (per kind, plus a `documents` row for pages and cards together), `search_hits`
  (sort best/newest/oldest, at most `p_per_doc` pages per document, `<mark>` snippets) and `search_topics`
  (name / description / evidence match; score = name 3 + description 0.5–1.5 + evidence up to 1.5 + priority/200).
  The file is safe to run again (`psql < 0019_search.sql`) after editing a function.
- MCP `search` calls these functions; it now also returns `totals` per kind, the matching `topics`, and takes `sort`.
- Web: `web/src/lib/search.ts`, `/search` (All · Topics · Meetings · Documents tabs; best topic card; topic chips on
  each hit; "N more matching pages in this document" → `?doc=ID`; sort on the Meetings/Documents tabs; match scores
  and "why this topic matched" in Research view; `noindex`), and `HeaderSearch` in the header (field on wide screens,
  icon on phones, `/` focuses it).
- Timings on the current data: "costco" counts ~200 ms, a results page ~70 ms, topics ~135 ms; a broad word such as
  "budget" (3,800 passages) ~850 ms for counts. Fine for now; denormalizing date/board onto `doc_chunks` is the first
  fix if it gets slow.

## 8. Step 2 as built (2026-12-09)

- `db/migrations/0020_section_search.sql` (safe to run again):
  - `search_matches` / `search_counts` / `search_hits` take `p_doc_type` and match `p_board` on a board's slug too.
  - Topic scope (`p_topic`, also used by MCP `search(topic_id=…)`) is page-accurate now. A meeting counts only when one
    of the topic's own summary items matches. A page counts when it's within one page of a cited page, or when it
    names the topic (its search terms) and comes from a document or meeting the topic has evidence in. A card counts
    when it covers a cited page. Before, a 300-page packet or the annual report counted whole.
  - `search_items(town, query, filter 'decisions'|'money'|NULL, …)`: matching meeting-summary items, newest first.
- Shared result components: `web/src/components/search-results.tsx` (hit list, topic list, decision/money items,
  school budget lines, pager, sort, "search the whole site" link). `SearchBox` takes `action` and hidden fields.
- Sections:
  - **Topics** `/topics?q=` (keeps `area`): topics by name, description or evidence.
  - **Topic page**: "Search this topic's records" box → `/search?topic=ID&q=` (banner, no Topics tab).
  - **Meetings** `/meetings?q=&board=`: meeting summaries, sortable, board filter kept.
  - **Documents** `/documents?q=`: now searches inside every page (best page per document), with type/board/year
    filters; `in=titles` keeps the old title search, which also covers files not read yet.
  - **Decisions** `/decisions?q=`: decisions and votes, past and upcoming, newest first.
  - **Money** `/budget?q=`: money items from meetings, plus matching school budget lines (newest year per district,
    with the year before).
- Known gaps: the Documents facet counts are for the whole catalog, not the search; the Meetings search covers AI
  summaries only (agendas, minutes and transcripts are on `/search`); budget lines cover only the school budget books.

## 9. Pages, boards and suggestions as built (2026-12-22)

- `/search` lists the pages a search names above the best topic: three on All, the rest on a **Pages** tab. Kinds: page,
  school, board, department, explainer. "golf course" gives the Town golf course page, the Golf Course Committee, then the topic.
- The index (`web/src/lib/pages.ts`) is built from what the pages use: the menus and unlisted pages (`lib/site-pages.ts`,
  which `components/nav.tsx` reads too), `schools.json`, the board files, `DEPARTMENTS` in `lib/org.ts` plus other
  annual-report bodies, and `content/learn`. No migration and no AI.
- Matching (`lib/page-match.ts`) is on names only, never page text. The search has to cover most of a name ("planning" →
  Planning Board, not every board with "planning" in it), or contain the whole name ("neary roof" → Neary). Other words for a
  page go in `names` (site pages) or `BOARD_NAMES` / `SCHOOL_NAMES` / `DEPARTMENT_NAMES`.
- Suggestions: `GET /api/search/suggest?q=` returns up to eight pages, boards and topics by name, shown under every
  whole-site search box (`SuggestInput` in `components/search-box.tsx`). Section searches have none.
- Not in the MCP `search` tool, which returns records, not site pages.
- One result per document (migration 0059): a file posted several times has several `doc_catalog` rows with one
  `document_id`. Join `doc_catalog_main` (one row per document), not `doc_catalog`, when listing documents.

## 10. People: agreed direction (2026-12-22), not built

- `/people/<name>`, built from the record on each visit: seats now, past service, topics, what they said, meetings and documents.
- A `people` table with known spellings, filled by rules; uncertain matches wait in Admin. First initial + surname reaches
  150 of the 175 people on the Town Clerk's list, but merges John / Jonathan Parent and Andrew / Anne Pfaff and misses
  Bill / William Cundiff.
- Board members, town and school staff and other officials only. People who only spoke at public comment get no page.
- Order: the Clerk's list first, then staff and past members with the Admin review.
