# When an agenda item becomes a topic

Status, 2026-12-24: step 1 is built, and the review's merges, closings and removals are applied (removed = hidden). 46 split-up items moved to their topic
and the 6 watch-list topics taken off the list (`topics.watch_topic`: hidden, still counted, page kept). Still open: the 15 catch-alls and steps 3-6. The sections on "today" describe the site before step 1.
Topic by topic: [topic-review-2026-12-24.csv](topic-review-2026-12-24.csv).

## The rule

**An item is something a board did at one meeting. A topic is a matter that keeps coming back.** An item earns a topic when the
same matter returns, over time, and is still going. An editor approves it.

| Stage | What gets it there | Where it shows |
|---|---|---|
| Item | One meeting | Meeting page, Headlines, Calendar, search |
| Watch list | A second meeting within 12 months | Admin only; the AI is told its id so later items join it |
| Recommended | **2+ boards at 2+ meetings, at least 14 days apart**, or **3+ meetings of one board over at least 30 days**; within 12 months, and still open | Admin → Review queue |
| Topic | An editor approves | Topic page, ranking, AI writing |
| Asleep | No meeting in 90 days, no dated step in the next 60 days, not on a coming agenda, no active sub-project (automatic, wakes by itself) | Page stays, leaves the ranking and the AI rewrites |
| Closed | A final outcome is on record, or 12 months asleep (recommended, an editor confirms) | Page stays, leaves the ranking |

What counts:

- A joint meeting is one meeting. Minutes, consent agendas and hearings continued without discussion don't count.
- "Still open" means a next step is on record, or it came up in the last 120 days with no final decision.
- Documents alone don't promote a matter. They support one that boards are discussing.

**Early recommendations.** Some matters shouldn't wait. These go to the queue at the first meeting, labeled with the reason, and an
editor still decides: an article on a coming warrant or ballot, a cost to the town of $1 million or more, or a development project (the existing
`projects.py` rule). An editor can also create a topic at any time.

## What happens today

1. **One meeting item makes a live topic.** `sync_meeting` (`worker/towndigest/topics.py`) inserts a topic for any id it doesn't know, with no
   threshold or review. The weekly digest (`apply_topic_updates`, `ai/digest.py`) can do the same. Ids from document cards already go to the review queue.
2. **The AI sees only part of the topic list.** Summaries get at most 80 known topics; 131 are eligible. For the other 51 it has to make up an id or
   use a general topic, which invites duplicates.
3. **Matters get split up.** Items are filed one meeting at a time and nothing regroups them later.

Of the 33 topics created since December 21, 25 don't meet the rule as filed.

### Cannabis delivery

The topic shows one Board of Health discussion on July 7. The matter actually went to a second board: on August 11 the Select Board declined to
opt out, so delivery is allowed. That item is filed under "Select Board routine business", because the August meeting was summarized two days before the
July one and no cannabis topic existed yet. So the page is thin, and it also leaves out the outcome.

It would meet the count (2 boards, 2 meetings, 35 days) but not "still open". It belongs on the watch list, with the two items linked.

## Why this threshold

Replayed on the 123 topics that have meeting items, as they are filed now:

| Rule | Pass | Fail | Notes |
|---|---|---|---|
| Any one meeting (today) | 123 | 0 | |
| 2+ meetings | 100 | 23 | Lets in two back-to-back sessions |
| **Recommended** | **91** | **32** | |
| 2+ boards and 3+ meetings over 60 days | 78 | 45 | Drops police body cameras, the Fay School addition, the library building and Vision 2032 |

Requiring several boards **and** several months is too strict: many real matters stay with one board. For matters first seen since December 2025
that passed, the median wait was 56 days, which is why early recommendations matter. From June to December, 15 topics reached
the threshold, about two a month to review. Regrouping will change that number somewhat.

## Counting alone is not enough

**Too low.** "40-42 Central Street" has 2 meetings filed under it and 16 in the record; most sit in two general topics. The Parkerville Road landfill has
1 filed and 6 in the record, across three bodies. Deleting everything with a low count would lose both.

