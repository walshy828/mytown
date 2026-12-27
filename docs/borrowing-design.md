# Borrowing page (`/borrowing`)

Built 2026-12-26. Answers three questions in order: what have we agreed to pay, what could come next, and what would it cost me. It took the long
borrowing chapter off `/budget`, which now keeps a summary and four links.

## The planner (first screen)

- **Three plans:** Nothing new (approved only), Likely votes, Everything. Ticking a project makes "Your own mix". The plan is kept in the address (`?plan=none|likely|all`).
- **A column per year**, FY03 to the year after the last loan ends: paid (gray), approved (solid), Neary (hatched), other projects (hatched, second color). It opens on 20
  years (FY18 to FY37); 10 years / 20 years / All sets how many show and a slider moves through them. One scale for every year, so sliding never resizes the bars.
- **Pick a year** to see what changes from the year before: what starts, what ends, interest falling, and what the sources don't explain ("Not itemized").
- **Whole town / Per home** switches the chart and the year's changes between town dollars and one home's tax bill.
- **Your home:** the assessed value typed in stays in the browser.

## Past years, later years and inflation

- **Past** (`pastPayments`, live from the Databank): general fund loan payments since FY03. Bars show what **taxes** paid. The state repaid much of the old school loans until
  FY23 ($2.2M of $2.9M in FY18), so its part is taken out where the record gives it (FY03-05 cherry sheets, FY18-23 budget). FY06-17 has no split: a lighter bar, and never
  compared with the others. Leaving this out makes FY24 look like a dip and hides that this year is the most taxes have paid since FY18.
- A home's share in a past year = the payment ÷ that year's levy × that year's average bill, scaled to the home typed in.
- **After FY37** (`approvedLongRun`): the town prints no totals, so it is our estimate, in a lighter blue. Known loans run off on their own terms; the rest of the FY37 total is
  treated as one 20-year loan. It meets the printed total exactly in FY37. The page says why it falls to zero: nobody has listed the loans that will come later.
- **Adjust for inflation** is one checkbox: everything at this year's prices. Past years use the consumer price index, years ahead 2.5% (`INFLATION`), which the reader
  can change. The year-by-year steps stay in the dollars paid, with the adjusted total above them, because mixing price changes into the steps hides what started and ended.

## Trying other numbers (the project list)

Most costs are placeholders, so each project can be changed in its own row. The settings stay folded behind the cost itself (the number and a small pencil are one button), so the list is
short; a changed project says "Changed by you" while folded, with an undo:

- **Cost:** 25% less, listed, 25% more, or any amount typed in. The quarter is our round number, not the town's range, and the page says so.
  "Every listed cost" does all of them at once.
- **State aid or a grant:** none, a percent of the cost, or dollars. It comes off the cost before the loan is worked out, so payments and each home's share follow what the
  town borrows. The button keeps showing the whole cost (that is what Town Meeting votes on); a tag under the name says the aid and what the town borrows. See the next section.
- **First payment:** the year payments start, to see a delay. The cost doesn't change with the year; the row says waiting often raises it.
- **Neary has several estimates,** picked in its row. The newest is the default; the older ones stay as choices, each cited.
- **Interest rate:** one rate for every new loan, below the chart (a point lower, the town's 4.5%, one or two points higher, or typed). A project can have its own,
  for a bond sold in a later year. The same rate moves approved loans that aren't locked in (`unlockedLoans`): only the difference from 4.5% is added, since the
  December totals already hold their payments. A box turns that off.
- **Your own projects:** name, cost, first payment, years. At most 12, repaid from taxes.
- A bar at the foot of the list keeps the highest year in view while you change things.

The town's figure stays in the row beside any change. Costs, years, ticks and own projects are kept in `sessionStorage`: gone when the tab closes, never
sent to the server. Only the plan's name goes in the address, so a shared link never shows someone's made-up costs as the town's.

## State aid and grants

Kinds of aid are in `capital.proposed.aid`, each with a percent, a note and links (the first link must print the rate; the check looks for it).

- **Counted from the start (`aid: repair`):** only the five projects the schools' ten-year plan shades green as "MSBA Eligible" (packet of December 9, 2026, page 39; the color is not in the
  text, so look at the page): the Finn and Woodward roofs, and heating at Woodward, Trottier and Finn. The rate is 41.32%, set for the Trottier roof in 2026. The state pays only on costs it
  accepts: Trottier's grant is at most 39% of the whole. The repair program covers heating only for a switch to heat pumps.
- **Neary counts none.** No state aid was found in the plan so far, and the schools don't mark it eligible. `try` offers two rates with one tap: 18.5%, from the superintendent's draft for the state building
  program (November 9, 2026, at 1:24:05; he called it conservative, and 2035 is when that school would open), and 41.32%. Dan's decision, December 27, 2026: full cost first, presets with sources.
- "Count none" shows the case where the state says no. The chart's scale is set with no aid, so dropping it makes the bars grow.
- The first screen's totals (likely votes, everything listed) are whole costs, before aid.
- Next to check: whether the boards decided to apply for Neary (due December 9, no outcome on record), the state's window in January 2027, and Trottier's final rate (February 2027).

## Which projects are "likely"

Likely to come to a **vote**. Never "likely to pass", and the page says so. The test, for a project taxes would repay:

1. a board or department has talked about it on the record in the past 15 months, and
2. the town is preparing it, or needs it to replace something it relies on.

Not likely by this test: reserves with no project, new amenities, items whose need may change, and lines no board has discussed. Each entry's `why` says
which, with a source. This is the site's judgment, so it is always shown with its reason and the reader can change it.

## Interest rates (`#rates`)

Six short answers (when a rate is set, whether it changes, refinancing, waiting, what moves it, existing loans), the rates on record beside the planning rate, and one loan to
try at four rates and refinanced after 10 years (`components/rate-lab.tsx`, fees left out). Rates on record: `money_plan.yaml` `capital.rates`. Never predict rates, and
always give a rate's length beside it: a 3% rate for 13 years says little about 30 years.

## The arithmetic

- Approved payments are the capital committee's December 2026 totals. They are not itemized. The yearly reasons come from the finance director's March 2026 plan
  and each loan's own schedule; the difference is a row of its own. The two are never added together.
- A new loan: equal principal plus interest on what is left, at the finance director's 4.5%. First full payment the year after the bond.
- Terms: 30 years for a school renovation, 25 for a roof, 20 for building systems, 10 for trucks, 5 for radios and gear.
- Your share: payment ÷ the town's whole assessed value × your home's value, one tax base for every year.
- Project costs have no price increases, grants or donations, and state aid only on the five eligible projects. The page says so.

## Data

`towns/<slug>/money_plan.yaml` → `capital.proposed`; checked and built by `python -m towndigest.money_plan`. The check fails when a line on the bond plan has no
entry, an amount or year doesn't match it, or a cite doesn't exist. `lib/borrowing-shared.ts` has the math, `lib/borrowing.ts` the approved side.
