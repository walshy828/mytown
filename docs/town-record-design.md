# The town's voting record: articles, ballots, money

_Proposal, 2026-12-23. Step 1 and the `/town-meeting` list (with CSV) built the same day; Money fields built the same day (below); elections and "How the town votes" built the same day (below); "What moved the tax bill" too (below). Extends [town-meeting-design.md](town-meeting-design.md) (article by
article, steps 1-3 built) from two meetings with results to the whole record._

## Two goals

1. **The record.** Every warrant article and every town ballot item: what was asked, who recommended what, what was
   decided, when, by how much. Searchable, downloadable, on the MCP server.
2. **A fair account of spending.** What voters approved, what the boards advised, and what moved the tax bill. It
   answers questions with counts and dollars; it does not argue a side.

## Where we are (2026-12-23, after step 1)

| | |
|---|---|
| Town Meetings loaded | 25, April 2013 to October 2026 |
| Articles | 606, 599 with a result |
| Source for 2013-2025 | the annual reports (docs 292, 290, 288, 280, 279, 278, 275, 266, 258, 262, 155, 154, 160): each prints the articles, both boards' recommendations, the motion and the result |
| Tax bill, levy, levy limit, unused capacity | state Databank and budget books, in `fiscal_metrics` |
| Town elections | not stored |

## How results line up with the boards, 2013-2026

Latest printed recommendation before the meeting; "At Town Meeting" left out. "Set aside" = postponed, passed over or
referred.

| Board said | Passed | Failed | Set aside |
|---|---|---|---|
| Select Board: support | 400 | 13 | 25 |
| Select Board: not support | 9 | 17 | 15 |
| Advisory: support | 326 | 13 | 15 |
| Advisory: not support | 14 | 12 | 12 |

- Town Meeting usually does what a board supports, and usually does not pass what a board opposes.
- Four articles with a dollar amount passed against a board: $75,000 borrowing (2018, Advisory), $300,000 CPA (2021,
  Advisory), $433,546 CPA (2026, Advisory), $217,318 CPA (2026, both).
- Not counted: money added from the floor to a budget, and the operating budget itself (no amount stored).
- An earlier throwaway pass read "motion to indefinitely postpone passed" as the article passing, and showed boards
  losing most of the time. That was wrong.

How it was checked: the 2026 rows are unchanged; every ruling that disagreed with a second read of its block, or said
"passed" near postpone or fail wording, was read by hand; about 39 other rows were sampled. No full hand check.

Without a result: April 2026 Article 30 (blank page), 2020 Article 7 (budget), April 2018 Article 34, March 2026 STM
(4 articles, no minutes collected).

## What to record

**Article** (`tm_articles` and friends, built). Add:

- `amount_approved_usd`: what was moved and passed, not the warrant's "not to exceed".
- `funding` as a split (one article can draw on several).
- `tax_effect`: within the levy limit · override · debt exclusion · reserves (free cash, stabilization) · CPA ·
  water or other rates · grants and gifts · none.
- `recurring` or one-time.
- `origin`: board, citizen petition, or floor amendment.
- `proposal_key`: the same ask across years, so "failed, came back, passed" is one story (as `capital_requests.item_key`).

**Operating budget.** One article, most of the money. Keep the adopted total, the change from the year before, each
floor amendment with its result, and the link to `budget_lines`.

**Ballot** (new). `town_elections` (date, turnout) and `ballot_items` (office race or question; choices; votes by
precinct; blanks; winner or result), with a link from a question to the article that needed it (debt exclusion,
override, charter change). State elections are out of scope.

## Sources and back-fill

1. Annual reports, by rules (built): `warrant_pages` / `minutes_pages` in `town_meetings.yaml`. No agent was needed.
2. Town ballots from the same reports' Town Clerk section; newer ones from the clerk's official results.
3. Special Town Meetings: confirm each year's report prints them.
4. Every row keeps document and page. Years that read badly show as "incomplete", never as zero.

## The pages

**`/town-meeting`**: one table of every article, filtered by year, kind, money, board position, result; each row opens
its meeting card. A ballot tab. CSV download. MCP `search_articles`, `get_ballot`.

**"How the town votes"**, a section of it. Each answer shows its count, its dollars, the years covered and the list
behind it:

1. How often does Town Meeting follow the Select Board? Advisory? When the two disagree?
2. When a board said no, what passed? Split into money, bylaws, resolutions.
3. What did approved articles cost, and where was the money from?
4. Which asks came back after failing?

**"What moved the tax bill"**, on `/budget`, from the levy figures rather than from article counts: levy limit growth
(2.5%), new growth, debt exclusions, overrides, and how much of the unused room under the limit was taken up. Articles
sit under the piece they belong to.

## Fairness rules

