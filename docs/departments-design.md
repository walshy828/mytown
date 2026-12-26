# Departments pages (design, built 2026-12-26)

Follows [visual-language.md](visual-language.md) §13 and §16. Before this, `/government` ("How the town runs") was a tab under Boards: a chart, tiles for
boards and departments, and annual-report cards. A department's page was its annual reports. Neither said what a department is doing now.

## Decisions

- **Its own family, "Departments".** Boards decide; departments do the work. Tabs: All departments, Town staff. `/government*` redirects.
- **The overview is the summary of the department pages.** Each row shows, in the same words and figures as the page behind it: name, who runs it, the
  newest meeting item about it, its budget with a bar against the biggest. Groups: safety; roads, water and buildings; people and community; offices.
- **The chart is a fold** ("Who decides what?"), linked from the first line. It rarely changes.
- **The Town Administrator has a page**, tied to the Select Board. Planning, Health, Conservation and Zoning don't: their work is their board's, so the
  overview links to the board. Same rule as "one thing, one page".

## A department's page

1. First screen: who runs it, what it does, up to five figures (budget, people, one or two counts of its work, what it asks to buy, plans done), then what it
   is working on, what it did this year (the December readout to the Select Board, else its annual report) beside the latest meeting items and its budget.
   The budget card goes under whichever column is shorter. On a phone the figures come after the activity.
2. Folded questions: what the record doesn't answer, how busy, what it wants to buy, what it looks after, who works here, did it do what it said, year by year.
   A question with no data is left out, so Emergency Management is short and Public Works is long.

## Rules

- Budgets are the department's own line, before inflation. Say that health insurance, pensions, debt and big purchases are elsewhere.
- A plan no later report mentions is "never mentioned again", never "failed".
- Meeting items are found by words in the title, or by topic. Check the matches after changing them; `skip` drops a wrong one.
- Never pay, never names from the police log. A joint request (police and fire) counts once in the overview total.

## Open

- **FY27 budget.** The site's budget data stops at FY26 as asked. The FY27 document is on file; adding it to `annual-budgets` `extra_documents` in the town yaml
  (tried on a copy, 2026-12-26) fills FY27 as asked and turns FY26 into approved, for every department. It renames the Senior Center line, so the Money page
  would count that department twice in FY26 until `lib/budget-detail.ts` drops the old name.
- The Town Clerk's head isn't shown: the staff list has only the assistant.
