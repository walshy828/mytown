# The town's story: "what's happening now" vs "how the town works", better meeting pages, and a simpler Simple view

Proposal, 2026-12-16. Started from a look at the Massachusetts Data Hub town page
(massachusettsdatahub.com/towns/southborough, read 2026-12-16) and its public repo
(github.com/duncanburns2013-dot/Massachusetts-Data-Hub). Nothing here is built yet.

---

## 1. What the Data Hub does well (and what to borrow)

The page is one town, ten tabs (Payroll & Budget, Taxes, Debt & Reserves, Crime, Housing, Water, Shelter, State
Assistance, Schools, State Aid). Each tab repeats the same pattern, and the pattern does most of the work:

| Pattern | What it looks like there | Borrow? |
|---|---|---|
| **Headline strip** | 11 tiles at the top: debt per resident $2,903, average tax bill FY27 $14,944, state aid $4.4M, Chapter 70 $3.7M, salaries $26.4M, 496 employees, median single family $968K... | Yes: a Southborough strip of 6-8, on "Town by the numbers" and a 3-tile version on Home |
| **Key finding** | One sentence per tab: "General fund spending rose 49% from $45.5M in FY2015 to $67.6M in FY2026. Schools took $10.2M of the $22.1M increase." | Yes, and we can do better: the sentence can name the topic that's driving it |
| **3-5 stat tiles per tab** | $67.6M spending / +49% since FY15 / $36.1M schools (53%) / $2.5M debt service | Yes |
| **Then vs now table** | Ten functions, FY2015 vs FY2026, change and % | Yes: easiest table to read on the whole site |
| **One line under every chart** | What it is, then "Source: MA DLS, Schedule A general fund, as filed by the town. Read 2026-12-12." | Research view only (see §6) |
| **"What this can't show"** | "General fund dollars only, not water, sewer or other enterprise funds." | Yes, Research view; it builds trust |
| **Plain definitions inline** | "An override raises the tax limit for good. A debt exclusion raises it until a loan is paid off..." | Yes, via `Term` / glossary |
| **Votes on record** | 70 Prop 2½ questions since 1987, 55 passed, $2.1M added for good by 8 overrides; table date / type / for what / result / yes–no / amount | Yes, and we can fill the amounts it can't (§3) |

What it does *not* do, and where mytown is already ahead: it never says **why** a number moved or **what's being
decided next**. Every figure stops at the state report. We have the meetings, topics, capital ledger and Five, so each
number can carry a "what's moving it" line. That's the differentiator to lean into.

### Their spending categories, applied to Southborough (DLS Schedule A, FY2015 → FY2026)

| Group | FY2015 | FY2026 | Change |
|---|---|---|---|
| Education | $25.9M | $36.1M | +39% |
| Fixed costs (benefits, insurance, pensions) | $5.5M | $11.3M | **+104%** |
| Public safety | $4.0M | $7.1M | +76% |
| General government | $2.4M | $4.4M | +79% |
| Public works | $2.6M | $3.5M | +31% |
| Debt service | $3.5M | $2.5M | −27% |
| Everything else (culture & rec, human services, state assessments, other) | $1.5M | $2.7M | +77% |
| **Total general fund** | **$45.5M** | **$67.6M** | **+49%** |

Use these six groups plus "everything else" as the site-wide spending vocabulary (Money page, topic tags, Five
context). Two Southborough-specific splits worth adding, because we have the data and the state report doesn't:

- **Education → K-8 (Southborough schools) vs Algonquin assessment (regional).** Schedule A lumps them. We already have
  both in `budget_lines` / schools.yaml. This is the split residents actually argue about.
- **Fixed costs → health insurance vs pension (Worcester Regional Retirement) vs OPEB.** The +104% is the biggest story
  in the table and nobody sees it. Budget books print the split.

Note: Schedule A is what the town *filed* after the year (actuals, general fund only). Our Money page mostly uses the
budget book (what was *voted*). They won't match. Label which one each chart shows; use Schedule A for the 20-year
trend, budget books for this year and next.

---

## 2. Where their numbers come from → ingestion ideas for us

Almost the whole Budget / Taxes / Debt / State Aid story is the **DLS Municipal Databank**. We already import it by hand
(`adapters/ma_databank_import.py`, exports dropped in `DATA_DIR/<town>/inbox/databank/`). What we have vs what they use:

