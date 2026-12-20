# Meeting page by stage

A meeting page answers a different question depending on when you open it: before the meeting, "what do I need to know
to follow it or take part?"; after it, "what happened?". The page works out its stage at render time and shows the matching
sections, with a sticky section nav (`SectionNav`) like the Money and topic pages.

## Stages (`meetingStage`, `web/src/lib/meeting-page.ts`)

| Stage | When | What the page leads with |
|---|---|---|
| Scheduled | on the calendar, no agenda yet | when and how to join, the last meeting, what the board left open at recent meetings ("Still open") |
| Agenda posted / Packet posted | agenda (and packet) posted, before the day | Before you go, the agenda item by item, Background topics |
| Today | the meeting day | the same, marked Today |
| Summary coming | date passed, no summary yet | why (captions take days), the agenda as it was |
| Summarized | a summary exists | the summary, then the agenda (folded) with "What happened" links per item |
| Canceled | status canceled | just that |

The rail shows Scheduled · Agenda · Packet · Meeting · Summary · Minutes, done / next / not yet, and "none posted" for a
packet or agenda that never came. Every state has a glyph and a word, not only a color (docs/visual-language.md).

## Prep: meeting previews (Pass P)

`worker/towndigest/ai/preview.py`, table `meeting_previews` (migration 0035). For each upcoming meeting with an agenda, a
model reads the agenda and packet and writes, per agenda item: time, short title, the agenda's own words (checked), kind
(hearing, vote, discussion, …), what it is in plain words, what the board is asked to do, what the agenda says about earlier
sessions, whether the public can speak, the decision due date (only when printed, checked), the topic (known ids only) and
up to four packet pages, each with a verbatim quote (checked on the page). Figures in the text must be printed in the agenda
or the item's quotes.

- Nightly: enrichment step `previews` (API provider), meetings in the next 14 days whose agenda or packet changed
  (input_hash). One retry with the checker's problems.
- By hand: `towndigest previews --export DIR` → `town-reader` (Haiku) agents → `--validate` → `--import`.

The page joins live data the preview doesn't hold: each topic's next deadline and "last time" (the latest meeting-summary
item on the topic, this board's own session within six months first), the board's previous and next meeting, and open items.
Packet links go to `/documents/<packet>?page=P&q=<quote>`, which marks the quote.

## Connections: where else a topic is moving

`web/src/lib/activity.ts` (`getTopicActivity`) lists every board's activity on a set of topics in a date window, in three
kinds, each shown by glyph and word: **discussed** (a meeting-summary item), **on the agenda** (an item in a meeting preview,
for a meeting not yet summarized) and **mentioned** (a sweep or card passage in a document or packet; skipped where that
meeting's summary or preview already lists the topic). `byBoard` groups it per board, leading with the next agenda, else
the latest discussion.

- Meeting page: an **Elsewhere** line under each agenda and summary item (other boards only, 90 days back and 3 weeks ahead),
  and a **Connections** grid: this meeting's topics down the side, boards across (this board's other sessions first),
  one mark per cell linking to that meeting item or document page.
- Topic page: **Coming up on agendas** (previews in the next 3 weeks) and a **Lately** line of boards from the last 90 days.

Board names: sweep mentions used to store the document catalog's department slug ('planning-board'); they now store the
board's name (`boards.board_name`, migration 0036 backfilled; the web resolves any left with `boardLabelSql`).

## Video in the page

`components/meeting-video.tsx` (client), shown after the meeting as "Watch the meeting" between the summary and the outcomes
(`SummaryView`'s `afterSummary`; under the "being written" note when there is no summary yet), whenever the meeting has a YouTube video (`video_urls`; a meeting uploaded twice gets Part 1 / Part 2 buttons). The
header's Video buttons jump to it; other video links stay plain links.

- Thumbnail first: nothing loads from YouTube until someone presses play (then the IFrame API, `youtube-nocookie.com`).
- Chapters beside it (under it on phones): the summary's items in the order they come up in the video, each one's
  first `transcript_times`; the item playing is marked.
- Time links play in the page: any `<a>` built with `seekLink(videoId, secs)` (`web/src/lib/video.ts`) carries
  `data-seek` / `data-video`, and the player catches the click (capture phase) and seeks. Used by the summary items'
  time chips (Simple: one "Watch this part"; Research: up to five), the transcript timestamps and the speaker editor.
  Cmd/Ctrl-click, a video the player doesn't have, or no JavaScript yet: the href opens YouTube at that time.
- Desktop (768px and up): once played, scrolling the player out of view floats it bottom-right (Back, Bigger, Close);
  Bigger is a large overlay (Esc or the backdrop shrinks it). The iframe is never moved in the DOM, only restyled, so
  it never reloads. Phones: no mini player; a time link scrolls up to the player and plays.

## Later

- After the meeting, match agenda items to summary items one to one (today by topic only), so "What happened" shows on every
  item and agenda items that never came up are marked.
- Add to calendar (.ics) and a "remind me" for public hearings.
- Minutes as a stage of their own once minutes are summarized and compared with the AI summary.
