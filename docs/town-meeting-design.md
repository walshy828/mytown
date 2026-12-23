# Town Meeting: article by article

_Design, 2026-12-19. Status: steps 1-3 built 2026-12-19 (tables, warrant and Advisory report readers, back-fill; the article view on
the meeting page; results from the Town Clerk's minutes); steps 4-5 open. Nothing here re-runs Town Meeting summaries yet: the AI step (Pass T) waits for the enhanced transcripts
(Whisper + speaker labels) of the Town Meetings._

## Why Town Meeting needs its own shape

Every other meeting is a board talking among itself; the summary's unit is the agenda item. Town Meeting is the town's
legislature, and its unit is the **warrant article**. Each article goes through the same steps, and most of them happen
before the meeting:

```
Warrant posted ─► Boards vote recommendations ─► Advisory report ─► Town Meeting                       ─► After
(article text,    (Select Board, Advisory,       (vote counts and   motion as moved (may differ)            clerk certifies,
 proposed by)      + Planning for zoning,         reasons)          presenter, board reports at the mic     ballot question,
                   CPC for CPA, CIPC for                            residents for / against                 AG approval of
                   capital, School Committee)                       amendments ─► vote (method, threshold)  bylaws, borrowing
```

What a resident wants to know per article: **what it does, what the boards recommend and by how much, what people said
for and against, and what the town decided (how, and by what margin)**. Across meetings: **does the town follow its
boards?** The current generic summary has pieces of this (meeting 636 has "Select Board 5-0 in favor (transcript reads
50-0)" buried in a vote string), but nothing you can line up or count.

## What we already have

| What | Where | State |
|---|---|---|
| 9 Town Meeting videos, 2023-03-25 → 2026-10-17 | meetings 636, 2292-2299 (board "Town Meeting") | YouTube transcripts, generic summaries (8 of 9) |
| Warrants | docs 178 (ATM 4/11/26), 186 (STM 3/2/26), 191 (STM 10/27/25), 204/215 (ATM 2024), 305 (STM 10/17/26), others | text layer good |
| Advisory reports | docs 214 (ATM 2024), 467 (STM 3/2/26), 361 (final Advisory budget) | text layer good |
| Clerk's certified results | STM 10/17/26 only (scanned, read by hand) | mostly missing |
| `warrant_articles` table | `goals.yaml` `town_meetings:` (migration 0007) | hand-kept, one meeting, 8 articles |
| Speaker roles | enhanced transcripts (`meta.speakers`, `speaker_roles.py`) | none for Town Meetings yet |

The warrants print each article's recommendations in a fixed format, so **rules read them, no AI**:

```
ARTICLE 1:  To see if the Town will vote to transfer from Free Cash a sum not to exceed $175,000 ...
Proposed by:   SELECT BOARD
Select Board Recommendation:   Support (5-0-0)
School Committee Recommendation:  Support (5-0-0)
Advisory Committee Recommendation:   Support (5-0-0)
Summary:    This article proposes to fund a feasibility study ...
```

Survey of four warrants: 2026 ATM prints Select Board + Advisory on all 33-34 articles and CIPC on 6; 13 say
"At Town Meeting" (the board reports from the floor, so the transcript fills it in). The 2024 ATM and Oct 2025 STM print
"Support" with no count. Older warrants say "Board of Selectmen" and "Advisory Board"; normalise both.

**Recommendations change.** The March 2026 warrant prints Advisory "Support (5-0-0)" on Article 1; the Advisory report
printed two weeks later says "Voted 7-0-0". Article 2's Advisory count is 6-1-0 in the warrant and 1-6-0 (yes-no) in the
report. So a recommendation is never one field: it is a list, each with its source, date and count, and the page shows
the latest before the meeting with the earlier ones as history.

## Data model (migration 0046)

Replaces `warrant_articles`; `goals.yaml town_meetings:` moves to `towns/<slug>/town_meetings.yaml` (hand-kept
corrections and goal ids only, the rest comes from documents).

**`town_meetings`** — one per Town Meeting (annual or special), which may span sessions.
`key` (`atm-2026-04-11`, `stm-2026-10-17`), `kind` (annual / special), `title`, `sessions` (meeting ids in order: the
Fall 2024 meeting is 2298 + 2297), `warrant_doc_id`, `advisory_report_doc_id`, `results_doc_id`, `moderator`,
`quorum` (100), `attendance` (checked-in voters or the clicker count, with source), `notes`.

**`tm_articles`** — one per article.
`tm_key, num, title` (short, plain), `warrant_text` + `{doc, page}`, `warrant_summary` (the printed "Summary:"),
`proposed_by` (body slug, or `petition` with the lead petitioner), `kind`
(`operating_budget · capital · cpa · borrowing · transfer · zoning_bylaw · general_bylaw · home_rule · acceptance · ballot_question · routine · citizen_petition`),
`amount_usd`, `funding` (`free_cash · tax_levy · borrowing · debt_exclusion · cpa · stabilization · enterprise · other`),
`vote_required` (`majority · two_thirds · four_fifths · nine_tenths`) with `vote_required_why` (rules: zoning bylaw,
borrowing, stabilization, land taking → two thirds; the moderator's own words when the transcript has them win),
`topic_id`, `goal_ids`, `consent` (on a consent calendar), `by` (rules / agent / human).

**`tm_recommendations`** — many per article.
`article, body` (slug: `select-board`, `advisory`, `planning-board`, `cpc`, `cipc`, `school-committee`, ...),
`position` (`support · not_support · no_position · at_town_meeting · deferred`), `yes, no, abstain` (null if not
printed), `as_of`, `source_kind` (`warrant · advisory_report · board_minutes · board_meeting · said_at_town_meeting`),
`doc_id + page` or `meeting_id + transcript_time`, `quote` (verbatim, checked), `reasons` (Advisory reports give bullet
reasons; keep up to 3, quoted), `by`. The "current" one per body = latest `as_of` up to the meeting; a later one that
contradicts an earlier one is shown as a change ("Advisory: 5-0 support in the warrant, 7-0 in its report").

**`tm_outcomes`** — one per article (per session, if it was taken up twice or reconsidered).
`motion` (what was actually moved and by whom; flag `motion_differs` when the amount or text changed from the warrant),
`amendments` [{what, moved_by, result, method, counts, time}], `action`
(`passed · passed_amended · failed · postponed_indefinitely · tabled · referred · passed_over · withdrawn_motion · consent`),
`method` (`voice · show_of_hands · standing_count · clicker · secret_ballot · unanimous`), `yes, no, abstain`,
`threshold` (as declared), `declared` (moderator's words, quoted), `certified` (from the clerk's results; when the
transcript and the clerk differ, the clerk wins and the page says so), `transcript_window` (start/end), `next_steps`
(ballot question date, Attorney General review of a bylaw, debt exclusion vote, home rule to the Legislature).

**`tm_debate`** — speakers per article (from the transcript; richer with enhanced transcripts).
`article, seq, time, speaker_ref` (`SPEAKER_07` on an enhanced transcript), `name` (as said at the mic),
`speaking_as` (`proponent` presenter / a board slug, reporting its recommendation / `board_minority` / `staff` /
`resident` / `moderator`), `role` (from `meta.speakers`, e.g. "Advisory Committee member"), `stance`
(`for · against · question · neutral · procedural`), `point` (one line, plain), `quote` (≤ 25 words, verbatim, checked).
Rolled up per article as the **pulse**: speakers for / against / questions, and the top 2-3 points each side.

Why separate tables, not more JSON in `meeting_summaries`: the cross-meeting views (alignment, a topic's article
history, an Advisory track record) need SQL over recommendations and outcomes, and the three sources (warrant, Advisory
report, transcript) arrive at different times and must not overwrite each other.

## Where each piece comes from

| Piece | Source | How | AI? |
|---|---|---|---|
| Articles, text, proposed by, printed recs | warrant | regex parse (`ARTICLE n:`, `X Recommendation: Position (y-n-a)`) | no |
| Advisory counts and reasons | Advisory report | regex (`Advisory Recommendation for Article n` / `Voted 7-0-0 ... to support`) + bullets | no |
| Kind, funding, amount, vote required | article text | rules (keywords: "borrow", "Free Cash", "Community Preservation", "Zoning Bylaw") | no; agent only fills gaps |
| Plain title, "what it does" | warrant summary | `town-reader` (Haiku), checked against the printed text | small |
| Certified results | clerk's results / minutes, annual report's Town Meeting section | OCR (`towndigest extract`) + rules; Haiku where layout breaks | some |
| Recs given "At Town Meeting", motion, amendments, debate, vote method and count | transcript | **Pass T** (below) | yes |
| Speaker names and roles | enhanced transcript `meta.speakers` + "Name, street" said at the mic | existing speaker pipeline | already built |
| Topic and goal links | article text | match to topics (same matcher as summary items) + `town_meetings.yaml` | no |

Steps 1-3 need no transcript and no re-processing, so they can run now.

## Pass T: reading the meeting (waits for enhanced transcripts)

A Town Meeting transcript is 75k-430k characters; one Haiku call can't hold it. So rules cut it first:

1. **Split by article (rules).** The moderator announces each article ("Article 3", "we're now on article three",
   "the motion under article 3"). Find those with the known article list; window = from the call to the next article's
   call. Consent calendars and taken-out-of-order articles come out naturally. A window with no vote phrase gets flagged.
2. **One `town-reader` (Haiku) agent per few articles.** Input per article: the article (text, kind, vote required),
   every recommendation so far, the SPEAKERS block with roles (`speaker_block`, as in summaries), and only that window
   of the transcript. Output: `tm-out-<key>-<num>.json` with outcome, amendments, debate rows and any recommendation
   said at the meeting.
3. **Validate (`towndigest town-meeting --validate`).** Every quote is in the window; every count is a count the
   transcript says; a `two_thirds` threshold matches the article kind or the moderator's words; a board's floor
   recommendation agrees with its printed one or is marked as a change; `for`/`against` rows have a quote; no
   house numbers in names (see Privacy).
4. **Check against the clerk.** Where certified results exist, they win; disagreements go to Admin → Overview
   (`needs_review`), as corrections do.
5. **Write the meeting's summary from the article records**, not from the transcript: headline, `news_headline` and
   the short summary are generated from the outcomes ("Town Meeting passes 7 of 8 articles; two-family zoning falls
   short of two thirds, 85-80"). This keeps the Headlines page and Home in step at no extra reading cost.

With enhanced transcripts, the speaker roles do most of the work: an Advisory member who reports the committee's
vote has `role_board = advisory`, so `speaking_as = advisory`; the same person later saying "I voted in favor" is
`board_minority` (the Oct 2026 STM transcript has exactly this at 1:11:21). Without enhanced transcripts Pass T still
runs, but speakers are named only where they say their name at the mic, and the page says "speakers not identified".

**Don't run Pass T yet.** First run: the Oct 17 2026 STM (8 articles), because `goals.yaml` already holds hand-checked
recommendations and results for it, a ready answer key. Then the rest as each enhanced transcript lands.

Cost: about 200 articles across the 9 meetings (annual meetings ~35, specials 4-9); per article ~6-15k input tokens
on Haiku. The budget pass
(`ai/budget.py`) gets a `town_meeting` item kind, high tier; quote the estimate before running.

## Pass T, as built (2026-12-23)

`worker/towndigest/tm_debate.py`. Differs from the plan above: sessions are not split by article with rules (consent
holds and articles taken out of order make that fragile). Each agent reads a ~45k-character stretch with the whole article
list and returns quotes; rules find the quote in the transcript and take the time and speaker from that line. It reads debate
only: results still come from the clerk's minutes, or by hand in `town_meetings.yaml` until they are out. No Admin review
queue, and the meeting summary is not rewritten from the articles.

## The page

### `/meetings/<id>` for a Town Meeting session

Stage logic stays (`meetingStage`); Town Meeting swaps the body for an article view in every stage.

**Header band.** Kind and date(s) with sessions, attendance vs quorum, a one-line tally ("8 articles: 6 passed, 1
failed, 1 result not recorded"), and the **article strip**: one small tile per article (number, `StatusPill` for the
result, a dot per board recommendation). Clicking a tile jumps to its card. Before the meeting the tiles show
recommendations only.

**Article card** (one per article, in warrant order):

1. **Title line:** `Art. 2` · plain title · kind (`docTypeIcon`-style identity chip) · amount with funding ("$433,546
   from CPA") · "Needs two thirds" tag when it does.
2. **What it does:** 1-2 sentences from the warrant summary; "Read the article" → warrant page;
   "Motion changed" note when the motion differs from the warrant.
3. **Recommendations:** one row per board: `BodyIcon` + name, ✓ Support / ✗ Not support / ? At Town Meeting
   (glyph + word, not red/green), `VoteDots` for the count, source link. A change history line under a row when its
   position or count moved. The Advisory row opens its quoted reasons.
4. **On the floor** (after the meeting): presenter, then the **pulse**: a split bar of speakers for vs against
   (counts of speakers, labelled as such so nobody reads it as the vote), questions beside it, then 2-3 points per side,
   each with the speaker's name and role ("Advisory member, minority view", "resident") and a ▶ timestamp into the
   video. Research mode lists every speaker row.
5. **Amendments:** one line each with the result.
6. **Outcome:** `StatusPill` (Passed = done, Failed = urgent tone with ✗ word, Postponed = quiet), the method
   ("clicker"), the count as a bar with the threshold marked (85 yes / 80 no, needed 2/3 → 110), the moderator's
   declaration quoted, "Certified by the Town Clerk" or "From the recording".
7. **Lined up with:** "Town followed Select Board ✓ · went against Advisory ✗". Then what's next (ballot question
   May 11, 2027; AG review) and the topic chip linking to the topic page.

A mockup of the card is in the conversation of 2026-12-19; the visual-language rules apply as written.

### `/town-meeting` (Reference menu, also linked from Calendar)

- **Next Town Meeting:** date, warrant status, the article strip with recommendations so far, "Before you go" (rules of
  the meeting, how votes work, two-thirds articles, what's contested: boards split or a board against).
- **Past meetings:** one row each with the tally strip.
- **Does the town follow its boards?** For each board: articles it recommended on, how often the vote matched, and
  the list of exceptions (Oct 2026 Art. 4: footbridge passed against both boards; Art. 3: golf irrigation passed against
  Advisory 0-7). Also: articles where the boards split, two-thirds articles that had a majority but failed, closest
  votes. Filter by kind (zoning, CPA, borrowing) to see trends: e.g. zoning articles' pass rate over the years.

### Elsewhere

- **Topic page:** "At Town Meeting" history (Neary: three study articles in March 2026, roof borrowing, ...), each with
  recommendations and outcome; it also feeds the topic roadmap's Town Meeting stage.
- **Board pages** (`/government/advisory`, `/government/select-board`): the board's recommendation record and how the
  town voted.
- **Capital ledger:** `tm_outcomes` with `kind = capital` fill the `warrant` / `voted` stages with a cite.
- **Headlines / Home:** the Town Meeting story uses the generated headline and the tally strip.
- **MCP:** `get_town_meeting(key)`, `town_meeting_alignment(body?)`.

## Privacy

Decided 2026-12-19: **Simple mode shows the speaker's role only** ("resident", "Advisory member, minority view");
**Research mode adds the name**. Speakers state their name and street on a public broadcast, but we never store or show
a house number ("Al Hamilton, Pine Hill Road" at most). Editors can hide a speaker's name with the existing speaker
editor. Students who speak (it happens at ATM) are never named.

## Steps

1. **Built 2026-12-19: tables + warrant and Advisory parsers (no AI).** Migration 0046, `worker/towndigest/town_meeting.py`,
   `towns/southborough-ma/town_meetings.yaml` (which documents belong to which meeting, plus hand-kept results; the old
   `goals.yaml town_meetings:` block moved here), `towndigest town-meeting --town X --load | --check | --discover |
   [--meeting KEY]`, also loaded on worker start. `warrant_articles` is now a view (latest source per board, best
   outcome), so `/goals` reads every meeting; its Town Meeting table shows the latest one.
   Back-fill: 141 articles across 7 meetings, 307 recommendations (104 with counts), 0 mismatches against the 32
   hand-checked values of the Oct 2026 STM. Not covered: the Fall 2024 STM (warrant doc 312 has a broken text layer),
   the 2023 ATM (no warrant collected), the May 2025 STM (no warrant; Advisory report gives Article 1 only).
   What the rules learned:
   - Counts are stored as members **for the article – against – abstaining**. Warrants differ: Oct 2026 prints
     "Not Support (1-4-0)", March 2026 "Not Support (4-1-0)" for the same kind of vote; a "Not Support" with a larger
     first number is flipped (`parse_position`).
   - A count-less Advisory table line ("Approve") that agrees with the warrant's counted line is not stored.
   - Kind, funding and the two-thirds rule are rules over the article text; 26 of 141 articles stay `other`. Housing
     zoning (ADUs, MBTA Communities) is marked majority only when the article's opening clause names it.
   - Titles: the Advisory report's subject when there is one, else a cut of the warrant text ("Transfer from Free Cash a
     sum not to exceed $175…"); plain titles come later (hand, or a Haiku pass).
2. **Built 2026-12-19: the article view on `/meetings/<id>`** for Town Meeting sessions (`getTownMeetingOn` in
   `web/src/lib/town-meeting.ts`, `components/town-meeting.tsx`), as a section "Article by article" ("On the warrant"
   before the meeting) above the AI summary. Header: tally, the warrant / Advisory report / clerk's minutes, and the
   article strip (result glyph per tile, a ✓ / ✗ / ? per Select Board and Advisory). "Worth a look": articles where the
   town voted against a board, boards that split, close votes. Cards: title, kind, amount and source of money, "Needs
   two thirds" (glossary term), the warrant summary, each board's latest recommendation with vote dots (counts for –
   against – abstaining), a "Changed:" line when sources disagree, the Advisory's quoted reasons, then the result,
   method, count bar against the votes needed, next steps and "the town's vote matched / went against" each board.
   Simple folds articles that don't stand out (every board supports, majority, under $1M, not zoning / borrowing /
   home rule / petition) into "N more articles every board supported"; Research shows every card, the printed article
   text and each recommendation's source page. Plain titles and topic links for the March 2026 and Oct 2025 specials
   are hand-kept in `town_meetings.yaml`; the 2024 and 2025 annual meetings still show titles cut from the warrant.
3. **Built 2026-12-19: results from the Town Clerk's minutes** (`parse_minutes` / `_load_minutes` in
   `town_meeting.py`, rules, no AI), run by `--load` for every meeting with a `minutes_doc`. Per article: consent list,
   passed over, "passed by Moderator declared 2/3 majority" (threshold + the clerk's words in `declared`), clicker
   counts ("Yes 90, No 32", "Favor 85 / Opposed 80"), each amendment with its result and count, the motion when it
   differs from the warrant, budgets held for a separate vote, and "Approved by the Attorney General on …" (note).
   Also the attendance and the moderator. Rows are `source_kind = 'minutes'`, `certified`, page cited. A block whose
   heading was lost (a page with no text layer) is matched to its article by its printed Summary against the warrant's.
   The yaml now only adds `result_note` / `next_steps` on top of a minutes result; a hand `result` is for meetings or
   articles the minutes miss, and the loader warns when one disagrees with the minutes. The page shows how the vote was
   taken, and the Moderator's ruling sets "Needs two thirds" when it differs from the rules (Research: the motion as
   made and each amendment). Result: Oct 2026 8 of 8 (Article 8 passed; the hand file had it unknown), April 2026 33
   of 34. **Article 30 (April 2026)** has no result: page 46 of the minutes (doc 158) has no text layer, and it held
   Article 30's vote and Article 31's heading. Older meetings: the annual reports' Town Meeting sections (not yet).
4. **Pass T** (after enhanced transcripts): split, `town-reader` per few articles, validate, clerk check, summary from
   articles. Start with the Oct 2026 STM.
5. **`/town-meeting` and alignment**, topic and board page sections, capital ledger feed, MCP tools.
   The list and CSV are built (2026-12-23, with 2013-2025 from the annual reports: docs/town-record-design.md); alignment
   views, topic and board sections, the ledger feed and MCP tools are not.

## Open questions

- Is there a clerk's results document per meeting (beyond the scanned Oct 2026 minutes), or is the annual report the
  only certified record for older meetings?
- Which boards to track beyond Select Board and Advisory: Planning Board (zoning articles, required report), CPC (CPA
  articles), CIPC (capital), School Committee (school articles). Proposed: all five, shown only where they printed or
  said a recommendation.
- Clicker counts: are they on screen in the video (and so only in Whisper output if spoken)? If not, counts come
  from the clerk only.
