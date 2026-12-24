# Why taxes rose: the full research record

Researched 2026-12-24. This is the record behind the summary page [Why taxes rose](/budget/why): every finding, its source, how the numbers were worked out, what was wrong along the way and what is still unknown. Anyone picking the work up later (a person or an AI session) should start here.

## How the pieces connect

1. **People:** residents, students, school staff and town staff are counts. They say who the town serves and who it employs.
2. **Spending:** the general fund by function says what the money bought. School employees' health and pensions sit in "fixed costs", not in "education".
3. **Revenue:** spending is paid by taxes, state money and other revenue. When state money falls, taxes must cover more even if spending does not change.
4. **Inflation:** every dollar comparison is restated in FY2026 dollars, so price rises are taken out.

So the tax increase splits into: more spending, plus less state money, less growth in other revenue.

## Headline figures (FY2026 dollars, US city average CPI)

| | Then | FY26 | Change |
|---|---|---|---|
| Total property tax levy (FY10) | $46.8M | $56.4M | +20% |
| Average single-family bill (FY10) | $11,680 | $14,230 | +22% |
| Tax revenue (FY15) | $53.0M | $60.0M | +$7.0M |
| State money (FY15) | $7.5M | $4.1M | -$3.4M |
| All revenue (FY15) | $63.4M | $67.4M | +$4.1M |
| Spending (FY15) | $62.9M | $67.6M | +$4.7M |

An earlier pass used the Boston-area index (series CUURS11ASA0) and got slightly different figures: bill +23%, levy +22%, spending +$5.0M, state money -$3.4M. The conclusions are the same. The page uses the US index because the rest of the site does.

## State money: the two step-downs

State revenue in DLS Schedule A above the yearly state aid on the cherry sheet (not inflation-adjusted):

| FY | 2015-2017 | 2018-2019 | 2020-2023 | 2024-2026 |
|---|---|---|---|---|
| Above yearly aid | about $2.2M | about $2.25M | about $0.9M | about zero |

- The second step matches school building reimbursements: **$920,943** expected in the [FY23 financial statements](/documents/228?page=35) and budgeted to end in FY24 ([FY23 budget](/documents/171), [FY24 budget](/documents/169)).
- The first step (about $1.3M, after FY19) looks like an earlier reimbursement ending. **No document confirming it was found.**
- Debt service also fell, from $4.8M to $2.5M in today's dollars, as the matching bonds and others were paid off. That offsets much of the lost reimbursement.
- Yearly state aid itself (Chapter 70 and general government aid) rose from $3.2M to $4.1M, not adjusted.

## Town staff from the Census (2012, 2017, 2022)