**Too high.** 154 Turnpike Road came up at about ten Planning Board meetings, mostly a lighting hearing continued again and again. Hence the rule on
continued hearings, and an editor's approval at the end.

**Hidden.** General topics hold recurring matters that never got a page. The Town Clerk vacancy came up at 5 Select Board meetings from August to
November. The Extended Day program came up at 4 or more School Committee meetings. The Finn and Neary principal searches ran for months and are finished.

So regrouping comes before counting.

## Review of the 137 topics

46 don't meet the rule as filed: 32 with too few meetings and 14 with no meeting item at all. After looking for each one's items elsewhere:

| Recommendation | Topics | Which |
|---|---|---|
| Keep | 86 | 75 pass as filed. 11 more stay, mostly because their items are filed elsewhere: 40-42 Central Street, Parkerville landfill, Northboro Road land, subdivision rules, zoning enforcement policy, Algonquin capital and others |
| Merge | 14 | Such as Algonquin boosters → Algonquin athletics, data centers → zoning bylaw updates, grants policy → financial policies, tobacco and the asphalt plant → Board of Health |
| Watch list | 6 | Cannabis delivery, regional fire services, bus route redesign, hate and bias incidents, tax payment plans, school choice |
| Close | 7 | 352 Turnpike Road (approved in March), native landscape rules (adopted in May), Park Central, Senior Center renovation, Burnett House, Fire Department strategic plan, Saint Mark Street park |
| Catch-all | 15 | "Select Board routine business", "Zoning appeals", "School calendar" and similar |
| Remove | 3 | One has no evidence; two rest on a single document from 2013 or 2016 |
| Already closed | 6 | No change |

**Catch-alls are not topics.** They are needed so routine items have a home, but they shouldn't be ranked (Select Board routine business is 21st)
or get AI-written pages. Mark them as a separate kind.

This review matched items by keyword and then read the titles and summaries. Check the merges before approving them. Older meetings are only partly
summarized, so counts for before 2026 run low.

## Sleep and close (built 2026-12-24)

**Quiet does not mean finished, so sleeping is automatic and closing is an editor's decision.** Replayed on the first of each month, May to
September 2026, over the topics listed today:

| No meeting for | Asleep on those dates (5 added up) | Came up again within 60 days | Within 90 days |
|---|---|---|---|
| 60 days | 111 | 48% | 59% |
| **90 days** | **65** | **43%** | **55%** |
| 120 days | 33 | 36% | 55% |

- Closing at 90 days would be wrong about half the time. Sleeping costs little when wrong: the next meeting wakes the topic.
- A final vote is no better a sign. Of 63 times a topic's latest items were all settled with no next step, it came back within 180 days 60 times.
- Limits: 2026 is the only year with near-full summaries, summer is slow and fall is busy, and today's topics are ones that lasted, so the
  return rates run high. Check them again in mid-2027.

**Sleep** is worked out from the meeting record each time, not stored. `status` (open / watching) is set by the page writer and doesn't track activity:
15 of 34 "watching" topics met in the last 60 days, and 9 of 67 "open" ones hadn't in 90. A sleeping topic is still offered to the AI and still matched, or
nothing could wake it. A parent stays awake while a sub-project is awake.

**Close** is recommended when a final outcome is on record (project approved, contract signed, article done, appeal ended), the page has no
open question a board still has to answer, and it has been quiet 30 days; or after 12 months asleep. A yearly matter (tax rate, budget process) sleeps between
rounds and isn't closed. A closed topic that comes up again goes to the review queue to reopen.

### Today's 101 open topics

| Group | Topics | Which |
|---|---|---|
| Active | 63 | The ranked list, with the school calendar (one live matter at three committees, not routine business) |
| Asleep | 18 | 21 Highland, ADA transition plan, budget process policy, cable TV license, clean energy permitting, economic development, Northboro Road land, OPEB and pensions, police drone, police staffing, property assessing, school health services, school technology and AI, sidewalks and roads, substance misuse prevention, transfer station, trash contract, zoning enforcement policy |
| Routine business | 16 | Not topics any more: they live on their committee's page (below) |
| Close | 2 | Fay School addition (approved November 2; planting to finish in spring), teachers' contract (settled October 14) |
| Merge | 1 | Town dump project → Breakneck Hill Farm, where its restoration continues (contract awarded November 19) |
| Take off the list | 1 | 17 Whistler Lane: no meeting item, two passages from one report |