- Counts and dollars together; 20 routine articles must not outweigh one $20M borrowing.
- Routine and consent articles are counted apart.
- "Passed" is not "raised your taxes": CPA, water rates, grants and reserves are shown as what they are.
- "Against advice" counts both directions (passed despite a no; failed despite a support).
- Speakers on the floor are not the town's opinion. "Why" is shown only where there is a recording, as what was said.
- Nothing here measures whether services got better or worse. That needs its own measures.
- Headcount: the state Schedule A series (333 in FY15, 520 in FY25) has jumps that may be counting changes. Check before
  using it.

## Steps

1. **Built 2026-12-23:** back-fill of articles, recommendations and results from the annual reports (no AI).
2. Money fields and `tax_effect`.
3. Town ballots.
4. `/town-meeting` table, download, MCP.
5. "How the town votes" and "What moved the tax bill".
6. Debate (Pass T), as enhanced Town Meeting transcripts land.

## Open questions

- How far back: 2013 (what is collected) or further?
- Elections: ballot questions only, or office races too? (Proposed: both.)
- Public from the start, or editor-only until the back-fill is checked? (Proposed: the table by year as each year is
  checked; the analysis only when all are.)

## Money, as built (2026-12-23)

`tm_money` (migration 0065): the lines the voted motion names, each with `use` (spend, save, limit, rescind), `source`
(levy, free cash, borrowing, CPA, enterprise, stabilization, other, unstated) and a quote. `tm_articles.money_by` says who
read the article: rules 333, agents (Haiku) 263, corrected by hand 7, not read 3 (atm-2022-05-04 arts 13 and 14 and
atm-2023-03-25 art 10: their item tables are not in the report's text).

- Lines are what was voted on. They count as approved only when the article passed.
- Operating budgets: ten match the printed total to within $18. April 2013 is $9,608 over and April 2026 $9,075 over the
  printed total, because the report's own transfers and balance add to more than it. 2014 and 2022 print no total to check.
- Not counted twice: the water budget's overhead paid to the general fund, money re-used from earlier borrowing, and the
  town's approval of a regional school district borrowing.
- Not built: tax effect (a borrowing vote doesn't say whether a debt exclusion passed: that needs the town ballots),
  2020's budget result (missing from the minutes read), and any totals by year on the site. Before totals: decide how to
  treat transfers between budget accounts (`source = other`), which are not new money.

## Elections, as built (2026-12-23)

`/elections` (Reference → Records, CSV at `/elections/download`): every annual town election 2013-2026 and the 2017 special,
each ballot question with its votes and the Town Meeting article it belongs to, and who was elected to each office. No
database tables: `towns/<slug>/elections.yaml` (`worker/towndigest/elections.py`) → `web/content/elections/elections.json`.

- Read from the Town Clerk's results by Haiku agents (`--export`, `--validate`, `--merge`). A contest is kept only when its
  parts add to its total and each figure is printed on its page; `image: true` marks one read off the page image because the
  text layer is missing or garbled (2017 School Committee, 2020 page 79, 2023 Select Board, 2025 page 85).
- `about`, `article` and `basis` on a question are hand-written and survive a re-merge. The 2025 results say only
  "Proposition 2.5 Override"; `basis` records why it is tied to the Neary building article.
- Left out: the 2017 Board of Assessors contest (the report's own figures disagree: precincts add to 1,268, total prints 1,298).
- Ballots cast and registered voters are not printed for 2013-2016.

## How the town votes, as built (2026-12-23)

`/town-meeting/votes` (`web/src/lib/town-votes.ts`, no database changes): follow tables for each board with counts and
dollars, when the boards disagreed, both directions of "against advice" (money, bylaws, everything else), what passed
articles spend by source, and the asks that came back.

- Routine and consent articles are counted apart (the list has a matching "Hide routine" filter, so each count opens
  exactly those articles). Dollars in the follow tables leave out operating budgets.
- Asks that came back are matched by hand in `web/content/town-meeting/returns.json` (`tm_key#article`). Add to it after
  each Town Meeting.
- Building it turned up wrong data, since fixed: two articles read as failed whose "defeated" ruling answered a later
  motion to reconsider (April 2015 art. 18, April 2016 art. 21); five yearly budgets typed as something else; the public
  safety complex's source. Every article that did not pass was then checked against its ruling lines; passed articles were
  checked only where the minutes also mention a defeat.

## What moved the tax bill, as built (2026-12-23)

`/budget#moved` (`web/src/lib/levy-moves.ts`, `components/levy-moves.tsx`): the levy's change since FY2013 in four pieces that
add exactly, from the state's levy limit report (`fiscal_metrics` `levy-limit:*`): the yearly 2.5%, the limit's further
growth ("new construction"; no override has been on a town ballot since 2013), debt outside the limit, and unused room
taken up. Year by year, with the average single-family bill, and the ballot questions that asked to borrow outside the
limit (`exclusion: true` in `elections.yaml`). Not split: a home's own bill (assessed value, shifts between owners), and
which spending used the room.
