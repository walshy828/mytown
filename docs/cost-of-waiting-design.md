# The cost of waiting: what delay does to a project's price

Designed 2027-01-01; the page is built (`/borrowing/waiting`). Still to do: the planner's "let the price rise" option and a figure beside each item on `/capital#put-off`. Question from Dan: how do we show whether it pays to wait, for state aid (MSBA) or just by putting a project off?

`/borrowing` answers "what does a mix of projects do to payments each year". This answers a different question, about one project: **do it now, or later?**

## What the record already gives us

| Input | Figure | Source |
|---|---|---|
| Neary, December estimate | $51M to $53M ($52M used) | School Committee, Dec 17, 2026 (meeting 1989, item 0) |
| When it would be built without state aid | Work starts June 2028, opens 2029; October's estimates already include price growth to that start | Building Committee, Oct 15, 2026, 1:10:50 |
| When it would open with state aid | 2035 if accepted the first time; 2037 if on the second try | School Committee, Nov 9, 2026, 1:26:41 |
| State's share, draft | 18.5%. The superintendent called it conservative and said a higher number is probably wise | same, 1:24:05 and 1:29:48 |
| State's share, the last Neary plan | $35,279,062 of $108,517,025 = 32.5% | document 1066, page 1 |
| State's share, Trottier roof (the faster repair program) | at most 39% of the whole | document 2556, page 9 |
| Price growth, the town's planning figure | 4% a year, compounded | document 1066, page 2 |
| Price growth, measured | 4.6% a year, 2015 to 2025; 1.8% (2020) to 8.0% (2022) in single years | Turner Building Cost Index, Q2 2026 report (national, nonresidential) |
| Redoing the study for the state | about $1M | School Committee, Nov 9, 2026, 1:28:14 |

Not on record: the December 9 decision on applying, what Neary needs in repairs while it waits, and what share the state would really pay.
The state's 2027 application window opens January 11. The chair said windows come every two years; the superintendent was going to check.

## Local price growth (researched 2027-01-01)

| Measure | A year | What it is | Limits |
|---|---|---|---|
| Prices in general | 3.1% | CPI-U, 2015 to 2025 | not construction |
| The town's figure | 4% | 2025 school options comparison (document 1066, page 1) | its table adds 4 points a year, not compounded |
| U.S. new school buildings | 4.5% | BLS price index PCU236222236222, December 2015 to December 2025; 6.1% from 2020 | national |
| Massachusetts school projects | 6.2% | the MSBA's own projection, board memo of December 21, 2022, total budget per square foot | includes bigger, more complex schools |
| Massachusetts schools, completed | 7.5% | $275 (2009) to $645 (2022) a square foot, MassINC and WRRB, October 2025, page 23 | same, and mostly new schools |

No index covers the Southborough area. The page opens on 4.5%, the middle one that measures prices only.

**What the state pays:** it counted 87% of an average project's budget in 2013 and 60% in 2022 (same memo), then raised its cap from $360 to $645 a square foot by January 2025 (board memo, August 2025).
Suburbs' average: 55% by formula, 43% paid (2008 to 2024). Taking the same 12 points off Southborough's 44.87% gives about 33%, close to the 32.5% of the 2025 Neary plan. A renovation may get less.

**Upkeep while waiting:** no current figure. The 2021 Vertex inspection lists $3,677,472 over ten years; without the roof, since replaced, $2,271,451 in 2021 prices. Offered as a tick box, off by default.

## What the numbers say (Neary, $52M, six years later)

| | State pays 18.5% | State pays 32.5% |
|---|---|---|
| Price tag in 2035 at 4% a year | $65.8M | $65.8M |
| Town's share | $53.6M: **$1.6M more** than going alone | $44.4M: **$7.6M less** |
| The same in today's money (prices in general up 2.5% a year) | $46.2M: $5.8M less | $38.3M: $13.7M less |
| Town's share if building prices rise 5.5% a year | $58.4M: $6.4M more | $48.4M: $3.6M less |

1. **Waiting isn't always dearer.** It turns on the state's share, and that is the number nobody knows yet. The tool must be able to say either answer.
2. **The break-even share** is the most useful single figure: 21% for six years at 4%. Formula: `1 − 1/(1 + growth)^years`. A resident worked out 22% for five years
   on November 9; that is how much the *price* grows. The *share* that makes up for it is 17.8%, because the state pays its part of the higher price too.