Sleep is the view `topic_rest` (migration 0069), read by `rank.py`, the rewrite steps and the site, so there is one definition. Featured and boosted topics
stay awake. Closing suggestions are rules in `filing.suggest_rest`; a page writer can no longer close a topic.

**Routine business is not a topic.** Licenses, minutes, appointments and donations are already on the meeting page and the committee's page. The 16
general ones (`topics.routine_board`) are off the site and `/topics/<id>` opens the committee's page. The AI can still file items there, so
routine items don't turn into made-up topics.

## How new content flows: daily and weekly

Boards post about ten meetings a week, some 40 items. So the daily run stays cheap and the careful matching is weekly.

| When | What | AI |
|---|---|---|
| Daily, after collection | Meeting summaries. The same call files each item under a topic, from the full list of topics, held matters and routine ids | the summary call only |
| Daily | **Possibly related** (`related.py`): each recent item's wording is scored against every topic. An item filed elsewhere that reads most like this topic shows on the topic page as unchecked | none |
| Weekly | **Filing check** (`filing.py`, enrich step `filing`): new items in routine and broad topics, and those the wording points elsewhere; then the repeated matters inside each broad topic; missing search terms; topics to close or reopen | lite model |
| Weekly | You decide in Admin → Review queue. Nothing moves, closes or becomes a topic by itself | none |
| Weekly at most | Topic pages are rewritten (cool-down 7 days for every topic, the Five too; a decision within 7 days goes first) | Sonnet, when you ask for a refresh |

### Why the word match doesn't file anything

Measured on the 846 items of the 120 days to 2026-12-24, each scored against earlier meetings only, compared with where the AI filed it:

| Items filed under | Same topic first | In the first three |
|---|---|---|
| a specific topic (527) | 75% | 90% |
| a broad topic (225) | 60% | 84% |
| routine business (94) | 36% | 65% |

Even its surest matches (score 0.2 and up, 10% of items) agree only 86% of the time. But the AI's filing isn't the truth either: many of the confident disagreements are
items the AI misfiled (0 Southville Road hearings under wetlands permitting, Fayville Park grants under community preservation). So the score points,
and the weekly check and an editor settle it. The site shows matches from 0.15.

### What the lite model can and can't do

- Asked item by item it is careful: few wrong moves, but it left eight items on the 55-plus housing bylaw as "affordable housing in general", whatever the wording.
- Shown one broad topic's titles as a list and asked what repeats, the same model found that bylaw, the Peninsula Trail footbridge, the two-family zoning
  change and the MassTrails grant. That is `find_matters`.
- The larger Gemini model refused every request while this was tested ("high demand"), so the schedule doesn't depend on it.
- A move from one place into another broad topic is never suggested: those were the weak ones.

Still to come: a deeper audit every month or quarter over all topics, not only new items.

## Build order

Step 1 is `topics.recommend` / `propose_unknown`. How it reads the rule: "decided" means the newest items are voted with no next step on record;
"continued without discussion" is read off the item's title; ids ending in `-general` are never recommended. An id that looks like an existing
topic is still suggested as a merge at first sight. Held ids are offered to the model beside the known topics, so later items reuse them.

1. **Stop the leak.** `sync_meeting` and the digest stop creating topics; `propose_unknown` also reads meeting items and applies the threshold. Links to
   `/topics/<id>` (such as `decision-row.tsx`) must fall back to the meeting when there is no topic. Update the existing tests.
2. **Clean up.** Apply the approved rows of the review, moving items before merging or removing anything.
3. **Offer the full list** of topics and watch-list matters to the AI.
4. **Catch-all kind**: a column on `topics`, left out of ranking and page writing (`rank.py` and `priority.ts` together); the sleep rule goes in at the same place.
5. **Regroup step** and the watch list in Admin.
6. **Closing recommendations.**

All six are built (2026-12-24). Step 5 became the weekly filing check above.
