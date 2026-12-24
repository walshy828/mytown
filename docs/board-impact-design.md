# Board impact: does a board's work get used?

_Exploration, 2026-12-24. Step 1 (tracing) tried twice the same day: 71%, then 89% right. For an offline report only; nothing is on the site. Builds on [boards-design.md](boards-design.md) and ROADMAP "Influence"._

**Short answer.** We can judge a board on what happened to its work. We can't yet put a fair score on every board. Town
Meeting recommendations are ready to measure. Recommendations from one board to another need a new tracing step first.

**Name.** Call it *impact*, not *effectiveness*. The record shows whether work was used, not whether it was good.

## What the record shows today

Counts are 2026 summaries (Jan 1 to Dec 24) unless noted, by rules, with housekeeping items left out.

| Test | Result | What it means for a score |
|---|---|---|
| Advisory's advice at Town Meeting, 2013-2026 | Supported: 328 of 359 articles passed (91%). Opposed: 13 of 40 passed (33%) | Usable now. "Opposed" says far more than "supported", since most articles pass |
| Advisory and Select Board on the same article, 2013-2026 | Same side on 363 of 373 (97%). Of the 10 splits, Town Meeting went the Select Board's way on 6 and Advisory's on 2; 2 were set aside | A first look at independence. Agreement may mean the second review adds little, or that issues were settled earlier |
| Articles by who proposed them, 2013-2026 | Community Preservation 75 of 78 passed. Planning Board 22 of 42 (16 set aside, 4 failed) | Usable, but set aside isn't failure: several came back later |
| Votes a board passed on to another body | 184 in all; 98 are the Select Board's and Advisory's. Only 10 boards have 5 or more | Most boards have too few for a percentage |
| Finding what happened next by matching topics | Read by hand for the other 86: 33 right, 30 wrong, 23 with nothing found | **Not good enough to score.** It takes a reading step |
| Share of items that end in a vote | Assessors 24 of 30; Trails 4 of 61 | **Misleading.** It measures the kind of job, not the value |
| Topics seen at 3+ meetings with no vote | Conservation 5 of 9, Select Board 6 of 36, Planning 6 of 20 | A prompt to look, not a fault: Conservation's are often waiting on an applicant |

Examples a score has to get right:

- **Overruled, but it won.** The Select Board opposed the Peninsula Trail footbridge money. The Community Preservation
  Committee backed it, and Town Meeting approved it (Oct 17).
- **Heard and refused.** The Stewardship Committee asked to keep $100,000 for the Breakneck Hill cleanup. The Select Board
  said no (Oct 6).
- **Used, then lost.** The ZBA's two-family bylaw reached Town Meeting with Select Board support and fell short of two thirds, 85-80.

## Compare boards only with boards that do the same job

| Job | Boards, for example | The question |
|---|---|---|
| Recommends | Advisory, Capital Planning, Community Preservation, Wastewater, Cemetery Expansion, building committee | Was the advice taken, changed, refused or never answered? |
| Decides | ZBA, Conservation, Planning (permits), Assessors | Do cases finish, and how long do they take? |
| Runs something | Trails, Library, Tricentennial, Stewardship, Housing Authority | Did it deliver what it set out to do? |

A board with two jobs (Planning, Select Board) gets a result for each. The `powers` field in the board charters is the
start; about a dozen say "unknown" and need setting by hand.

## Criteria (for boards that recommend)

| Criterion | Weight | Full marks | No marks |
|---|---|---|---|
| **Used** | 35 | Adopted, or adopted with changes | Refused, or no answer after 180 days |
| **Mattered** | 25 | Large dollars, homes, land, a lasting rule | Housekeeping |
| **Added something** | 20 | Changed an amount or condition, brought new facts, or disagreed with reasons | Repeated what another board had already said |
| **Moved it along** | 20 | A clear recommendation in a few meetings | The same topic again and again, no result |

The weights are a starting judgment, not derived from data. Rules that keep it honest:

- **Refused and unanswered are different.** An unanswered recommendation counts against the body that didn't answer as well.
  Show that list for the Select Board.
- **"Mattered" can't use topic rank.** Rank rises with board activity, so a busy board would raise its own score. Use the
  Under the radar *stakes* counts (dollars, homes, lasting change).
- **Goals can't be a criterion yet.** Goal tags were retired because every top topic matched one. A fixed list of 5-8 town
  outcomes, set by a person, could replace them.