| DLS report (Gateway name) | Gives | We have? |
|---|---|---|
| `ScheduleA.GeneralFund` (expenditures, FY2004-) | Spending by function, 20+ years | Partly: `expenditures-by-function` FY2022-26 only. **Re-export back to FY2004** |
| `ScheduleA.GeneralFund` (revenues) | Taxes vs state vs local receipts | No |
| `ScheduleA.PersonnelExpenditures` | Total salaries & wages, head count | **No**: their payroll tab ($26.4M, 496 employees, 460 → 496 since FY23) |
| `AverageSingleTaxBill` | Avg bill, avg assessed value | Yes (1988-2027) |
| `taxratesbyclass`, `LeviesByClass` | Rates, levy by class, business share (15.6%) | Rates yes; **levies by class no** |
| `ExcessLevyCapandOverride` | Levy limit, unused taxing room ($746K FY27) | Yes (`levy-limit`) |
| `longtermdebt351` | Debt outstanding, per capita, % of EQV, debt service % of budget | **No** |
| `CertifiedFreeCashBudget351` | Free cash, % of budget | Yes |
| `StablPerBudget351` | Stabilization funds, % of budget | **No** |
| `Votes.Prop2_5.OverrideUnderride` / `DebtExclusionVotes` / `Capital` | Every override and exclusion vote, yes/no counts | **No** |
| `CherrySheets.CSbyProgMunis` | State aid and charges by program | **No** |

