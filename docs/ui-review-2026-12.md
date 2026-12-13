# UI review: clarity, sourcing, mobile and visuals (2026-12-13)

A walk through Home, a topic page (FY28 town budget), a meeting page, the document reader, Decisions, Money and
Documents at 1280 px (desktop) and 375 px (phone), plus a read of how sources are linked in the code. It builds on
[visual-language.md](visual-language.md), which still holds; most of what follows is about applying it everywhere
and closing the gaps in **source tracing**, which is the site's promise.

What's already strong, and worth copying: the key-number source chips on topic pages, the meeting-item highlight with
"Back to the topic" and "The figure you came to check is marked", the decision path on topic pages, the Money page's
charts, and the overall type and colour system.

---

## 1. Sourcing: make "where does this come from?" one tap, everywhere (highest priority)

### 1a. Half the source links leave the site, and their page jumps don't work on phones
Key numbers go to the in-site reader (`/meetings/<id>?item=N&n=…`, `/documents/<id>?page=P&n=…`) and highlight the
figure. Everything else links straight to the town's PDF or Google Drive with `#page=N`:

| Where | Code |
|---|---|
| Search results (document hits) | `components/search-results.tsx:103` |
| Money page sources | `lib/money.ts:26` (`srcUrl`), `app/budget/income.tsx:13` |
| Topic page evidence list | `app/topics/[id]/page.tsx:347` |
| Government pages | `app/government/page.tsx:277`, `app/government/[body]/page.tsx:140` |
| Schools / FY28 budget proposal cites | Drive links with `#page=` (e.g. `/schools/budget/fy28`) |

Google Drive ignores `#page=`, and iOS Safari ignores it on PDFs, so on a phone these land on page 1 of a
100-page budget book. **Fix:** one rule — every cite goes to the in-site reader first (`docHref`), and the reader
offers "Open the original". Where a document isn't stored, fall back to the external link with an "external" glyph.

### 1b. One `<Source>` component instead of five label styles
Today the same idea is written as: "Source: Select Board, 2026-07-07" (Home), "Meeting summary: Select Board, Nov 4:
…" (key numbers), "Meeting details →" (timeline), grey footnote text (Money), and nothing (Catch me up, Risks,
Opportunities, Open questions, decision-path steps, Decisions cards). Twelve files hand-roll it.

Proposed `<Source>` chip (in `components/visual.tsx`, using `lib/source.ts`):

- **Glyph by kind** (already in the vocabulary): meeting summary `Sparkles`/`ListChecks`, document `FileText`,
  video moment `Video`, data table `Table`, external `ExternalLink`.
- **Short label:** `Select Board · Nov 4` or `Budget book p. 58` — one date format.
- **Tap:** on desktop a popover; on phone a **bottom sheet** showing the quoted sentence with the figure marked, then
  two buttons: "Open in context" (in-site reader, highlighted) and "Original" (PDF/video at the timestamp).
  This lets a reader check a number without leaving the page, which is the common case.
- Variants: `inline` (small superscript-style chip after a sentence), `block` (under a card), `list` (evidence lists).

### 1c. Source the sentences, not just the numbers
The "Catch me up" paragraph carries the most-read claims on the site ("$156,000 from police", "14-15 positions")
and has no sources in Simple view. Same for Risks / Opportunities / Open questions and decision-path steps.
Ask the topic writer to emit `cites: [{meeting, item} | {doc, page}]` per sentence/bullet (the evidence is already
there) and render a small numbered `<Source inline>` after each one. In Simple view keep them as quiet as a footnote
marker; in Research view show the label.

### 1d. Close the last hop: meeting item → the document it talks about
Meeting items often say "the finance memo in the packet" ("Finance memo, August 28, 2026") but link nowhere. The
packet pages are stored. When an item has a matching packet page (`number_sources` already finds these for figures),
show "In the packet: Finance memo, p. 14 →". Also: show the **Packet** and **Minutes** buttons on meetings that have
them, with the `AttachmentIcons` vocabulary (the meeting page currently shows plain "Agenda / Video" buttons with no
icons, and no packet).

### 1e. The document reader should show the page, not just the OCR text
`/documents/<id>` shows the page as monospace OCR text (`app/documents/[id]/page.tsx:150`). For scanned pages and
tables that reads like a terminal, and "The figure is not on this page's text" leaves the reader stuck.
- Add a **Page / Text** toggle; default to the page image where `page_images` has it (or render on demand from the
  kept PDF), with the highlight drawn as a box when OCR word positions exist, else highlighted in the text tab.
- Replace the monospace `<pre>` with a readable proportional text view (keep line breaks, drop the code look).
- On phones: swipe or big Prev/Next, a page-number jump, and a sticky "Back to the topic" bar.