- **No score on thin evidence.** Under 8 traced recommendations, or under half of meetings summarized, shows "not enough
  record". Council on Aging has 13 meetings and no summaries.
- **Every score opens to its list**: the recommendation, what happened, the source.
- **Boards, never people.** Members are mostly volunteers.
- **It shows use, not cause.** A board can be right and ignored, or adopted because everyone already agreed.

## Steps

1. **Trace recommendations.** One row each: board, what it asked, of whom, date, result (adopted / changed / refused / no
   answer / pending), the later meeting item, a quote. Rules find the candidates; a Haiku agent picks the real follow-up or
   says none; a check confirms the quotes. Trial on Community Preservation, Capital Planning, Personnel and ZBA, then compare
   with the 86 read by hand. Go on only if at least 9 in 10 are right.
2. **"What happened to its recommendations"** on each board page: facts, no score.
3. **Score for editors only**, on boards with enough record. See whether the order survives changing the weights; if it
   doesn't, the score isn't ready.
4. **Decide about publishing**, with the method on `/how-it-works`.

## Step 1, first trial (2026-12-24)

`worker/towndigest/rec_trace.py`: `--export DIR --board X` → one `town-reader` (Haiku) agent per board → `--validate` → `--report DIR`.
Files only, nothing stored. Four boards, 148 meeting items, 47 traced asks, about 617,000 Haiku tokens. The main model read every
trace against the record (`data/handoff/2026-12-24-rec-trace/trace-judged.json`). **It misses the 9-in-10 bar.**

| Board | Traced | Really its recommendation | Result right |
|---|---|---|---|
| Community Preservation | 10 | 5 | 3 |
| Capital Planning | 29 | 15 | 9 |
| Personnel | 5 | 5 | 5 |
| ZBA | 3 | 3 | 3 |
| **All** | **47** | **28** | **20 of 28 (71%)** |

- **Finding the follow-up works.** Of the 22 it linked for real recommendations, 21 were the right item (topic matching: 33 of 63).
- **Deciding what is a recommendation doesn't.** 19 of the 47 weren't: working questions to a department head, an applicant's
  request to the board. 18 of the 28 asks with no formal vote were wrong this way, against 1 of the 19 with one.
- **"Changed" was never right** (0 of 6). Two came from our own export, which printed an article's first figure as its amount.
- **Three answers were missed**, among them the facilities van: taken off the warrant, then bought from the reserve fund.
- One recommendation was left out (Personnel, 5% pay grid, Sept 8).

Changed since, not yet re-run: only formal votes are traced, the misleading amount is gone, "changed" is defined more tightly and
covers another route. On the 19 asks with a vote the first trial got 14 right; the amount fix should make it 16 (84%).
**Cost of votes only:** 10 real recommendations made by consensus drop out, among them the ZBA's accessory dwelling bylaw.

## Step 1, second trial (2026-12-24)

Same day, frozen rules, three boards it hadn't seen, about 540,000 Haiku tokens. Answer key written before the output was opened
(`data/handoff/2026-12-24-rec-trace-2/trace-judged.json`). **41 of 46 real recommendations right (89%), just under the bar.**

| Board | Traced | Really its recommendation | Result right |
|---|---|---|---|
| Advisory | 28 | 28 | 27 |
| Planning | 14 | 13 | 11 |
| Conservation | 5 | 5 | 3 |

- Votes only fixed the first trial's fault: 1 of 47 traces was not a recommendation (it was 19 of 47).
- Advisory flatters the total: its asks are numbered articles. Planning and Conservation alone are 14 of 18 (78%).
- One trace stated something false: that a different resident got the Stewardship seat. The transcript shows it was the member the
  Commission asked for. Never publish a trace unread.
- A miss that isn't the agent's: Cori Gould's appointment is only on the Town Clerk's roster, which the export doesn't include.
- Also left out: the 120 Turnpike Road land gift, and Advisory's positions printed only in the warrant, its report or at Town Meeting.

**Decision (Dan):** use it for an offline infographic, not the site. Hand-corrected data for 2026 is in
`data/reports/board-impact-2026/` (git-ignored): `advisory-articles.csv` (from `tm_recommendations`, no AI tracing needed) and
`other-boards.csv`. No scores.

Also needed: capital items rarely share an `item_key` between "recommended" and "voted", so Capital Planning's ranked list
can't be followed to the vote until those are set.
