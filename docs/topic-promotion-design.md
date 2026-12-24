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
| Closed | Decided with nothing pending, or no meeting for 12 months (recommended, an editor confirms) | Page stays, leaves the ranking |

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

## How new content would flow

1. **Summarize.** The AI gets every open topic and watch-list matter as id and title (briefs only when the text names them, as now). Routine business uses the
   board's catch-all; anything specific gets its own id, even at first mention.
2. **Hold.** An unknown id is stored on the item but creates no topic.
3. **Regroup (nightly).** For each new id, find likely matches by name, address and search terms among topics, the watch list and catch-all items.
   Haiku answers only "same matter or not", with a reason. Because it looks back, the order meetings are summarized in stops mattering.
4. **Count.** Apply the threshold by rule, no AI.
5. **Recommend.** One card in the review queue: "Subdivision rules: 6 meetings, 1 board, February to September, next step spring Town Meeting", with
   its items and Create / Merge / Keep watching. "Keep watching" asks again only after two more meetings.
6. **Retire.** Monthly, recommend closing what is decided or quiet.

AI pages are written only after approval, so one-off items stop using writing tokens.

## Build order

Step 1 is `topics.recommend` / `propose_unknown`. How it reads the rule: "decided" means the newest items are voted with no next step on record;
"continued without discussion" is read off the item's title; ids ending in `-general` are never recommended. An id that looks like an existing
topic is still suggested as a merge at first sight. Held ids are offered to the model beside the known topics, so later items reuse them.

1. **Stop the leak.** `sync_meeting` and the digest stop creating topics; `propose_unknown` also reads meeting items and applies the threshold. Links to
   `/topics/<id>` (such as `decision-row.tsx`) must fall back to the meeting when there is no topic. Update the existing tests.
2. **Clean up.** Apply the approved rows of the review, moving items before merging or removing anything.
3. **Offer the full list** of topics and watch-list matters to the AI.
4. **Catch-all kind**: a column on `topics`, left out of ranking and page writing (`rank.py` and `priority.ts` together).
5. **Regroup step** and the watch list in Admin.
6. **Closing recommendations.**

Steps 1 and 2 fix what you see now. Step 5 keeps it fixed.
