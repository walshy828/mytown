# Keeping the site connected and fresh: links by rule, writing on a schedule

Review of 2026-12-21. Question: as meetings, topics, boards and the government pages feed each other, how do we
(1) keep every page connected to what's new, (2) know where AI-written text has fallen behind, and (3) spend tokens
on updates steadily, without rewriting a topic every weekday or piling everything onto one weekly run?

## 1. The idea in one line

**Links are live and free; writing is scheduled and paid for.** Every page has two layers:

| Layer | What | How it stays current |
|---|---|---|
| **Live** (rules, SQL, no AI) | lists of meetings, agenda items, documents, votes, seats, "where else this is moving" | read at render time from the link tables; new the moment the data lands |
| **Written** (AI) | meeting summary, preview, discussion notes, topic page, story, roadmap, board profile | rewritten when its inputs changed *materially*, on a cadence per layer, inside a daily token allowance |

A page never waits for AI to show that something happened. It shows the written layer with its date and, right under
it, the live items that are newer than that date ("3 meetings since this was written", marked New). The story section
already does this for The latest; the rule here is to do it everywhere.

## 2. What's there today (the link graph)

The hub is `topic_mentions`: one row per piece of evidence, keyed `mi:<meeting>:<n>` (meeting-summary item),
card initiatives and sweep passages. Around it:

- meeting → board: `meetings.board_id`; board names in text → board via `boards.board_name` / `boardLabelSql`.
- topic ↔ meetings across boards: `getTopicActivity` (`web/src/lib/activity.ts`): *discussed* (summary items),
  *agenda* (preview items), *mentioned* (accepted sweep/card passages).