So: about six more manual exports (or re-exports with more years) fill the whole Money story. The Gateway is behind a
bot challenge (our importer's docstring; the Hub's own tax script says the same, though its town-profile script
fetches `rdPage.aspx?...&rdExcelOutputFormat=Excel2007` directly; worth one polite test, but don't fight the challenge).
These are annual, so twice a year by hand is fine (after tax rates are set in Dec, after Schedule A is filed in fall).

Other sources they use that fit us:

- **DESE open data (Socrata, no key):** `educationtocareer.data.mass.gov/resource/<id>.json`: enrollment `t8td-gens`,
  MCAS `i9w6-niyt`, chronic absence `ak6h-9k7x`, per-pupil `8szy-v4ed`, teachers `4684-cw3t`, net school spending
  `5izv-jyrd`, where resident students go `vxt3-k35x`. Cleaner than scraping the profile pages (`dese-profiles`). Worth
  moving those kinds over; adds chronic absence, "where Southborough kids go" (1,764 resident / 8 choice / 3 charter),
  and **net school spending vs the state minimum** (a good Town Meeting fact).
- **CTHRU (Comptroller, Socrata):** `cthru.data.socrata.com/resource/pegc-naaa.json` = what the state actually paid
  the town ($6.5M in FY26, incl. Chapter 90 roads $663K). Monthly, no key.
- **Census ACS API** (median household income $197K): we have ACS on /about already.
- **MLS PIN** (home prices, days on market) needs a paid broker token. Skip. Alternatives: DOR average assessed value
  (have it), or the Warren Group town stats by hand once a year.

Their repo has **no license**, so take ideas, report names and endpoints (facts), not code or their data files.

**Skip** (per your call): crime, water, shelter.

---

## 3. Two halves of the site: "Now" and "How the town works"

Today the nav mixes them: Topics / Decisions / Money / Schools / Government, then Reference holds Meetings,
Documents, Who serves, Development, Capital, Assets, Goals, Town at a glance, Learn. The split readers need is by
**how often it changes and why you came**:

| | **Now** (what's happening) | **How the town works** (by the numbers + how it's run) |
|---|---|---|
| Changes | Daily / weekly | Monthly, yearly |
| Comes from | Meetings, agendas, packets, AI summaries, topics | State reports (DLS, DESE, Census), budget books, rosters, hand-kept yaml |
| Pages | Home (the Five, Under the radar), Meetings, Decisions, Topics, Development | Town by the numbers (new home for /about + the trend half of /budget), Money detail, Schools, Government / Who serves, Capital, Assets, Learn |
| Each item shows | What happens next, by when | "As of FY26 · next update ~Oct 2027" |

**Town by the numbers** (one page, tabbed like the Hub, Southborough-only):
1. Strip: avg tax bill, spending, debt per resident, reserves (free cash + stabilization), state aid, median home
   price/assessed value, students, employees.
2. Tabs: **Where the money goes** (the six groups, then-vs-now table, K-8 vs Algonquin, fixed-cost split, payroll) ·
   **Taxes** (bill, rate, levy, business share, unused room, **every vote**) · **Debt & reserves** · **State aid** ·
   **Housing** (assessed value, price-to-income, SHI %, 3A/40B status from Development) · **Schools** (the summary; the
   /schools page stays the deep dive).
3. Each tab: key finding → 3-5 tiles → 1-3 charts → then-vs-now table.

**The bridge between the halves** is the part only we can do:
- Each tab's key finding gets a **"What's moving this now"** line linking the live topic(s): Fixed costs +104% → the
  health-insurance topic; Debt → the four May 2026 debt exclusions (Trottier and Neary roofs, sidewalks, roads) and
  their topics; Unused taxing room $746K → the FY28 budget/override topic.
- Topic pages and Five cards get a **"Context" tile** the other way: the one reference figure that frames the topic
  ("Schools are 53% of town spending; up 39% since FY15").
- **Votes table + our records:** the state lists no amount for debt exclusions. Our capital ledger and Town Meeting
  warrants print them. Match each vote (date + wording) to a `capital_requests` row / topic and show the amount with a
  cite. 2026-05-12's four exclusions are the obvious first rows. That turns their dead-end table into a live one.

Smallest version: keep the URLs, rename/reshape /about into "Town by the numbers", move the trends half of /budget into
it, and regroup the nav into **Now** and **How the town works** headings. No new data needed for a first cut.

---

## 4. Meeting pages that tell what happened

### What we already have, unused

The meeting summary (`MeetingSummary`, prompt `m5`) already stores most of the story per item: `kind` (vote,
decision, discussion, hearing...), `decision.status / outcome / vote / next_step / decide_by / decided_by_body`,
`risks`, `opportunities`, `amounts`, `tax_impact`, `transcript_times`, `topic_id`; and per meeting `deadlines`,
`people`, `public_comment {count, themes}`, `open_questions`. The page mostly shows it as a list of items. **A better
layout needs no new tokens:**

1. **Headline + 2-3 sentence summary** (have).
2. **Outcomes box**: every item with `decision.status = voted` (vote count, e.g. "4-1"), then `deferred` and
   `scheduled` ("Back on Jan 13"), then money involved (sum of `amounts`). This is the "what came out of it" answer.
3. **By topic**: items grouped by `topic_id`, each card: what was discussed, the outcome or "no decision", next step and
   who/when, risks, a "Watch (12:34)" video link, and the Elsewhere line. Link the topic page.
4. **Still open after tonight**: `open_questions` plus undecided items with a `decide_by`.
5. **What's next**: `deadlines` as a small dated list.
6. **Public comment**: count + themes (have).

### What the summary doesn't capture yet

- Per item: **the discussion itself**: the main points made, concerns raised, where board members differed.
- Per item open questions (today they're meeting-level only).
- Who drove each item.

**Don't bump `PROMPT_VERSION` to add these.** `input_hash` includes the prompt version
(`summarize.input_hash`), so any bump marks all ~178 summarized meetings stale and the nightly run redoes them.
Instead:

- **Option A (recommended): a small per-item add-on pass.** For each item with `transcript_times`, cut the transcript
  around those times (a few minutes each side) and ask Haiku (`town-reader`, or the API) for
  `{discussion_points[], concerns[], item_open_questions[], main_speakers[]}`, quotes checked against the slice.
  Stored beside the summary (e.g. `meeting_summaries.item_notes` or its own table), keyed to the item and its own
  input hash, never rewriting the summary. Run only where you choose: Select Board and Advisory, meetings with
  enhanced transcripts, the last 90 days, or `--meeting ID`. Cheap: slices, not whole meetings.
- **Option B: a new summary prompt (`m6`) opt-in only.** Separate the prompt version from the staleness hash (hash on
  documents only; store `prompt_version` as now), and add `summarize --upgrade --meeting ID|--board X|--since D` to
  move chosen meetings to `m6`. The page reads both shapes. More disruptive; better once you want m6 for every new
  meeting.

Either way, old meetings keep working; the page shows the richer cards only where the notes exist.

### Enhanced transcripts (Whisper + speakers): intelligence with no AI cost

`enhanced_transcripts.py` already stores `meta.speakers` (label, name, seconds, turns) and timed, speaker-labelled
lines. Computed in the worker or page, no model:

- **Who spoke, and how much**: a bar per speaker (board members by name, staff by role), minutes and share. Board
  vs staff vs public split.
- **Per topic**: map each item's `transcript_times` window to the speaker turns inside it → "Main voices: Chair (6
  min), Town Administrator (4 min), DPW Director (3 min)". Also the time spent per topic ("38 of 140 minutes on the
  FY28 budget"): a strong "what mattered tonight" signal, and it works for every meeting with timestamps, even
  auto-captions (time per topic needs no speakers).
- **Public comment**: number of distinct public speakers and minutes. **Don't name residents** (they're labelled
  "Speaker 7" unless an editor names them; keep members of the public as "Resident" in stats, the same rule as the
  school-post name masking).
