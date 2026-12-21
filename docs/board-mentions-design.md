# Board mentions: when one board names another

Status: step 1 built (2026-12-21): rule-found mentions, "Mentioned elsewhere" on board pages, "My boards".
Steps 2-4 open.

## The problem

Meetings keep running into the same snags: a board isn't sure which other bodies need to weigh in, information a
board needs is sitting in another board's packet, a question is asked of another board and nobody follows it up, or
one board is waiting on another and the second board doesn't know. The governance study heard the same thing
("too many committees, unclear authority"). Nobody's job is to keep these threads connected.

The record already holds most of it. Summaries say "still waiting on the Select Board", "the Select Board needs a
clear proposal with costs and goals before it can decide", "Recreation meets the Select Board on December 2". What's
missing is the view from the board being named: **how does a member of board X know that X was named at another
meeting, what was said, and where to watch or read it?**

## What we show

### On each board page: "Mentioned elsewhere"

One row per mention, newest first, written from the named board's side:

> **Waiting on you** · CIPC · Nov 18, 2026
> Atwood water tower cleanup still waiting on the Select Board — "Removing lead-contaminated soil … The Select Board
> is reviewing options, with a presentation expected later in November."
> Read the item · ▶ Watch from 41:12 · Transcript · Taken up Dec 2 ✓

- **Kind** (icon + word, never icon alone):

  | kind      | word                     | icon          | wording that signals it (rules, step 1)                        |
  |-----------|--------------------------|---------------|----------------------------------------------------------------|
  | handed    | Sent to you              | ArrowRight    | `decided_by_body`, "refer / recommend / send … to the X"       |
  | waiting   | Waiting on you           | Hourglass     | "waiting on", "pending", "until the X", "depends on", "once"   |
  | review    | Needs your review        | Gavel         | "review", "approval", "sign off", "weigh in", "input", "vote"  |
  | question  | Question for you         | CircleHelp    | "asked", "question", "whether"                                 |
  | concern   | Concern raised           | CircleAlert   | "concern", "unclear", "not consulted / informed", "coordinate" |
  | info      | Shared information       | FileText      | "reported", "presented", "according to", "data", "plan"        |
  | member    | Your member spoke there  | Users         | "X member / chair / liaison / representative said …"           |
  | mention   | Named                    | MessagesSquare| anything else                                                  |

  Frustration is folded into **Concern raised**, worded neutrally. A public page labelling one board "frustrated with"
  another would make relations worse; the quote carries the tone.

- **Follow-through** (for handed, waiting, review, question, concern): *Taken up <date>* (done) when the named board
  later had the same topic in a summarized item or on a posted agenda; *No sign yet it reached you* (attention)
  otherwise. Worked out live at render time from `topic_mentions` and `agenda_links`, so it changes as soon as the
  named board takes it up. Only "taken up" within 180 days counts. A board gets 21 days (`GRACE_DAYS`) before the page
  says *No sign yet*; until then it shows *Not taken up yet* (quiet). A mention with no topic can't be followed
  through and shows no status, and neither can a Town Meeting vote (Town Meeting directs boards; it isn't asking).
  Caveat: a broad topic (the town budget) makes "taken up" easy to earn; Pass M can tie a mention to the item it
  asks about instead of the whole topic.

- **Coming up elsewhere**: lines of other boards' posted agendas (meetings in the next weeks, not yet summarized) that
  name this board. Lets a board see "the Planning Board has us on its Jan 5 agenda" ahead of time.

- Links: the item on the meeting page (`/meetings/<id>?item=N`), the video at the item's first transcript time, and
  the transcript. Speakers are never named here beyond what the summary sentence already says.

- Counts on top: mentions in the last 12 months, how many asked something of this board, how many were taken up.
  Simple view shows the last 8 that ask something; Research shows every mention with a kind filter.

### "My boards" (no account)

Like "My schools": a reader picks boards they serve on or follow, kept in a cookie (`myboards`, comma-separated board
file slugs; `getMyBoards` in `web/src/lib/view.ts`). A **Follow** toggle sits on every board page header, and the
picked boards show at the top of `/boards` as "My boards": for each, other boards' coming agendas that name it, asks
from the last 90 days with no sign they were taken up, the rest of the last 30 days, and the board's next meeting.

The site never sends messages to officials on its own (same rule as gaps). Later steps add ways to be told.

## Data

Table `board_mentions` (migration 0055), rebuilt each night by rules in the enrich step `links`
(`worker/towndigest/board_mentions.py`, called by `links.build`):

| column        | meaning                                                                        |
|---------------|--------------------------------------------------------------------------------|
| board_slug    | the body named (board file slug)                                               |
| from_board    | the board whose meeting named it (board file slug)                             |
| meeting_id, item_idx / line_no | the summary item, or the agenda line (upcoming agendas)       |
| source        | `summary` or `agenda`                                                          |
| kind          | as above                                                                       |
| sentence      | the sentences of the item (or the agenda line) that name the board, ≤ 2        |
| topic_id      | the item's topic, for follow-through                                           |
| start_s       | the item's first transcript time, seconds                                      |
| by            | `rule` (step 1), `agent` (step 2), `human`                                     |
| gist, quote, quote_s | step 2: one line about the named board, a verbatim quote and its time   |

Names are matched with `links.resolve_bodies` (board files' names, roster names, the boards table's names and
aliases; longest name wins). A board naming itself is not a mention; Town Meeting is left out (it has its own pages).
The rebuild deletes only `by = 'rule'` rows; agent and human rows stay.

## Steps

1. **Rules (built).** Mentions from summary items and upcoming agenda lines; board page section; My boards.
2. **Pass M (Haiku).** For each rule-found mention, read the item's transcript slice (Pass N's `item_segments`) and
   write `kind`, `gist` (one line about the named board), a verbatim `quote` and its time. Validator: quote in the
   slice, time inside it, the named board really is the subject, no masked names. Hand-off like Pass N
   (`towndigest mentions --export/--validate/--import`), then nightly via the API. Also catches mentions the summary
   left out (transcript passages that name a board, found by `resolve_bodies` on the slice).
3. **Follow-through to gaps.** A question or request with no sign of follow-through after 45 days becomes a gap
   (`gaps`, `who` = the named board) with a neutral ask, so it shows on topic pages and in Admin. Board page counts:
   "6 asks from other boards in the last year, 4 taken up".
4. **Being told.** An RSS feed per board (`/boards/feed/<slug>`, like the school Five feeds), "My boards" on Home,
   a "Mentioned elsewhere this week" section in the weekly digest, and a copy button that writes a short note to the
   chair. Emailing officials automatically is a separate decision for the town, not a default.

Later: a town-wide "Between boards" view (every open ask from one body to another, as a grid), which would show the
coordination problems the governance study described, using the record itself.