Source: [Annual Survey of Public Employment and Payroll](https://www.census.gov/programs-surveys/apes.html), census years, March headcounts. Southborough's unit ID is 22301404100000. All Southborough non-school figures were reported by the town (flags R or C). School figures for 2012 and 2017 were estimated by Census (flag G), so school counts here come from state education data instead. Southborough is not in the 2024 sample.

| Full-time, not schools | 2012 | 2017 | 2022 |
|---|---|---|---|
| Police, all | 19 | 22 | 25 |
| of which sworn | 19 | 16 | 20 |
| Fire | 21 | 22 | 23 |
| Administration and finance | 26 | 25 | 25 |
| Highways | 13 | 12 | 11 |
| Libraries | 6 | 2 | 6 |
| Water | 4 | 9 | 2 |
| Parks, welfare, health, other | 10 | 4 | 7 |
| Total | 99 | 96 | 99 |
| Part-time | 74 | 63 | 36 |

Non-school, non-utility full-time staff per 1,000 residents, reported figures only: Southborough 9.8 / 8.7 / 9.5 (2012 / 2017 / 2022); Westborough 7.9 / 7.7 / 9.3; Hopkinton 7.0 (2017) and 7.0 (2022); Northborough 6.4 (2012). Services differ between towns and small towns need minimum staffing, so this is a question, not a finding of overstaffing.

## School staff compared

Students per staff member (all staff; [state staffing data](https://educationtocareer.data.mass.gov/resource/j5ue-xkfn.json) and [enrollment](https://educationtocareer.data.mass.gov/resource/t8td-gens.json)):

| | 2010 | 2016 | 2024 | 2026 |
|---|---|---|---|---|
| Southborough K-8 | 6.9 | 5.7 | 5.4 | 5.4 |
| Northborough K-8 | 7.4 | 6.5 | 5.8 | 5.8 |
| Westborough (K-12) | 8.1 | 6.9 | 6.4 | 5.9 |
| Hopkinton (K-12) | 8.7 | 8.1 | 7.7 | 7.4 |
| Ashland (K-12) | 9.2 | 8.1 | 7.7 | 8.2 |
| Algonquin (9-12) | 8.6 | 8.2 | 6.2 | 6.5 |
| Massachusetts | 7.8 | 7.3 | 6.2 | 6.1 |

## Corrections made during the research

- "Police grew from 12 to 13 officers" was wrong: those annual report figures leave out sergeants and lieutenants. Total sworn officers were 23 in August 2025.
- The December 22 Select Board packet was expected to hold staffing figures. It does not.
- DLS Schedule A headcounts (333 to 496) include everyone paid, part-time and seasonal too. They are not positions. The site's About page shows them as "employees".
- "Residents pay more as a share of income" is not supported: the average bill was 9.0% of DOR income per resident in FY10 and 8.9% in FY26. FY27 shows 11.8%, mostly because the income figure fell from $159,609 to $127,127.

## Raw data and how to rebuild it

| File | What is in it |
|---|---|
| [money-by-year.csv](/budget/why/data/money-by-year.csv) | DLS Databank series by fiscal year: revenue, spending, levy, tax bill, income, state aid, benefits |
| [census-town-staff.csv](/budget/why/data/census-town-staff.csv) | Census staff by function for Southborough and four neighbors |
| [school-staff-fte.csv](/budget/why/data/school-staff-fte.csv) | State staffing data by job, district and year |
| [enrollment.csv](/budget/why/data/enrollment.csv) | Students, share with disabilities and English learners |
| [inflation-cpi.csv](/budget/why/data/inflation-cpi.csv) | BLS consumer price index, US and Boston |

The script `scripts/research/headcount_data.py` rebuilds the Census, school and inflation files. DLS figures come from the site's `fiscal_metrics` table ([Databank](https://dlsgateway.dor.state.ma.us/reports)).

---

# Detailed notes on staffing

## The short answer

- Most of the town's staff are in schools. Of 350 benefit-eligible employees in the July 2022 retiree-health valuation, 246 were school (K-8), 57 town, 19 police, 22 fire and 6 water. Algonquin's staff are on top of that (the regional district has its own payroll).
- School staffing rose while K-8 enrollment fell, mostly **paraprofessionals and specialists, not classroom teachers**. Most of that rise had happened by about 2016-2019.
- The town side grew more recently: police, dispatch and a few positions since about FY23.
- Headcount alone does **not** explain budget growth. Since FY18, benefit-eligible staff grew about 4% (359 to 372 in 2024) while health insurance cost grew about 25% over FY18-FY24, and much more since.

## What drove spending, FY15 to FY26 (DLS Databank, general fund)

| Function | FY15 | FY26 | Change | Share of growth |
|---|---|---|---|---|
| Education (K-8 plus regional assessments) | $25.9M | $36.1M | +$10.2M (+39%) | 46% |
| Fixed costs (health, pensions, other benefits) | $5.5M | $11.3M | +$5.7M (+104%) | 26% |
| Public safety | $4.0M | $7.1M | +$3.1M (+76%) | 14% |
| General government | $2.4M | $4.4M | +$1.9M (+79%) | 9% |
| All other (works, debt, library, human services) | | | +$1.2M | 5% |
| **Total** | **$45.5M** | **$67.6M** | **+$22.1M (+49%)** | |

## Schools: staff by type (FTE, state staffing data; "2016" = school year 2015-16)

### Southborough K-8

| | 2008 | 2010 | 2013 | 2016 | 2019 | 2021 | 2024 | 2026 |
|---|---|---|---|---|---|---|---|---|
| Students | | 1,556 | 1,422 | 1,305 | 1,273 | 1,216 | 1,304 | 1,323 |
| **All staff** | 222 | 227 | 213 | 227 | 238 | 222 | 242 | 247 |
| Teachers (incl. co-teachers, support) | 117 | 116 | 104 | 109 | 93 | 108 | 110 | 112 |
| Paraprofessionals | 55 | 62 | 58 | 66 | 69 | 51 | 66 | 73 |
| Specialists and support | 29 | 27 | 29 | 28 | 52 | 37 | 37 | 34 |
| Office and IT | 14 | 14 | 15 | 15 | 16 | 16 | 17 | 16 |
| Administrators | 8 | 8 | 7 | 9 | 8 | 10 | 12 | 12 |
| Students per staff member | | 6.9 | 6.7 | 5.7 | 5.3 | 5.5 | 5.4 | 5.4 |

The 2019 jump in specialists and drop in teachers is partly reclassification (for example 9 "instructional coaches" that year).

### Algonquin (Northborough-Southborough regional)

| | 2008 | 2010 | 2013 | 2016 | 2019 | 2021 | 2024 | 2026 |
|---|---|---|---|---|---|---|---|---|
| Students | | 1,409 | 1,482 | 1,457 | 1,450 | 1,355 | 1,194 | 1,204 |
| **All staff** | 164 | 163 | 164 | 178 | 192 | 194 | 194 | 186 |
| Teachers | 105 | 103 | 102 | 108 | 118 | 113 | 110 | 105 |
| Paraprofessionals | 9 | 14 | 15 | 20 | 23 | 27 | 34 | 32 |
| Students per staff member | | 8.6 | 9.0 | 8.2 | 7.6 | 7.0 | 6.2 | 6.5 |

Related: students with disabilities rose from 12.7% to 18.6% of K-8 (2016 to 2027) and from 10.2% to 16.5% at Algonquin. That fits the paraprofessional growth; the record does not show how much of it caused it.

## School salary and budget

- K-8 approved budget: $18.9M (FY16), $20.8M (FY20), $23.1M (FY24), $26.1M (FY27). History back to FY02 is on page 61 of the [FY27 K-8 budget book](/documents/303?page=61).
- K-8 salaries (accounts 51xxx): $19.5M FY24 actual, $20.2M FY25 actual, $20.9M FY27 budget. Special education salaries: $5.3M FY23, $5.9M FY27.
- Rough scale only: about 20 more K-8 staff than in 2016, at roughly $80K each, is $1.5-2M of the $7.2M budget growth since FY16. The rest is pay rates, out-of-district tuition and other costs.

## Town departments

Salaries appropriated or spent, from Town Meeting warrant tables in the annual reports (parsed; excludes water, schools and benefits):

| | FY14 budget | FY17 actual | FY24 actual | FY26 |
|---|---|---|---|---|
| Police | $1.55M | $1.74M | $2.12M | $2.64M |
| Dispatch (inside police before FY23) | | | $0.35M | $0.55M |
| Fire | $1.64M | $1.81M | $2.24M | $2.61M |
| Public works (highway, cemetery, tree) | $0.91M | $0.84M | $0.97M | $1.17M |
| All town departments | $6.4M | $7.1M | $9.3M | $11.2M |

FY14 to FY26 is about +75%, including raises.

Head counts printed in annual reports:

| Department | Earlier | Recent |
|---|---|---|
| Fire (full-time, below chief) | 19 (2013), 20 (2014), 21 (2015-2017) | 21 (2022, 2023) |
| Police officers below lieutenant (annual report wording) | not printed before 2023 | 12 (2024), 13 (2025) |
| Police, all sworn | | 23 (Aug 2025), two more due April 2026 ([MySouthborough](https://www.mysouthborough.com/2025/08/20/update-on-police-staffing/)) |
| Dispatchers (full-time) | 5 (2023) | 6 (2024), 7 (2025) |
| Public works (full-time) | 16 (2019-2024) | 17 (2025) |

### The 2024 public safety staffing study

Municipal Resources Inc. (MRI), about $25,000, dated August 2024. The report itself was **not found** on the town site; what we know comes from documents that quote it.

- **Police:** add a second lieutenant (Town Meeting approved $76,733 for half of FY25, [STM minutes](/documents/698)) and more officers. The number is quoted as "at least 8" ([MySouthborough](https://www.mysouthborough.com/2025/08/20/update-on-police-staffing/)) and as 9 (Police Chief, [Select Board 2/24/26](/documents/2524)). Town Meeting 2025 approved three, phased in.
- **Fire:** 6 firefighters per shift. Authorized then was 5, actual usually 4, sometimes 3. The department says overtime now staffs 5, meeting about 75% of the recommendation ([Select Board packet 11/17/26](/documents/1630)).
- **Why police:** MRI reported eight experienced officers lost to other agencies in five years ([MySouthborough](https://www.mysouthborough.com/2024/09/26/stm-article-16/)).

### The 2020 Town Staffing Study

The December 2026 [governance study](/documents/2509) says the Community Development Department came out of it. No copy or other description turned up.

## Pay study now under way (affects FY28)

A draft classification and compensation study by MGT ([Personnel Board packet, 11/30/26](https://southboroughma.gov/DocumentCenter/View/6548/20261130-Personnel-Board-Packet), covers non-union "SAP" town employees):

- 12 pay grades instead of 9; ranges set at the 60th percentile of comparable towns.
- Five positions are below the new minimums and one is above the maximum. 58 job questionnaires were returned (not a staff count).
- The Town Administrator intends to fund it from July 1, 2027, through a warrant article. No cost has been developed yet.
- 14 appeals were filed; recommendations go to the Personnel Board in early January 2027.

## State review, August 2024 (DLS Financial Management Review)

It has **no staffing-level or headcount analysis**. What bears on this question:

- The budget has run a structural deficit: over 10 years, reserves covered 3.19% of operating budgets on average (about $1.75M a year), and recurring costs include salaries and benefits (PDF pages 10-11).
- Total reserves in FY24 were 4.97% of the budget, fifth lowest in the state (average 19.57%) (page 12).
- It recommends a consolidated finance department and tighter payroll controls (pages 19-24). Neither is a finding about how many people the town employs.

## Benefits, where the growth is fastest

Town budget department 910 (covers town and K-8, not Algonquin):

| | FY23 actual | FY24 actual | FY25 actual | FY26 budget | FY27 request |
|---|---|---|---|---|---|
| Health insurance | $5.2M | $5.5M | $5.8M | $6.9M | $7.9M |
| Pension assessment | $2.6M | $2.8M | $3.1M | $3.3M | $3.6M |
| All benefits | $8.8M | $9.3M | $9.9M | $11.3M | $12.7M |

Health insurance was about $3.9M in the mid-2010s. Retiree members rose from 182 to 207 (2018-2024). Pension assessments mostly follow the county system's funding schedule, not current headcount. Source: [FY27 budget detail](/documents/172).

## Where things stand (FY28)

A projected shortfall and a possible override. Figures discussed in November 2026: a no-override budget would cut roughly 14-15 positions; the police Budget B removes one officer. The Personnel Board's memo says the Select Board agreed to consider no new hours, positions or services for FY28 (seen in a search result, not checked against the record).

## Claims to treat with care

- "Municipal headcount up 14.3% in 10 years": from Atlantic Management's [presentation for its own zoning article](/documents/2559?page=3). The method isn't shown.
- **DLS Schedule A** shows 333 employees in FY15 and 496 in FY26 (+49%), with wages from $18.0M to $26.4M (+47%). It counts people paid, including part-time and seasonal, and it jumps around (412 to 520). School FTE rose about 6% over a similar period, so this is **not** a measure of added positions. The site's About page states the +49% as "employees".

## Sources we have, and what's missing

| Source | Covers | Status |
|---|---|---|
| State staffing data ([E2C, dataset j5ue-xkfn](https://educationtocareer.data.mass.gov/resource/j5ue-xkfn.json)) | FTE by job type, 2008-2026, both school districts | Saved as school-staff-fte.csv |
| School budget books FY22-FY27 | Staff by school and subject, salaries by account | Stored; staff tables loaded for FY24-26 only |
| Retiree health (OPEB) audits FY21-FY24 | Benefit-eligible staff by group, payroll | Stored |
| Annual reports 2013-2025 | Department salaries, some head counts | Stored; not extracted into tables |
| FY25-FY27 town budget detail | Every town position, grade and pay | Stored (names individuals; use totals only) |
| DLS Databank | Spending by function, Schedule A payroll | Loaded |
| 2024 public safety staffing study (MRI) | Police, fire and dispatch recommendations | Report not found; quoted elsewhere |
| 2020 Town Staffing Study | Town Hall organization | Not found |
| Personnel Board packet 11/30/26 | Pay study status | Read; no position counts |
| [Select Board packet 12/22/26](https://southboroughma.gov/DocumentCenter/View/6643/20261222-Select-Board-Packet) | Nothing on staffing | Read: golf certification contract, donations, a payment in lieu of taxes |
| [DLS Financial Management Review, Aug 2024](https://www.mass.gov/doc/southborough-financial-management-review-august-2024/download) | Finances and finance-office structure | Read in the browser; not stored in the site |
| [Census public employment survey](https://www.census.gov/programs-surveys/apes.html), 2012, 2017, 2022 | Staff by function | Saved as census-town-staff.csv |

## What would complete the picture

1. One town-side FTE table by department, FY15 to FY28, built from the budget detail and staffing studies (ask the Town Administrator if it exists, and for the MRI report and the 2020 study).
2. Algonquin salaries by account (the regional budget's account codes aren't split out yet).
3. A split of each year's cost growth into more people, raises and benefit price.

---

# Drivers and open questions

## What is driving it

**Supported by the data**

- **Fewer students, same staff (2010-2016).** This is most of the K-8 ratio change.
- **More paraprofessionals.** K-8 went from 62 to 73 (2010-2026) with fewer students. Algonquin went from 14 to 32.
- **More students with higher needs.** K-8 students with disabilities rose from 12.5% to 17.7% (state: 17.0% to 21.1%), English learners from 3.0% to 7.5%.
- **Benefit prices.** Benefit-eligible staff grew about 4% from FY18 to FY24. Health insurance cost grew much faster.
- **Pay has not run far ahead of inflation.** Covered payroll for benefit-eligible town and K-8 staff was about $28M in FY18 and $29M in FY24 in today's dollars.
- **Public safety positions.** Police and fire went from 40 to 48 full-time (2012-2022). Since then a second police lieutenant and three officers were approved, and dispatch grew from 5 to 7.

**Likely but not tested**

- Small schools carry fixed staff, so staff can't fall in step with enrollment.
- Special education needs explain the paraprofessional growth.
- Police turnover, new development and new state requirements explain public safety growth.

## Open questions

| Question | Why it matters | Where the answer may be |
|---|---|---|
| What has town staffing by department been since 2022, in full-time equivalents? | The Census series stops at 2022 | Town Administrator; annual budget detail |
| Why does Southborough have more town staff per resident than Hopkinton? | Tells fixed minimums from choices | Department-by-department comparison |
| What did the 2024 public safety study and 2020 staffing study recommend? | Explains the town-side adds | The two reports (request to be sent) |
| How much of the school staff growth is required by student plans? | Separates choice from obligation | School Committee, special education director |
| Why did K-8 staff not fall with enrollment in 2010-2016? | The main ratio change | School Committee budgets and minutes of those years |
| What did each building need as a minimum? | Bears on the Neary decision | School staffing by building, class sizes |
| Of each year's cost growth, how much is people, pay or benefit price? | The core of the override debate | Payroll and budget by year |
| How do tax bills compare with similar towns? | Tells high from normal | DLS Databank peers |
| What will FY28 cuts do to these ratios? | What happens next | Budget A and B documents, Town Meeting warrant |