3. **How you count changes the answer.** In plain dollars 18.5% loses; in today's money it wins, because incomes and the tax base grow too. Show both. When they
   disagree, the verdict is "It depends how you count", never one of the two picked quietly.
4. **Waiting with no aid** nearly always costs more in dollars ($52M becomes $65.8M). In today's money it is $56.7M: the part that outruns other prices.

## One calculation, two questions

- **Wait for state aid:** now on our own, or later with help?
- **Just put it off:** now, or in N years?

Inputs: cost, the year that cost is priced for, years of delay, price growth, state share (0 for the second question), cost of waiting (repairs to keep the old one going, a
second study), interest rate, years to repay. Outputs: price tag, town's share, both again in today's money, yearly payment for one home, break-even share and break-even years.

Rules:
- **Don't count price growth twice.** The designers' estimates already run to a 2028 start. Delay counts from that date, not from today.
- The state pays on costs it accepts, so the input is its share of the **whole** cost. Never show the 40 to 45% base rate as what the town would get.
- Loans use `payment()` and `interestOf()` in `web/src/lib/borrowing-shared.ts`. The new functions go beside them, so the two pages can't disagree.
- Say what money leaves out: years in the old building, a different design under the state's rules, and the chance of a no.

## How a reader meets it

**Simple: three steps, one picture.**
1. Pick a project (or arrive from one).
2. Drag **one** slider: "Wait how many years?" The price tag grows as you drag.
3. For school projects, pick the state's share from named choices: *Nothing*, *The draft's guess (18.5%)*, *Like the last Neary plan (32.5%)*. Real cases, not a blank box.

The answer is a sentence first ("Waiting six years would cost the town about $1.6 million more"), then two bars on one scale (now / later, the state's part hatched), then
"On your home: $X a year or $Y". The sentence has three forms: costs more, costs less, depends how you count.

**Research adds:** price growth (4%, measured, or typed), today's money, interest, cost of waiting, accepted first try / second try / never; a line of the town's share by year of delay with
the crossing point marked; a grid of state share by years of delay, colored by which route costs less; the yearly index; every source.

**A range, not a point.** Draw the later bar with a band from 3% to 5.5% growth. The seven six-year stretches since 2013 ran from 4.1% to 5.0% a year, which is narrow; single years are not.

## Where it goes

1. **`/borrowing/waiting?project=neary`**, in the money family. The address keeps the project only, as on `/borrowing`, so a made-up mix is never shared as the town's.
2. **Topic pages:** a small card, "What does waiting cost?", answer sentence, two bars and the slider, linking to the full page. On Neary it sits at the "apply to the state or not" question
   under What's being decided. Any topic named by a project in `money_plan.yaml` can have one.
3. **`/borrowing` planner:** moving a project's first payment leaves its cost alone today. Add "Let the price rise while it waits" on the Assumptions tab. Smallest step, and it makes that control honest.
4. **`/capital#put-off`:** beside each item put off, "about $X more at 4% a year", marked as our estimate.

## Different things grow at different rates

One rate for everything would be wrong. Start with two in `money_plan.yaml`: **building work** (4%, the town's own) and **vehicles and equipment** (needs a source first; until then the reader
types one). Roofs and heating are building work, but waiting also risks emergency repairs. We have no figure for that, so name it and don't price it.

## Evidence from our own record, later

The best proof is the town's own history: what an item cost when first asked for and when bought. The ledger can't show it yet: only two items carry one key across years with different prices, and
one of those (the brush truck) changed from replacement to repair. Matching more items (`capital --keys`) is worth doing. Compare only the same scope: the
Neary roof doubled from a 2021 estimate of $1.4M to $2.9M built, but the work wasn't the same.

## Build order

1. **The math and its tests** in `borrowing-shared.ts`; `waiting:` in `money_plan.yaml` (growth rates, index by year, each project's dates and named state shares, all cited), checked by
   `money_plan --check`; an entry in `refresh.yaml`.
2. **The page**, Simple and Research, with Neary and "just put it off" for the other listed projects.
3. **The Neary card** and the planner checkbox.
4. **The `/capital` line**, then the ledger matching.

Steps 1 and 2 are built, with a link card on topic pages. In December the building committee favored a separate Special Town Meeting for Neary, not the March 20 Annual Town Meeting.

## To settle

- Did the boards decide on December 9 to apply? If they chose not to, the page explains a choice made rather than one ahead.
- A better state share, from the building committee's finance group or the state's figures for recent renovations (not new schools).