- Feed the add-on pass (Option A) the speaker labels so `main_speakers` comes from data, not guesswork.
- Show these only for Whisper transcripts; auto-captions have no speakers. Say "speaker labels are automatic" in
  Research.

Suggested page order after the meeting: Summary → Outcomes → By topic → Still open → What's next → Who spoke →
Public comment → Agenda (collapsed) → Background → Transcript.

---

## 5. Topics: a "Read more" shelf next to the gaps

Topic pages have "Questions the record doesn't answer yet" (gaps). Pair it with **"Key documents"**: the 3-5 things
worth reading in full (the feasibility study, the warrant article, the FAQ, the presentation slides, the MSBA letter).
Pick from documents already linked as topic evidence, ranked by document type (report / presentation / warrant /
FAQ first), card relevance and recency; editors pin or hide (a `curate` kind). Simple view shows titles and one line
each; Research adds pages and dates. Where a one-pager *should* exist and doesn't ("no cost estimate posted for the
Neary options"), that's a gap, so the two sections sit together: **What to read** / **What nobody has published yet**.

---

## 6. Simple vs Research: make Simple actually simple

Rule of thumb: **Simple answers "what, so what, what next" in plain words; Research shows the working.**

| | Simple | Research |
|---|---|---|
| Source links, sentence cite marks, "Source: ... Read ..." lines | **Never** | Yes |
| "As of" dates | One line per page/tab ("Figures as of FY26") | Per chart |
| Caveats, "What this can't show", AI credit | Only if it changes the meaning | All |
| Name confidence, OCR notes, automatic-caption warnings | No | Yes |
| Lists | Top 3-5, "more" link | All |
| Charts | One per section, key finding + tiles | All, with tables behind them |
| Meeting page | Headline, Outcomes, By topic (summary + outcome only), What's next | + discussion points, risks, who spoke, transcript, agenda/packet pages |
| Topic page | What it is, why it matters, what's next, 3 key numbers, Key documents (titles) | + timeline, evidence, cites, gaps detail, roadmap items |
| Town by the numbers | Strip + key findings + one chart per tab | + then-vs-now tables, every chart, votes table in full |

How: one wrapper, `<ResearchOnly>` (and `<SimpleOnly>` for the plain-word version where needed), used everywhere a
source or caveat renders, instead of each page checking `view` its own way (13 files do today). Then an audit pass,
page by page, Home first. Source marks in components (`SentenceCites`, key-number source links, `source=` on charts)
take the view and render nothing in Simple, so new pages get it right by default.

---

## 7. Order of work (smallest useful first)

| # | What | AI tokens | Size |
|---|---|---|---|
| 1 | Meeting page story layout (Outcomes, By topic, Still open, What's next) from the existing summary | none | small |
| 2 | `<ResearchOnly>` + Simple audit of Home, Meeting, Topic pages | none | small-medium |
| 3 | Time per topic for every meeting with timestamps; Who spoke for Whisper meetings | none | small |
| 4 | Six DLS exports (Schedule A back to FY2004 incl. revenues and personnel, debt, stabilization, levies by class, votes, cherry sheets) → importer mappings | none | small (your browser time) |
| 5 | "Town by the numbers": reshape /about + trends half of /budget; six spending groups; then-vs-now; K-8 vs Algonquin; fixed-cost split; nav split Now / How the town works | none | medium |
| 6 | Votes table, matched to capital ledger / topics for amounts; "What's moving this" and "Context" bridges | none | medium |
| 7 | Per-item discussion notes (Option A), on chosen meetings only | Haiku, slices only | medium |
| 8 | Topic "Key documents" shelf | none (ranking) | small |
| 9 | DESE via Socrata (chronic absence, where students go, net school spending vs minimum); CTHRU payments | none | small-medium |

Open questions for Dan:
1. Nav: two headings (Now / How the town works) in the existing menu, or two top-level sections?
2. Per-item notes: which meetings first: Select Board + Advisory last 6 months, or only ones with Whisper transcripts?
3. Who-spoke: OK to show board members' and staff speaking time by name? (Public stays anonymous either way.)
4. Fixed-cost and K-8 / Algonquin splits: budget-book figures (voted) next to Schedule A (actuals), labelled. OK?
