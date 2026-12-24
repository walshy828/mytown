# Headlines, Calendar and the main menu (design, 2026-12-17)

Status: built 2026-12-17. Step 1: menu, `/calendar`, `/decisions` redirect. Step 2: `news_headline` on every summary
(`ai/headlines.py`, `towndigest headlines`, nightly step `headlines`; 178 back-filled with Haiku). Step 3: `/headlines`
(`web/src/lib/headlines.ts`), Today card, the meeting page opens with the news headline, Headlines in the top bar and
the meeting archive (`/meetings`) under Reference → Records. Recent votes: Headlines → Votes only; `/decisions?q=` →
`/headlines?q=`. Differences from the plan below: each day's meetings still waiting for a summary share one line
(today's are in the Today card instead); the Today card shows three meetings in full and the rest as "Also meeting".

Condensed 2026-12-23: title, filters and search share one row (two on a phone, title and search first). Boards are one
`FilterMenu`, time is a segmented toggle (a menu on a phone), "Votes only" stays a button, and a search keeps the filters that
are on. The Today card is a line or two per meeting; its votes and hearings fold in Simple (open in Research), and on phones
the previews are cut to two lines. The first story starts about 250 px down at 1440x900 (was 534) and 375 px on a phone (was
909). This replaces the board and time chips in §3.

The menu in §1 is under review: [menus-and-boards-design.md](menus-and-boards-design.md) (2026-12-24).

## Why

The Decisions page mixes three jobs: decisions ahead (ranked by topic), a calendar, and recent votes. The calendar is
buried there, and the meetings themselves (the thing people actually follow) sit in Reference as a table. This design
replaces Decisions with two plain pages, **Headlines** (what happened) and **Calendar** (what's coming), and moves the
research pages into one menu.

## 1. The main menu

Today: `Topics · Decisions · Money · Schools · Government · Reference ▾`

Proposed: `[logo → Home] · Topics · Headlines · Calendar · Schools · Reference ▾`

| Question a resident brings | Where |
|---|---|
| What are the big issues right now? | Home (the Southborough Five), Topics |
| What happened at recent meetings? | **Headlines** (new) |
| What's coming up, and when? | **Calendar** (new, takes over the Decisions calendar) |
| Schools (the main budget driver) | Schools |
| Everything else (money, government, records) | Reference ▾ |

Reference, regrouped (desktop dropdown and phone menu):

- **Money and plans**: Money (`/budget`), Capital plan, Town by the numbers, Town assets
- **Government**: Boards and who's who (`/government`), Who serves, Get involved, Learn the terms
- **Records**: Meeting archive (`/meetings`, the current table), Documents, Development projects

Money and Government leave the top bar. Both are still one click from Reference, and Home and topic pages link into
Money where it matters. (If Government gets real traffic, it can stay as a sixth item; I'd start without it.)

## 2. Retiring Decisions

| Today on /decisions | Goes to |
|---|---|
| Calendar (list + "By board" grid) | `/calendar`, unchanged code moved over (redrawn 2026-12-23: month grid, days under date leaves; visual-language.md §14) |
| Decisions ahead, most important first | `/calendar`: dated ones show on their day with a "Decision" tag; undated ones in a short "Decisions without a date yet" side list. Topic pages keep their decision path |
| Recent votes | Headlines: each story shows its votes; a "Votes" filter chip lists only meetings with votes |
| Search decisions and votes | Headlines search |

`/decisions` redirects permanently: `/decisions?q=X` → `/headlines?q=X`, anything else → `/calendar`. Home's
"Decisions coming up" becomes "Coming up" and links to `/calendar`; "Meetings this week → Calendar" already points
the right way once the link changes. MCP `get_decisions` is untouched (data, not a page).

## 3. Headlines page (`/headlines`)

A storyboard of meetings, newest first. Simple by default.

**Top of the page**
- Search box (headline, summary and item text of summarized meetings, plus the board name).
- Board chips: Select Board, School Committee, Planning, Finance, ZBA, Conservation, then `All boards ▾`
  (reuse `BoardPicker`). One choice at a time, kept in the URL (`?board=`).
- Time chips: This week · This month · All. Filter chip: Votes.

**Today** (only on days with meetings, built from data we already have, no new AI): one lead card,
"Today in Southborough: Select Board and Planning Board meet". For each meeting: time, place / Zoom, the preview's
one-line "what this meeting is about" (`meeting_previews.headline`), and 2-3 agenda items marked as decisions or
public hearings. Links to each meeting page (Before you go). On days without meetings, a one-line "Next meetings:
Mon Jan 5, Select Board, Board of Health → Calendar".

**Stories**, grouped under day headings ("Monday, December 15"):

```
[BodyIcon] Select Board · Dec 15                                   [AreaChip FY28 budget]
Shade tree policy rescinded 4-1; FY28 budget heads to January vote
The board dropped the town's public shade tree policy and got a first look at a
governance study and the draft FY28 budget…                          Read the summary →
 ● Voted 4-1 rescind shade tree policy   $ FY28 draft budget   ⏱ Next: Jan 5 vote   💬 6 spoke
```

- Headline (the new news-style headline, below), linked to the meeting page.
- The start of the summary (the stored `summary`, cut to ~2 lines).
- A fact strip, at most four, in this order: votes (`VoteDots` + what), the biggest dollar figure from the items,
  the next date (`deadlines` / `decision.decide_by`), public comment count. Topic chips for the items' topics.
- Size follows `importance`: high gets the full card, medium the card without the fact strip, low a one-line row
  (board · headline). In Simple, each day's low rows fold into "N smaller meetings".
- Meetings held but not yet summarized: a one-line row "Summary coming" with agenda / video icons.

**Meeting page lead.** When a meeting is Summarized, the page opens like an article: board and date as a kicker,
the news headline as the title, the summary, then an "At a glance" strip (outcomes and votes, key numbers, next
dates, who spoke) above the existing What happened / Dates and people sections. No other layout change.

## 4. Writing the headlines

Existing `summary.headline` is a full sentence ("The Select Board voted 4-1 to rescind…"). It stays as the
fallback. We add a short newspaper headline.

**Style** (added to `docs/ai-writing-guide.md`): 6-14 words, at most ~90 characters; present tense, active; lead with
what changed or what's at stake, not the board name (the kicker carries it); up to two stories joined by `;` or
"as"; numbers only if printed in the summary; no questions, hype or invented conflict ("slams", "blasts", "chaos");
plain words. Examples:
- Fire station completion slips to April as resident questions architect fee
- Auto shop's overdue permit held until January; chair raises wider site plan problems
- School Committee backs $26.9M budget, 2.98% up, a month early for override talks

**Going forward (new meetings).** Add `news_headline` to `MeetingSummary` and the summarize prompt, so each new
summary writes it in the same call (no extra cost). Editors can correct it like any summary field
(`correct_source`).

**Back-fill (178 summarized meetings, no reprocessing).** A small pass that reads only the stored summary JSON
(headline, summary, item titles/summaries/amounts/votes, public comment), never the transcript:
`towndigest headlines --town X --export DIR` → `town-reader` (Haiku) agents, ~25 meetings each →
`headlines --validate` → spot-check → `headlines --import`. Roughly 1,200 tokens in per meeting, ~215k tokens in
total on Haiku. Stored in `meeting_summaries.summary->'news_headline'` (written through `store_summary`, so editor
corrections keep applying); an import never overwrites a human-edited one. The nightly enrich step fills any meeting
still missing one via the API.

**Validator**: length limits, every number in the headline appears in the summary JSON, banned-word list, no `?`,
not identical to the old sentence headline.

## 5. Build order

1. **Menu + Calendar + retire Decisions** (web only, no AI): `nav.tsx` regroup, `/calendar` from the Decisions
   calendar plus dated and undated decisions, `/decisions` redirect, Home links.
2. **Headline field + back-fill** (worker): schema + prompt, `headlines` CLI and validator, Haiku back-fill.
3. **`/headlines` page**, Today card, meeting-page lead. Works before step 2 finishes by falling back to the
   sentence headline.

Steps 1 and 2 don't touch the same files and can be built in either order.

## Open questions

- Nav label: "Headlines" (as proposed) or "News" / "Latest".
- Government in the top bar or in Reference (proposed: Reference).
- Should Today ever get an AI-written lead paragraph? Proposed: no; previews already give one line per meeting.