- board → topics: `getBoardActivity` (the board page's topic list), live.
- board → seats/people: roster tables, live. Speaker roles from rosters + minutes (rules).
- address → development topic (`projects.py`), warrant article → `tm_articles`, capital `item_key`, gaps → `who`.

So the connective tissue mostly exists and is live. The weak spots are below.

## 3. Where it goes stale or breaks (findings)

1. **Topic pages are only rewritten by hand.** Dossier, roadmap and story run through the agent hand-off
   (`topics export --dossier/--roadmap/--story`); none is in `NIGHTLY` (`worker/towndigest/enrich.py:35`). If nobody
   runs the refresh, the written layer of a Five topic can be weeks behind with nothing on the page saying so.
2. **Board profiles have no staleness check and live in the image.** `profile:` / `charter:` are written into
   `towns/<slug>/boards/*.yaml` and built to `web/content/government/boards.json`; updating one means editing the repo
   and rebuilding the web image. `boards-design.md` already says "later: a nightly gate".
3. **Re-summarizing a meeting looks like new evidence everywhere.** `topics.sync_meeting`
   (`worker/towndigest/topics.py:83`) deletes and re-inserts the meeting's mentions, so `created_at` is reset.
   `dossier_gate` and the story pick (`ai/story.py:210`) both compare `created_at` to when the page was written, so an
   enhanced transcript or a prompt bump makes every topic that meeting touched "due", even if nothing about the topic
   changed. That is wasted tokens and noise in the due list.
4. **`mi:<meeting>:<n>` is a position, not an identity.** A re-summary can renumber items; roadmap stages, story refs,
   board-profile outcomes and key-number sources cite `mi:` refs and can then point at the wrong item.
   (`topic-story-design.md` §3.4 notes this for roadmaps; it applies to every layer that cites items.)
5. **Freshness is checked five different ways.** Summaries, cards, previews, discussion notes and school posts use an
   `input_hash` (good: exact). Dossier, story and roadmap use timestamps (rough, see 3). Board profiles, `schools.yaml`,
   `money_plan.yaml` use nothing or a manual `--pending`. The budget snapshot (Admin → Pipeline) covers cards,
   summaries, previews, judge and dossiers, but not story, roadmap, discussion notes, headlines or board profiles. There
   is no single "what's behind" list.
6. **"On the agenda" links need AI.** The *agenda* kind in `getTopicActivity` comes from meeting previews. Between an
   agenda being posted and its preview being written, a topic page doesn't show "coming up", and sweep matches stay
   `pending` (judge is off nightly), so the *mentioned* kind doesn't show them either.

## 4. Cadence: what runs when

Group the work by what it feeds, not by when the data arrives.

| When | Work | Why then |
|---|---|---|
| **On arrival (nightly, already)** | collection, OCR, `match`, `roles`, `rank`, `radar`, activity: all rules | free; keeps every live list current |
| **Per meeting, the night after** | summary + headline (after), preview (before), discussion notes once a transcript is final | small, one meeting each; topics, boards and Headlines all read them |
| **Per topic, at most weekly** | dossier, roadmap, story | big inputs; only when evidence changed materially (§5) |
| **Per board, monthly or on 3+ new summarized meetings** | board profile; charter only when its cites change | boards change slowly |
| **Per plan file, on new source** | `schools.yaml`, `money_plan.yaml` drafts | already "pending packet" driven; just surface it (§6) |

Exceptions that jump the queue: a topic with a decision date in the next 7 days, a vote just taken on it, or an
editor addition. These are the moments a stale page does real harm.

## 5. Decide "due" from what changed, not from when

Replace the timestamp checks with an **evidence fingerprint** per written layer, like the `input_hash` the meeting
passes already have:

- When a dossier / story / roadmap / board profile is written, store `inputs`: the refs it was given and a short hash
  of each one's content (item title + summary text + decision + amounts; document page text hash).
- "Due" = the current fingerprint differs from the stored one **in a material way**:
  - a new or changed item that carries a decision, a vote, a dollar figure, a date, or comes from the body that decides;
  - a stage change (agenda → discussed → voted);
  - 3+ new *about* passages; any editor addition.
  - Not material: a passing mention, a re-summary that left the item's text the same, a re-numbered item.
- Store the fingerprint diff as the `why` ("2 new votes, 1 new figure"), so the admin list says why something is due.

Two small fixes make this reliable:

1. **Keep `created_at` on re-sync.** `sync_meeting` / `sync_document` upsert instead of delete + insert, keeping the
   row (and its date) when ref, topic and content are unchanged. Fixes finding 3 on its own, even before fingerprints.
2. **Stable item keys.** Give each summary item a `key` (hash of board + date + normalized title) and remap old `mi:`
   refs to it after a re-summary (match by title, as §3.4 proposes). Refs that can't be remapped go to `needs_review`
   instead of silently pointing elsewhere.

## 6. One freshness ledger

A view (or small table, `ai_freshness`) with one row per written thing: `kind` (summary, preview, notes, dossier,
story, roadmap, board_profile, schools_plan, money_plan), `key`, `written_at`, `behind_by` (count of material changes
and the age of the oldest), `tier` (from `budget.py`), `due`, `why`, `est_tokens`. Fed by the existing
`budget.snapshot`, extended to the passes it skips today.

Use it in three places:

- **Admin → Pipeline**: "What's behind": the Five first, then by tier; oldest material change; one button per row to
  queue it.
- **Alerts** (ntfy, already wired in `enrich.py`): a Five topic or a board with a vote in 7 days whose written layer
  is more than 7 days behind material evidence.
- **Readers**: every written block shows "Written Dec 3 · from 14 meetings" and the live items newer than that,
  marked New. Board pages get the same line under "What it does in practice". No hidden staleness.

## 7. Spreading tokens: a daily allowance, not a weekly spike

Instead of "run every topic on Sunday":

1. The ledger gives a **queue** of due items, ordered: jump-the-queue exceptions (§4), then tier (high → low), then
   how long it has been behind.
2. Each night the enrichment run spends up to a **daily allowance** (say a seventh of the weekly budget, set on
   Admin → Schedule) from the top of the queue, using `budget.py`'s token estimates; what doesn't fit waits for the
   next night. A busy week spreads over several nights by itself.
3. **Floors and ceilings per item**: no topic rewritten more than once in 7 days (Five: 3-4 days) unless it jumps the
   queue; anything behind more than 21 days gets bumped up a tier so low-ranked topics don't starve.
4. **Cheaper partial updates** between full rewrites: refresh only story `latest` + "what happens next" + key numbers
   when the only change is new meeting items (noted as "not yet" in CLAUDE.md); full dossier/story rewrite at most
   monthly or on a stage change.
5. Medium/low catch-up still asks first (current rule in CLAUDE.md); the allowance only spends on high tier
   automatically unless you raise it.

This works the same for the API path and the agent hand-off: the hand-off simply exports tonight's slice of the queue
instead of everything that's due.

## 8. Linking more by rule (less AI needed to stay connected)

Tactics that give live links before, or without, any AI:

1. **Agenda titles × topic terms at posting time.** When an agenda is collected, match each agenda line against
   topics' `search_terms` / exclude terms (title-only, high precision) and show it as a provisional *agenda* link
   ("on the agenda, matched by name"). The preview later confirms or replaces it. Fixes finding 6.
2. **Learned title → topic memory.** Recurring agenda lines ("Neary School Building Committee update",
   "FY28 budget review") were already mapped to a topic by a summary or preview. Store normalized title → topic
   (with board) and apply it to the next agenda with the same line, no AI. Editors can correct a mapping once.
3. **Board names in text → board-to-board edges.** The alias list behind `boards.board_name` already resolves names;
   apply it to summary items and decisions ("refer to the Planning Board", "joint meeting with", "recommendation to
   Town Meeting") to draw referral edges. Board pages then show "sent here by" / "sent on to", and topic pages the
   chain of bodies (`BodyChain`) from the record, not from a model.
4. **Identifiers as joins.** Addresses (projects.py's normalizer), warrant article numbers + Town Meeting key,
   capital `item_key`, budget account codes, permit/case numbers, MGL sections. Each found in agenda or packet text by
   regex becomes a link to its page. These are exact and cheap; add each as a small extractor in `sweep`.
5. **People as joins.** Roster names and speaker roles already exist; a person's seat links them to their board, and
   their name in a summary item links that item to the board they sit on (only for people with an official role,
   same privacy rule as Pass N).
6. **One `links` view.** Put these edges (from kind/id, to kind/id, via, date, confidence: rule | ai | human) in one
   SQL view over the existing tables, so board pages, topic pages, meeting pages and /government read the same graph
   instead of each page writing its own join. `getTopicActivity` and `getBoardActivity` become thin queries on it.

## 9. Order of work

| Step | What | Size | AI cost |
|---|---|---|---|
| 1 | Upsert in `sync_meeting` / `sync_document` (keep `created_at`) | small | saves tokens |
| 2 | "Written on … · N newer" line + New marks on dossier, roadmap and board-profile sections | small | none |
| 3 | Provisional agenda links from topic terms (8.1) + learned title memory (8.2) | medium | none |
| 4 | Freshness ledger view + Admin "What's behind" + ntfy alert (§6) | medium | none |
| 5 | Evidence fingerprints for dossier / story / roadmap (§5) | medium | saves tokens |
| 6 | Daily allowance queue in the nightly run (§7), hand-off exports tonight's slice | medium | steady spend |
| 7 | Stable item keys + `mi:` remap after re-summary | medium | none |
| 8 | Board profiles into the database (agent sections), with the same gate; yaml keeps identity and `by: human` | medium | small |
| 9 | Referral edges and identifier extractors (8.3, 8.4), the `links` view (8.6) | larger | none |
| 10 | Partial topic refresh (story `latest` + next step only) | medium | lowers spend |

**Built 2026-12-21 (steps 1-4):** `topics._keep_dates` (a re-sync keeps a mention's date when its topic, title,
category, tax level, amount and page are unchanged); `components/written-note.tsx` on the topic page (summary, story,
decision path) and the board page (profile, New marks on meetings after it); `agenda_links.py` + migration 0050 and
the nightly step `agenda-links` (learned wording from earlier previews of the same board, then search terms; shown by
`getTopicActivity` until a preview or summary exists); the `ai_freshness` view (migration 0051), `freshness.py` /
`lib/freshness.ts`, Admin → Pipeline "What's behind" and the nightly step `freshness` (ntfy to the logs topic when the
urgent list changes). Mentions re-dated before this fix still count as new until their pages are rewritten once.

**Built 2026-12-21 (steps 5-7):** `topic_mentions.material` (migration 0052, a generated column: votes, scheduled or
deferred decisions, decide-by dates, dollar figures, must-know / money / attention items; passages judged "about";
admin evidence) with `decision` / `decide_by` stored per item, so discussed -> voted counts as new. `dossier_gate`, the
story pick, Admin's "pages older than their evidence" and `ai_freshness` count only material evidence. The allowance
queue is `freshness.queue` / `tonight` (app_settings `ai_allowance`: daily_tokens 120K, auto tiers high; slice stored
as `freshness_tonight` by the nightly `freshness` step; `towndigest freshness --town X [--queue|--list]
[--allowance N --auto-tiers high]`; `topics export ... --tonight`; shown on Admin → Pipeline). Votes don't jump the
queue (too common); a decision within 7 days or editor additions do. `item_refs.py` moves `mi:` refs, key-number
and sentence sources, curations, hand-moved evidence, corrections and discussion notes when `store_summary` sees
renumbered items (title match, then closest title with the same topic); refs to a gone item are dropped (sources keep
the meeting link). Not covered: board-profile outcomes (their `mi:` refs are not moved yet).

**Built 2026-12-21 (steps 8-10):**
- Step 8: agent-written board charters and profiles live in `board_sections` (migration 0053: `data` as validated,
  `view` with cite links). `board_profiles --import` writes there (no repo edit, no web rebuild); `--load-files` copied
  the 88 sections from the board files once. A `by: human` section in the board file always wins. The web overlays
  them (`getBoardDefsLive` in `lib/boards.ts`) on /boards, the board pages and the freshness ledger. `--export DIR --due`
  exports only charters never written and profiles missing or 3+ summarized meetings behind.
- Step 9: `links.py` (enrich step `links`, nightly, no AI) fills `entity_links` (migration 0054) from summary items and
  upcoming agenda lines: referrals (`decided_by_body` or "refer / recommend / send ... to the X", resolved to a board file
  or Town Meeting, longest name first, a board's own name skipped), street addresses (an address at 6+ boards is a
  meeting place and dropped; one in a topic's search terms ties to that topic), warrant articles (tied to the Town
  Meeting held that day or the next within 200 days) and case / file numbers. The `links` view joins every edge:
  topic → meeting/document (AI tags), topic → meeting (agenda rule), board → meeting (schedule), board → board
  (referral), meeting → address/article/case. Shown as "Works with" on board pages (Sends on to / Sent here by) and "Also
  in the record" on topic pages (other meetings sharing an address, article or case number, not tagged to the topic).
  First run: 269 referrals, 56 addresses, 120 articles; no case numbers yet (summaries drop them; 48 documents print
  one, a later step could scan document pages).
- Step 10: the partial pass (`ai/latest.py`, Haiku): only The latest (2-4, same check as the story's) and the next dated
  step (its date printed in a cited record). Stored as `story.latest` + `story.latest_at` and `next_deadline`; the
  rest of the story and the page stay. `freshness.queue` gives a topic the `latest` layer (~4K tokens) instead of a
  full rewrite when its story exists and is not by hand, nothing jumps the queue, and either it is in cool-down or the
  only new material evidence is meeting items and the page is under 30 days old (`FULL_EVERY_DAYS`). `topics export
  --latest DIR [--tonight]`, `topics validate`, `topics import` (hand-off kind `latest`). Today only one topic has a
  story, so no partial pass is due yet.

Steps 1-4 need no AI and remove most of the "is this stale?" worry: pages always show what's new, and the admin page
says what's behind and why. Steps 5-6 are what keep weekly topic work from spiking.