### 1f. Video moments
Meeting items list raw timestamps (`0:02:06 0:05:19 …`). Make them `▶ 2:06` chips that open the video at that time
(YouTube `?t=`), and on topic timelines link "Meeting details" to `#item-N` with a ▶ chip for the first moment.

---

## 2. Workflow and clarity

1. **Topic pages are long on phones.** "What happens next" is two screens down and Key numbers about eight. Add a
   sticky chip bar under the title (`Next · Path · Numbers · Timeline · Sources`) that scrolls to each section and
   highlights the current one. On phones, show a 2-line Catch me up with "Read more", and put What happens next
   first.
2. **Simple / Research is hidden on phones** (it's inside Menu) yet pages say "switch to Research for all". Either
   show the toggle on the page where the "+5 more in Research view" note is (make that note a button that expands in
   place), or replace "+5 more in Research view" with an inline "Show 5 more". Hiding content behind a global mode
   is the most confusing workflow on the site.
3. **Decisions page:** 11 of 12 cards point to the same topic (FY28 budget). Group by topic ("FY28 budget · 9
   decisions") with the most important one shown and the rest collapsed. Cards with "Date not set" sit between dated
   ones; put dated ones in a timeline and undated ones in a "No date yet" group.
4. **Calendar duplicates.** The Dec 15 calendar lists the Board of Health three times and the Select Board meeting
   about six times (agenda meeting + every "next step" mention of it). Merge events for the same body and day into
   one row with the items listed under it. It also includes Northborough meetings without saying so; tag them.
5. **Meetings this week (Home)** is a 25-row plain list. Show a 7-day strip (Mon…Sun with a dot count), and under it
   only meetings tied to a ranked topic, with the topic chip. "All meetings" for the rest.
6. **Home "Biggest dollar figure"** is shown without what it is: "$45.5M — Source: Southborough School Committee,
   2025-11-12" on the Capital plan card. Add the key number's label ("Neary rebuild, high option") or drop it.
7. **Meeting page labels mix category and status.** "Getting attention" is amber (amber = status "needs attention
   soon" in the palette) next to "Good to know" grey and "voted" green. Turn `CATEGORY` into identity chips (icon,
   no status colour) and keep status pills for vote outcome only. Also: "Overview" as the back link label is vague
   ("All meetings" or the board name).
8. **Documents page speaks admin.** "Worth reading … the ones the AI will read next", "Skipped", "not sorted yet",
   "removed from the site" are pipeline states. For readers: "Recent", "Key documents" (must-read), by type and board;
   move the pipeline filters to Research view or admin. On phones the filter lists push results off the first screen:
   collapse them into a "Filter" button that opens a sheet.
9. **Text clean-ups the AI leaves behind** (worth a pass in the summary renderer): double periods ("the lender.. Next:"),
   ISO dates in prose ("by 2026-08-11"), "per the transcript"/"captions" hedges repeated in every item. Render
   `Next:` and `Decided:` as labelled rows with icons (`Gavel`, `ArrowRight`) instead of run-on sentences, and format
   every date with `fmtDate`.
10. **One date style.** Pick: "Tue, Dec 15" in lists, "December 15, 2026" in headings, never ISO in reader text.
11. **Home on phones:** the "See every topic" link is clipped at the right edge of the Five's header.

---

## 3. Help that appears where it's needed

- Keep `Help`/`Term`, but make glossary terms recognisable: a dotted underline plus the popover (already in
  `Rich`). Extend `{{term}}` marking from schools.yaml to topic summaries (the writer can tag `{{levy-limit}}`,
  `{{free-cash}}`, `{{override}}`), so "Proposition 2½" in Catch me up is tappable.
- First-visit hints, once each and dismissible (cookie, no account): on a topic page point at the first source chip
  ("Tap any source to see the original"), on Home point at Simple/Research.
- Replace intro paragraphs that explain the page ("Ranked by importance: priority of the topic, Select Board goals,
  money at stake and who decides") with a one-line subtitle and a `Help` "How is this ranked?".
- "How to read this" under charts is good; make it consistent (some charts have it, the Money stacked bar doesn't).

---

## 4. Visuals for a text-heavy site

Each of these replaces a paragraph or list that's already there with a shape, number beside it (rule 7).

| Where | Today | Visual |
|---|---|---|
| Topic page header | Hot / #1 of 97 / More talk lately as text badges | A **topic vitals strip**: heat dot, 16-week talk sparkline (already exists, move it up), days to next step, money at stake as a `$` bar, boards involved as `BodyIcon` stack |
| Topic timeline | Uniform list of dated paragraphs | **Swimlane by body** (Select Board / Advisory / Town Meeting rows) with event glyphs (vote `Gavel`, discussion, document, deadline); tap an event for the text + source. Phones: vertical with body icon on the rail |
| Key numbers | Six equal cards | Group by kind (gap, request, revenue) and draw a **bridge/waterfall**: level-service budget → shortfall → offsets (stormwater shift, health plan savings) → override needed. Every bar a cited key number |
| Home Five | Text cards with a lot of empty space at desktop width | Put a **mini decision path** (dots: done / now / next, `BodyIcon`s) and the money bar in the card; drop the "Why it matters" paragraph to Research or a 1-line clamp |
| Decisions | Card list | **Timeline/agenda view** (weeks across, bodies down) with the existing navy date tiles; toggle to list |
| Meeting page | 10+ dense item cards | A **meeting at a glance** strip at the top: item count, votes passed (VoteDots), money items, a video-time bar with item segments you tap to jump |
| Calendar / Meetings this week | 25-row list | **Week strip** with body icons per day |
| Money page | Strong already | Fees chart uses bright blue (blue = "under way" in the status palette): use brand ink like the other bars; fix the truncated label ("Excise and other taxes (e…"); turn grey "Source:" footnotes into `<Source>` chips |
| Documents | Text list | Document **type icons + page-1 thumbnails** for key documents |
| Who serves / boards | Text rosters | `SeatGrid` everywhere a board is named (filled / vacant / ending soon) |

Modern-aesthetic details that would lift every page cheaply:
- **Cards with less chrome:** drop borders where a card sits on the stone background and use one soft shadow; keep
  borders only on interactive cards. More whitespace between sections, less inside cards.
- **Progressive disclosure:** clamp long paragraphs to 3 lines with "More" on phones; use `<details>` sections in
  meeting pages (title + chips visible, body on tap) so a meeting fits on two screens.
- **Sticky context:** sticky topic title + chip bar on scroll; sticky "Back to the topic" in readers.
- **Bottom sheets on phones** for sources, help and filters (one component, `components/modal.tsx` can grow into it).
- **View Transitions** (`next/navigation` + CSS `view-transition-name`) between a Five card and its topic page, and
  between a source chip and the reader, so the jump feels like zooming in rather than changing pages.
- **Dark mode** via the existing CSS variables (`--brand`, `--accent`, status vars) once colours all come from them.
- **Skeletons instead of "Loading…"** (the home page streams in behind a bare "Loading…" line).

---

## 5. Suggested order

Step 1 done 2026-12-13: `<Source>` + `citeHref` + `/source` redirect; topic page (key numbers, evidence, timeline),
editor cites, Home's biggest figure (now the exact meeting item, figure marked), search, Money, Government, Goals,
Schools cites, Documents list and meeting attachments all open in the site's reader. The tap-to-preview bottom sheet
from 1b is still open.

Step 2 done 2026-12-13: the reader shows the page as printed beside its text (phones: Page / Text tabs; opens on the
text when a figure or quote is marked), from the worker (`GET /page-image`, `page_images.reader_page`: a stored slide,
an OCR page image, or drawn from a kept PDF and cached as view-<n>.jpg; never fetches on a reader's request). Text
is reflowed for reading (`web/src/lib/reader-text.ts`), with "Line breaks as printed" for the raw view. Phones get a
bottom page bar with a page-number jump. Meeting items show ▶ video-moment chips; "Decided/Next" lose doubled periods
and ISO dates. Not yet: pictures for documents with no kept PDF (most non-must-read files); a highlight box on the
picture itself (needs OCR word positions).

Step 3 done 2026-12-13 (topic pages): sticky "On this page" bar under the header (`components/section-nav.tsx`,
active section marked); on phones What happens next comes first and Why it matters clamps to 3 lines with Read more
(`components/clamp.tsx`); every "+N more in Research view" / "switch to Research" note on the topic page is now
"Show N more" opening in place (`components/more.tsx`, native details). Other pages still have Research-only notes.

Step 4 done 2026-12-13 (§4 visuals): Home's Five cards carry a mini decision path (`MiniPath`: done check, next ringed,
later hollow, board icons; steps from `lib/decision-path.ts`, shared with the topic page) and a money bar (`MoneyBar`);
"Why it matters" clamps to one line in Simple. Decisions has a "By board" calendar (`?cal=grid`, `components/agenda-grid.tsx`:
weeks across, boards down, navy date tiles). Money: the fees chart uses brand ink (`BarChart ink`), long bar labels wrap
instead of truncating, and "Source:" footnotes are chips (`SourceFoot` for cited pages, `SourceTag` for named sources
with no page). Documents shows a page-1 thumbnail for key documents (`components/page-thumb.tsx`; hides itself when no
picture is held). `BoardSeats` (`components/board-seats.tsx`) puts the seat grid on decision rows, the meeting page and
government body pages. Not yet: seat grids on topic pages and the Five.

Step 4 done 2026-12-13: Decisions grouped by topic (a busy topic shows two, the rest open in place; 8 topics, then
"Show N more topics"), every decision row links to the exact meeting item it comes from (`ItemRow.idx`), page intro
shortened with a Help popover. Calendar: one row per body per day with that day's items under it (same item written
by several meetings shown once, "Board of Health meeting" items that only restate the row dropped, Northborough boards
tagged). Meeting page: item kinds are identity chips with icons ("Getting attention" amber → "Being discussed", "Good to
know" chip dropped), Decided / Next as labeled rows, back link → All meetings. Documents: plain-reader wording ("key
documents"; worth-reading / skipped / not sorted only in Research), filters fold into one block on phones.

Step 5 done 2026-12-13 (`components/topic-visuals.tsx`, `Glance` in `components/summary.tsx`): topic "Where" tile is
board bars (icon, name, count bar); key numbers open with the dollar figures drawn to one scale (estimates lighter,
each bar jumps to its card and source); the timeline opens with lanes by board (wide screens; a dot jumps to the
entry, `components/open-on-hash.tsx` opens a closed "Show more" around it); meetings open with an at-a-glance strip
(items, votes, money, still to decide, and a video bar with one numbered segment per item; items are numbered to
match). Not done: the bridge/waterfall (gap → offsets → override) needs each key number tagged with its role
(gap, offset, request), which the topic writer doesn't produce yet: a step-6 companion.

Step 6 done 2026-12-13: the dossier pass (`TopicDossier` in worker/towndigest/ai/schemas.py) lists the evidence ids
behind every sentence of what_it_is / why_it_matters and each risk, opportunity and question (`sources`), and gives
each key number a `role`. The validator requires every sentence to be listed, every cited id to exist, and every
dollar figure or percent to be printed in a line the sentence cites; import stores the links as `data.sources`
(meeting item or document page + quote). The topic page shows numbered source marks after each sentence
(`components/cited.tsx`, `lib/sentence-cites.ts`) with a "Sources for this section" list under each block, and groups
the dollar bars by role (the gap, what could close it, asked for, ...). No bar adds anything up, so this stands in for
the waterfall. Proof: FY28 town budget rewritten 2026-12-13 (38 marks). Every other topic page gets marks and roles at
its next rewrite (town-refresh, or `towndigest topics export --dossier DIR --topic ID`).


1. `<Source>` component + route every cite through the in-site reader (1a, 1b). Mostly plumbing; biggest trust win.
2. Reader: page image view, readable text, phone navigation (1e); video timestamp chips (1f).
3. Topic page on phones: chip bar, What happens next first, inline "Show more" instead of Research-only (2.1, 2.2).
4. Calendar dedupe, Decisions grouping, meeting-page clean-up (2.3–2.9).
5. Visuals: topic vitals strip, swimlane timeline, key-number waterfall, meeting at a glance (4).
6. Sentence-level cites from the topic writer (1c) — needs a schema change and a dossier re-run, so last.

§2 Workflow finished 2026-12-13:
- **Home "Meetings this week" (2.5):** now a 7-day strip of day tiles (count, board icons, jump to the day). Under it,
  each day shows its main boards with up to two lines on what summaries say is expected there; smaller boards fold
  into "Show N more meetings". The calendar rules (`bodyKey`, `restatesRow`, `itemKey`, `otherTown`) are shared with
  Decisions in `web/src/lib/calendar.ts`.
- **Home Five (2.6, 2.11):**
  - The biggest dollar figure says what it is (`biggest_src.what`, from the key number's label or the mention's title).
  - The title wraps on phones, so "All topics" no longer runs off the screen (the page was 397px wide at 375).
- **No "switch to Research" notes left in reader pages (2.2).** Each became a "Show N more" that opens in place:
  - Decisions calendar: smaller boards and canceled meetings, per week.
  - Goals: document excerpts.
  - Schools: school topics past 10.
- **`More` label prop.** `More` takes an optional `label` for lists where nothing shows above it.
- **One date style (2.9, 2.10).** `web/src/lib/dates.ts`:
  - `dayOf` and `isoInText` write ISO dates as words in reader text: sentence-cited prose, deadlines, "last checked",
    correction notes, boost dates.
  - `tidy()` removes the "per the captions / according to the transcript" asides and doubled periods from meeting
    summaries, outcomes, next steps, money labels and calendar lines. It keeps "(captions: …)" quotes, since those
    record what was heard.
