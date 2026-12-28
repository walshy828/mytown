# Visual language: icons, colors and badges that read at a glance

Written 2026-12-09 after a pass over Home, Topics, Decisions, Meetings, Your government and the shared components.
Goal: where a page is mostly text, let people *recognise* before they *read*. Not decoration: every icon, color and badge
stands for one thing and means the same thing on every page.

## 1. Principles (best practice we'll hold to)

1. **Icon + word, never icon alone.** Icons speed up recognition of something you already know ("that's the police one");
   they don't explain. The word stays next to it. The only icon-only spots are dense rows (meeting attachments), and
   those get a tooltip and an `aria-label`.
2. **One meaning per color, site-wide.** Today red means "Must know", "Hot", "Challenges" and "dropped promise"; amber means
   "Warm", "Getting attention", "promised again" and the accent. A reader can't learn that. See §3.
3. **Never color alone.** Every status color also has a glyph or a word (about 1 in 12 men has some color blindness).
   The heat badge already does this (dot + "Hot"); the promise bar legend does not.
4. **Identity vs. status.** *What it is* (a board, a topic area, a document type) gets an icon and at most a muted tint.
   *How it's doing* (hot, done, overdue, vacant) gets a status color. Never mix the two on one element.
5. **One icon per item, at the start of the row.** Lists line up and the eye scans the left edge. No icons in body text,
   no icons in headings that already say the same thing.
6. **Tooltips explain, they never carry.** Nothing you need to understand the page lives only in a tooltip. On phones a
   tooltip must open on a tap, close on a second tap or a tap outside, and have a 44 px tap target.
7. **Shapes for amounts, words for meaning.** Small inline bars, dots and seat grids beat a sentence of numbers
   ("16 done of 28") because you compare them without reading. The number stays beside the shape.
8. **No stock photos or illustrations.** They date fast, need licensing, and say nothing specific. Pictures from the record
   (a project's rendering, a site plan, a real photo) are welcome once an editor approves them: §18.

## 2. What's already working (keep and extend)

- `HeatBadge`, `TrendTag`, `Sparkline` ([priority.tsx](../web/src/components/priority.tsx)): color + dot + word, and a
  16-week shape. Good model for everything else.
- `PromiseBar` on Your government: the strongest visual on the page; scannable in one look.
- `Help` / `Term` / `HowToRead` ([help.tsx](../web/src/components/help.tsx)): the right idea, a definition one tap away.
- Decision date blocks (the blue "JAN 5" tiles on Decisions) and "What happens next" on the Five.

Gaps found:

- **No icons anywhere.** Board and department names repeat as plain text in the meetings list, decisions, calendar, topic
  cards, government page and search. These are the most-repeated nouns on the site and the easiest win.
- **Colors collide** (above). `Badge` tones and `CATEGORY` in [ui.tsx](../web/src/components/ui.tsx) pick colors per page.
- **Topic areas have no identity.** The area chips on /topics carry a heat dot, but the area itself (Schools, Budgets and
  taxes …) has no icon or tint, so a Schools topic on Home looks like a Water topic.
- **Tap behaviour of `Help` is unverified on iOS.** It opens on `:focus-within`; iOS Safari doesn't focus a `<button>` on
  tap, so the "?" may not open on iPhone. Move it to the HTML `popover` attribute (tap to open, tap outside to close, no
  client JS), and check on a real phone.
- **Legends are sentences** ("Green: done · blue: under way · …"). Make them swatch + glyph + word.

## 3. The vocabulary (one file: `web/src/lib/visual.ts`)

Three registries, used by every page through small components. Changing an icon or color is then one line.

### 3a. Bodies: one icon per board and department

Keyed by board slug (already the department id on /government). Icons from [Lucide](https://lucide.dev) (`lucide-react`:
open source, one consistent line style, tree-shaken so only the icons we import ship, `aria-hidden` by default, renders in
server components). Names below are Lucide's; confirm each exists when building.

| Body | Icon | | Body | Icon |
|---|---|---|---|---|
| Town Meeting | `Vote` | | Planning Board | `Map` |
| Select Board | `Landmark` | | Zoning Board of Appeals | `Scale` |
| Town Administrator | `Briefcase` | | Conservation Commission | `Trees` |
| Advisory Committee | `Calculator` | | Open Space Preservation | `Mountain` |
| Capital Improvement & Planning | `Hammer` | | Community Preservation | `Sprout` |
| Police | `Shield` | | Board of Health | `HeartPulse` |
| Fire | `Flame` | | Council on Aging / Senior Center | `HeartHandshake` |
| Public Works | `Truck` | | Youth and Family Services | `Users` |
| Facilities | `Building2` | | Recreation | `Bike` |
| Library | `Library` | | Golf Course | `Flag` |
| School Committees (local, regional, NSBORO) | `School` | | Housing (Trust, 40B) | `House` |
| Town Clerk / Registrars | `Stamp` | | Economic Development | `Store` |
| Treasurer / Collector | `Banknote` | | Historical Commission | `ScrollText` |
| Assessors | `ClipboardList` | | Personnel Board | `IdCard` |
| Water / sewer | `Droplet` | | Veterans' Services | `Medal` |

Fallback for anything unmapped: `Building` for departments, `Users` for committees. A test fails if a board that has had
a meeting in the last year has no mapping, so new boards don't slip by.

Component: `<BodyIcon slug size>` and `<BodyName slug />` (icon + name, links to `/government/<slug>` when there is one).

### 3b. Topic areas: icon + one muted tint

The nine areas from `towns/southborough-ma/topic_areas.yaml` get an icon and a pale identity tint (used only as a chip or
card-edge background, never as text color, so it can't be confused with status):

Budgets and taxes `PiggyBank` · Schools `GraduationCap` · Development, housing and zoning `Construction` ·
Water, sewer, roads and trash `Droplets` · Town buildings and property `Building2` · Open space, preservation and recreation
`Trees` · Public safety and health `ShieldPlus` · How the town is run `Landmark` · Community life `HeartHandshake`.

Put `icon` and `tint` in `topic_areas.yaml` (with the area) so a new town can set its own; `visual.ts` reads them.
Component: `<AreaChip area>`.

### 3c. Status: one palette, each with a glyph

| Meaning | Color | Glyph | Used for |
|---|---|---|---|
| Urgent / trouble | red (`--heat-hot`) | `Flame` or ▲ | Hot topic, challenge, overdue, dropped promise |
| Needs attention / soon | amber (`--heat-warm`) | `Clock` | Warm topic, deadline within 14 days, promised again, term ending ≤ 90 days |
| Done / good | green | `Check` | Promise done, vote passed, seat filled |
| Under way / informational | blue (`--heat-steady`) | `ArrowRight` | Under way, steady, upcoming meeting |
| Quiet / unknown | grey | `Minus` | Not mentioned again, quiet topic, no data |
| Vacant / open | dashed outline, no fill | `CircleDashed` | Open seat, missing document |

Rules that follow: **money stops being green** (it gets a `$`/`Banknote` glyph and ink color, because green now means
"done"); **`CATEGORY`
"Must know" uses red only if it really is urgent**, otherwise brand ink. Component: `<StatusPill kind>` and
`<Legend kinds>` (swatch + glyph + word, one line, always under a chart or bar that uses status colors).

### 3d. Smaller sets

- **Meeting attachments:** agenda `ListChecks`, packet `Files`, minutes `FileText`, video `Video`, AI summary
  `Sparkles`, Zoom `MonitorPlay`. Shown as a row of small icons with tooltips; missing ones as a faint dashed outline so
  "no minutes yet" is visible.
- **Document types:** the catalog's `doc_type` values (report, budget, minutes, agenda, plan, bylaw, …), one icon each.
- **Timeline events** on topic pages: vote `Gavel`, discussion `MessagesSquare`, document `FileText`, deadline `Flag`,
  money `Banknote`.

## 4. Page by page: where the text is busy and what to do

Ordered by payoff.

1. **Your government (/government)**
   - *Who decides what:* add the body icon to each box, and turn the bottom row of three into grids of icon tiles:
     the departments under the Town Administrator (Police, Fire, DPW, Library, Senior Center … each a tile linking to its
     page), the two finance committees, and the boards grouped by area. The org chart then *shows* who's under whom
     instead of listing it in a sentence. Hover/tap a tile: one line on what it does.
   - *Departments in their own words:* icon + name header; budget as a small bar scaled to the largest department
     (with the dollar figure beside it) so size reads instantly; lead as an initials circle; in Simple, replace the hidden
     Plans/Did/Challenges lists with three count chips (`Check` 5 · `ArrowRight` 3 · `TriangleAlert` 2) that expand on tap;
     put that department's `PromiseBar` in the card.
   - *Did they do what they said:* icon before each department name; the sentence legend becomes `<Legend>`; each bar
     segment gets a tooltip ("6 done").
2. **Who serves (/who-serves) and Get involved:** a **row of people** per board (redrawn 2026-12-23; squares before that): one
   round monogram per seat, chair solid navy and first, members pale, ex officio grey, open seats dashed and last, an amber
   dot for a term ending soon or past. Names are written out where there is room (`names`: board headers); past 12 seats the
   rest fold into "+N". Hover or tap opens one contact card: seat, term, town email, other boards. The mouse can move into
   it, it stays inside the window, and personal addresses on the Clerk's list are never shown. Twenty boards fit on
   one screen and "where are the gaps" answers itself. The same grid, filtered to vacancies, heads /involved.
3. **Meetings list:** body icon column on the left (the list becomes scannable by board); attachment icon row instead of
   the words "agenda · packet"; "upcoming" as a blue pill, canceled struck through with a grey pill; a small area tint
   on meetings tied to a top-five topic.
4. **Decisions:** body icon before "decided by …"; the `next step → body → date` chain as a mini path of body icons;
   tax impact as a `$` chip with the per-household figure in its tooltip; calendar entries typed by icon
   (meeting / deadline / vote).
5. **Home (the Five):** area icon under the rank number; "Who decides" as a chain of body icons with names
   (Select Board → Advisory → Town Meeting); biggest dollar figure with the `Banknote` glyph instead of green text.
6. **Topics list and topic pages:** `<AreaChip>` on every topic card and the area filter chips; on the topic page the
   decision path becomes a stepper (done steps green check, next step blue, later steps grey, each with its body icon)
   and the timeline gets event-type icons in a left rail.
7. **Meeting detail:** section headers with small icons (Decisions, Votes, Money, Public comment, Next steps); votes as
   a dot row (one dot per member: green yes, red no, grey absent/abstain) with the tally beside it.
8. **Goals:** the same `<StatusPill>` set as promises, so "on track / under way / stalled" looks the same as on
   /government.
9. **Documents and search results:** document-type icon on each row; search results show the body icon of the meeting or
   document they came from.
10. **Money / Budget:** already chart-led. Only add body icons to department lines and swap green money text for ink.

## 5. Tooltips and taps (mobile)

- Rebuild `Help` on the `popover` attribute: `<button popovertarget>` + `<div popover>`. Opens on tap and on keyboard,
  closes on tap outside or Esc, works in server components. Keep hover-open on desktop with CSS.
- One tooltip component for all of: `?` help, glossary terms, icon-only meaning (attachment icons, seat squares, bar
  segments). Same look, same behaviour.
- Tap targets at least 44 × 44 px (pad the hit area; the visible icon can stay small).
- Tooltip content: one line on what it is, one on why it matters, optional link "More in Learn →". No paragraphs.
- Seat squares, bar segments and vote dots: tap shows the detail in the same popover. Never require long-press.

## 6. Accessibility checks

- Icons next to a label: `aria-hidden` (Lucide's default). Icon-only: `aria-label` on the control, not `title` alone.
- Non-text contrast ≥ 3:1 for icons, bar segments and pill borders against the paper background; text in pills ≥ 4.5:1.
- Every status color carries a glyph or word (§3c), so the site still reads in grayscale. Check one page per phase in
  grayscale and with a deuteranopia filter.
- Don't let icons change reading order: they sit inside the link with the name, not as separate focus stops.

## 7. Plan

**Phase 1: foundation — done 2026-12-09.** `lucide-react`; [lib/visual.ts](../web/src/lib/visual.ts) (icon names,
area defaults, `STATUS`), [lib/body-icons.json](../web/src/lib/body-icons.json) (slug patterns → icon, all 44 boards and
35 department histories covered), [components/visual.tsx](../web/src/components/visual.tsx) (`Icon`, `BodyIcon`,
`BodyName`, `AreaChip`, `AreaMark`, `StatusPill`, `Legend`, `MoneyTag`, `GoalTag`); `--status-*` CSS variables (heat
aliases them); migration 0026 adds `topic_areas.icon/tint`, filled from `topic_areas.yaml`; `Help` on `popover`; Badge
tones documented and the collisions fixed (must-know / the Five / must-read → brand, money → `MoneyTag`, Select Board goal
→ `GoalTag`, canceled → grey, goal "Quiet" → grey, promise bar and legend on `STATUS`); area chips and headings on
/topics; [test_visual_icons.py](../worker/tests/test_visual_icons.py). Still to check: the "?" on a real iPhone.

Original Phase 1 list:
1. Add `lucide-react`; create `web/src/lib/visual.ts` with the three registries and `web/src/components/visual.tsx` with
   `BodyIcon`, `BodyName`, `AreaChip`, `StatusPill`, `Legend`.
2. Add `icon` / `tint` to `topic_areas.yaml` and load them with the areas.
3. Rebuild `Help`/`Term` on `popover`; verify tap open/close on an iPhone.
4. Unify colors: route `Badge`, `CATEGORY`, heat, promise and goal colors through the status palette; money to ink + glyph.
5. Test: every board with a meeting in the last 12 months has an icon.

**Phase 2: Your government + Who serves + Get involved — done 2026-12-09.** /government: the chart has icons on every
box and the bottom row is now tile grids (15 departments under the Town Administrator, the two finance committees, and
the main boards grouped under their topic area's mark), each tile linking to its history page or meetings; the tile data
and one-line descriptions live in [lib/org.ts](../web/src/lib/org.ts). Department cards: icon, chair/lead initials,
budget bar against the largest department, count pills (did / plans / challenges) that open the lists on tap (open by
default in Research), and the department's promise bar. "Did they do what they said?" has icons. New
[components/seats.tsx](../web/src/components/seats.tsx): `SeatGrid` (one square per seat; tap for name and term),
`SeatLegend`, `seatState`, `TERM_SOON_DAYS` (183, kept from the existing page). /who-serves opens with every board at a
glance as seat grids; its cards use icons, `StatusPill` for open seats and terms ending soon. /involved: icons on the three
ways in, each open-seat board with its seat grid (dashed squares when the member list doesn't have it), `BodyName` in
the directory. On phones the tiles go two-up and drop their description line.

**Phase 3: Meetings, Decisions, Home — done 2026-12-09.** New in components/visual.tsx: `BodyChain` (bodies with
icons joined by arrows) and `AttachmentIcons` / `AttachmentLegend` (agenda, packet, minutes, video, AI summary in a fixed
order; faint when not posted; the key shows once above the list). /meetings: board icon on each row and in the board
filter, upcoming/canceled as `StatusPill`, attachment icons instead of words (`getMeetingList` now returns `has_video`).
/decisions: "Decided by" with the body's icon, `GoalTag` and `MoneyTag` instead of grey reason chips, calendar entries
marked by the board's icon or a clock for deadlines. Home (the Five): the topic area's mark under the rank number
(desktop), "Who decides" as a `BodyChain`, biggest dollar figure in ink with a banknote glyph instead of green. Not done
from §4.3–4.5: a tint on meetings tied to a top-five topic, and a per-household figure in the tax-impact tooltip (needs
the household helper from roadmap §1).

**Phase 4: Topic pages, meeting detail, goals, documents, search — done 2026-12-09.** Topic page: area mark in the
breadcrumb; "Who has the final say" leads with a `BodyChain`; the decision path is a stepper (green check = done, blue
arrow = next, grey ring = later) with each step's body icon; the timeline rail shows the board's icon for each entry;
Risks / Opportunities / Open questions headings have icons. Topic cards on /topics ("Most active") carry an `AreaChip`;
money on cards is ink + banknote. Meeting page: board icon in the title; summary sections get `IconHeading`s; "voted"
is a done pill, tax impact a `MoneyTag`; each vote is a `VoteDots` row (one dot per member, from tallies like "4-1" via
`parseVote`; words always beside it). Goals: hand-set status and activity level use `StatusPill` (on track = under way
blue, at risk amber, behind red, done green; "Active" activity green with a rising-arrow glyph, set by StatusPill's new
`icon` prop); the activity bars use the `--status-*` colors. Documents and search: document-type icon on each row
(`DOC_TYPE_ICON` / `docTypeIcon` in lib/visual.ts), board icons on documents and search hits (body-icons.json now also
covers the document catalog's board names). Not done: per-type icons in the documents Type filter.

**Phase 5: review — done 2026-12-09.** Every public page checked in Simple and Research on desktop, and the main pages on
a phone; grayscale and a deuteranopia filter on /government, /who-serves and /goals; contrast computed for every status
color. Changes from the review:
- **Contrast:** `--status-attention` darkened from #d98a2b to #b8741d (marks now 3.6:1 on the paper, were 2.6:1);
  `StatusPill` text now mixes 60% of the color with black (all six statuses ≥ 5.5:1 on their pill; amber and grey were
  3.8 and 3.6). `--status-quiet` stays light (2.4:1) on purpose: it means "nothing here" and always has a word or glyph.
- **One meaning per color:** promise chips on department pages (`StatusChip`) now use `StatusPill`; topic-page goal links
  use `GoalTag` (were amber); "New to the Five" uses brand (was blue, which means under way); the "You, the voters" box
  uses the accent tint (was amber, which means attention); the Research topic table marks goals with the target glyph.
- **One icon per item:** document rows and document search hits keep the type icon and show the board as a word.
- **Gaps filled:** department pages (/departments/<id>) have their icon in the title; Learn guides each have an icon.
- **Left as is:** charts that use green/red for better/worse (trend charts, budget changes, levy room) — that is the
  done/good vs urgent/trouble meaning. Search-term highlights stay amber (`<mark>`). Stacked promise bars depend on color
  in grayscale, but every bar has "x done of n" beside it, a legend with glyphs, and a tooltip per segment.

## 8. Open questions

1. Lucide's line icons, or something warmer/filled (e.g. Phosphor duotone) to match the serif headings? Recommend Lucide:
   it's the most common, has every icon above, and reads well at 16 px.
2. Should Simple show more visuals and Research more numbers, or the same visuals in both? Recommend the same icons and
   colors in both; Research just adds the numbers behind them.
3. Area tints: OK to give each of the nine areas a pale color, or keep areas icon-only and leave color for status?
   Recommend pale tints on chips only.

## Sources (added 2026-12-13)

Every "where does this come from" link uses `<Source>` (`web/src/components/source.tsx`) or, for a plain link,
`citeHref` (`web/src/lib/source.ts`). Never build `${url}#page=N` by hand: Google Drive ignores `#page=` and so does
iOS Safari on PDFs. `citeHref` sends meetings to the summary item, stored documents to the site's reader at the page
(with `n`/`q` to mark a figure or quote), and any other town file through `/source`, which opens the reader when we
hold the text and the original otherwise (known hosts and catalogued files only). Variants: `line` under a card,
`chip` inline or in a sidebar, `bare` for a plain text link. Icons: `ListChecks` meeting, `FileText` document,
`Files` packet page.


## 9. Simple vs Research (added 2026-12-16)

Same page, two depths. Simple is for a resident who wants to know what is happening and what is next. Research keeps
every source, score and detail. The test for anything on a page: *does a resident need this to understand what's
happening and what's next?* If not, it is Research only.

**Simple never shows:** numbered source marks and "Sources for this section"; source links or chips under figures,
timeline entries and items ("Read the meeting summary", packet page links, "Source meeting →", "No source page found
yet"); document-card vs search-match labels; model or provider credits; caveats; OCR/scan notes; name-spelling
confidence; video timestamps; scores, ranks and the working behind them.

**Simple keeps:** plain sentences; what was decided; what is next and when; a few key numbers (no source line); links
that are navigation to another page about the same thing (topic page, a meeting from a list, a Five card's title); and
one short AI disclosure where AI wrote the text: "Written by AI from the meeting video and documents; may contain
errors." (no model name). Where a page already trims a list (top 3-5), keep the trimming; don't drop a whole section
that answers "what's next". Editor controls show for editors in both views.

**How to build it**
- The page reads `getView()` (`web/src/lib/view.ts`) once and passes `research: boolean` down. Components take the
  prop; don't call `getView` inside shared synchronous components (`Source`, `Cited`, `SourceNotes`: also used by
  client code).
- Numbered marks: `<Cited ... plain={!research} />`; render `SourceNotes` only when `research`.
- Source links under a card or entry: `{research && <Source ... />}`.
- A server-component spot with no `research` prop at hand: wrap it in `<ResearchOnly>` (`web/src/components/view.tsx`).
- End each page with `<SimpleFoot research={research} />`, the one line pointing to Research view. Nothing in Research.
- New list or card components that carry sources, scores or timestamps get a `research` prop from the start.

## 10. Condense and expand (added 2026-12-22)

**The rule: show the current or newest thing, and put the rest one tap away, in place.** A reader sees what is happening
now without scrolling past history, and never has to switch to Research to read on. Built on the topics list and topic pages.

One control in three sizes, all native `<details>`:

| Size | Component | Looks like | Use for |
|---|---|---|---|
| Section | `Fold` (`components/fold.tsx`) | chevron on the left, heading, and a *gist* on the right | a whole section below the first screen |
| Line | `FoldLine` (`components/fold.tsx`) | chevron on the left, one line | a list line with detail, or "The points for and against" |
| Rest of a list | `More` (`components/more.tsx`) | "Show 4 earlier updates ▾" | the items after the first few |

- **A folded section says what is in it.** The gist is counts, dates or the main figure ("8 boards, 4 recorded votes"), never
  "click to expand".
- **Simple starts folded, Research starts open** (`open={research || editing}`). Same sections, same order, same control.
- **Newest first.** The latest shows one entry in Simple, then "Show N earlier updates". Say *earlier*, not *more recent*.
- **Steps to a decision:** `PathNow` shows Last done, Next (the focus, in brand blue) and After that, with `StepBar`
  ("Step 5 of 7") under them. The other steps fold. Don't draw the whole plan by default.
- **Links open folds.** Give the fold the section's id and put `<OpenOnHash />` on the page.
- **Filters** with more than about five choices are one `FilterMenu` button ("Board: All ▾"), not a row of chips.
- **Page top on a list page:** title, filters and search in one row (`/headlines`), wrapping to two on a phone with the title
  and `SearchBox compact` first. Drop an intro line that only repeats the title. Two or three choices are a segmented toggle;
  on a phone they become a `FilterMenu narrow`.

**A topic in a list** (`components/topic-row.tsx`): rank and places moved this week, title, one sentence, Last done / Next,
`StepBar`. Ranked by activity, never grouped by area; area and board are filters. Hot and warm topics are cards, steady ones a
line, quiet ones folded. Movement (`RankMove`) is ink, not green and red: moving up the list is neither good nor bad.

## 11. Pick one, see it in place (added 2026-12-22)

`PickOne` (`components/pick-one.tsx`): a row of choices with one panel under it. Use it when a reader wants one of a few
equal things (a day of the week, a subject), not for a list to scan (§10) or a filter (`FilterMenu`).

- **Three looks:** `tiles` for days (equal columns), `pills` for subjects (icon + word; scrolls sideways on phones), `names` for a handful
  of short names filling a narrow card (the schools).
- **It opens on something useful** (today, the lesson of the day) and never moves on its own.
- A choice with nothing in it stays in the row, greyed out, so an empty day reads as empty.
- Day tiles: a filled gold dot is a meeting, a ring is a step due; the count is in the label for screen readers.

**Learning pictures** (Home's lessons): brand color only, the first or newest bar solid and the rest lighter, the number beside
every shape, and one caption line saying what is counted and for when.

## 12. Admin pages and long lists (added 2026-12-22)

Design: [admin-design.md](admin-design.md).

- **Page top:** `AdminHeader` (name, one line on what it's for, main buttons on the right). One solid button per view: the next thing to do.
- **Lists that can grow:** `FilterList`. Never more than a page of rows; always say how many there are and how many are shown. With
  `url`, search and filters live in the address (`?q=`, `?show=`), so a link can open a list already filtered.
- **Rows, not wide tables:** a grid with column names from `lg` up, a short block on a phone. Nothing scrolls sideways.
- **Filters are choices, not statuses:** plain chips. Status color stays on the rows (`StatusPill`).
- **Counts in the sidebar** mean "waits for you". Don't use them for totals.

## 13. Long pages as chapters (added 2026-12-23)

For a page that covers a whole subject (`/schools`, each school). Pieces: `web/src/app/schools/parts.tsx` and `shared.tsx`.

- **First screen:** title, `SectionNav`, one strip of 4-5 figures (`Stat`, one row on desktop, two to a row on a phone), then two cards:
  what is being decided (7 of 12 columns) and this week (5 of 12). Each figure links to the chapter that explains it.
- **Say who is speaking.** On the Schools pages the left column is the boards (What's being decided, then committee headlines) and the right
  is the schools' own newsletters. Don't mix the two in one list.
- **Side-by-side cards differ in form, not only in heading.** Decisions: solid brand header, full-width rows with step bars. Committee meetings:
  the schools tint, white tiles two by two, a calendar leaf (`DateLeaf`) and one fact as a picture (`VoteDots` for a counted vote, else the
  next decision date). Newsletters: white, a list with kind icons. Each header has one icon. A tint marks one card on a screen, not all.
- **A card that depends on the season gives up its room.** When few decisions are live, the committee tiles say more; with none, the
  card is not drawn and two more tiles fill the space. Don't fill a "being decided" card with topics that have no step coming.
- **Then 5-8 chapters** (`Chapter`): a question as the heading, the answer in a sentence or two built from the page's data, one or two
  pictures (`Panel`, `Versus`), then the detail in `Fold sub`. Reading only the headings and answers should tell the whole story.
- **Simple:** folds closed, no source links (`NoSrc`). **Research:** sources shown, and the folds that hold the evidence for the answer
  open. Side topics and lists that have a page of their own stay folded in both; their gist shows the figure.
- **Section menu** (`SectionNav`): at most about eight items, one or two words each. When they don't fit the row, an "All 7" button stays
  pinned at the end with the full list. Put it beside the page's content, not inside a block of it, or it stops sticking.
- **Pages that are one family** share a row of tabs at the top (`TabRow`; §16), in the same place on each page, and the same
  chapter order, so a reader who knows one knows the others.
- Grid children need `min-w-0` (`[&>*]:min-w-0`), or a wide table or chart makes a phone page scroll sideways.

## 14. Dates and lists by day (added 2026-12-23)

For a page that runs by date (`/calendar`, `/headlines`). Pieces: `components/date-leaf.tsx`, `calendar-month.tsx`, `calendar-list.tsx`.

- **One card per day, with its date inside.** `DayGroup` is the card: a `DateLeaf` (month band, number, day of the week) in a narrow left
  column, staying in view while a long day scrolls by, and the day's rows beside it with hairlines between. On a phone the leaf and the day's name
  head the card. Never put a leaf outside a card: it lines up with nothing. A card above the list (Meeting today) uses the same columns.
- **A meeting and a due date never look alike.** A meeting row leads with the board's icon, its name in bold, the time and what it is about. A
  day with only something due leads with `Gavel` (decision) or `Clock` (deadline) under the board's name in small grey. On the board grid a
  meeting is a solid navy tile and a due date an outlined one.
- **The month (`CalendarMonth`)** uses Home's marks: a gold dot per meeting, a ring with the number due. A day with anything on it links to
  `#d-YYYY-MM-DD` in the list; empty days stay in the grid, greyed.
- **Weeks fold, days don't.** Simple opens three weeks and folds the later ones with their counts; smaller boards' and canceled meetings share
  one line in their day.
- **Stories (`/headlines`) all look the same.** Importance sets the order within a day, never the border, size or width. The story is on the
  left and its facts in one column on the right (under it on a phone): the figure in bold (vote dots, dollars, next date), what it was below.
- **Group days by week** under "This week", "Last week", "Week of ..." (`weekTitle`, `lib/calendar.ts`).

## 15. Town Meeting articles (added 2026-12-23)

Pieces: `components/article-story.tsx`, `components/record-chart.tsx`. Use them wherever an article is listed.

- **`ArticleStory`** (a full row): what it is and its bottom line on the left; result, both boards and money in one column on the
  right (under it on a phone). **`ArticleLine`** is the one-line form for long lists and topic or board pages.
- **Result** is a `StatusPill`: Passed (done), Failed (urgent, with an X), set aside (quiet: postponed, passed over, referred).
- **A board's advice** is `AdviceMark` + the board's icon + words ("backed it 5-0"). Dots show for and against votes only when the
  board took a side.
- **`VoteBar`**: yes and no with the counts beside them, and a tick at the number needed. Only for a counted vote.
- **`ResultBar`** / the square chart: always in the order passed, set aside, failed, with the words beside it or a legend.
- **Order within a meeting:** turned down, set aside or disputed first, then approved, then routine (folded).

## 16. Page families (added and built 2026-12-24)

For pages about one subject (Boards, Departments, Schools, Money, Town votes): `FAMILIES` in `web/src/lib/site-pages.ts`, `FamilyHead` on each page. Design and mockups: [menus-and-boards-design.md](menus-and-boards-design.md).

- **One subject, one door.** A family is one menu entry. Its pages are tabs, not more entries. Give a new page a family before giving it a
  place in the menu.
- **Same tabs, same place.** The tab row sits at the top of every page of the family, beside the family's name, with the current tab marked. One
  component for all families; don't restyle it per page. On a phone it scrolls sideways.
- **The same thing is listed in one place.** Other pages link to that list, filtered if needed. Don't draw it again.
- **One thing, one page.** A board, school or topic has one address; its history and records are chapters on it.
- **A list page opens on the list.** Title and tabs, then one row with search and filters, then content. No introduction and no empty promo box.
  The search filters as you type and lives in the address.
- **Key items keep a fixed place** (tiles: icon, name, latest headline with its date, next step). The rest follow by most recent activity, one or
  two lines each. Quiet ones fold, with a count. A long list people also come to browse (boards) opens in groups by subject, with "By latest" as a
  switch beside the filters.
- **A page about one member of a family** (a school, a board) follows §13: tabs, name and one line, figures, what is being decided beside what just
  happened, then questions as folded chapters. What rarely changes (why it exists, who set it up) goes last. On a phone, activity comes
  before the figures.
- **Say how fresh a line is.** A headline from an older meeting shows its own date. A date from a topic is a next step; only a posted agenda is
  a "Next meeting". A date not posted yet gets a dashed `DateLeaf` and the words "No agenda posted yet".
- **Menu panels** (Boards, Departments, Schools) look alike: key items, newest, pages. Everything in a panel is also on the page it opens.

## 17. A list with a map (added 2026-12-25)

For things that each sit somewhere in town (`/development`; pieces in `components/project-board.tsx`, `components/town-base.tsx`).

- **One number per thing**, the same in the list, on the map and in the dates. It is a key, not a rank. Solid = a date is set, outlined = none.
- **List left (7 of 12), map and dates right (5 of 12).** On a phone: list, map, dates, then figures, with links to jump at the top.
- **Rows that wait for a date are taller** (Last over Next, step bar). Rows without one put Last and Next side by side.
- **Pins never cover each other:** they move apart, with a line back to the lot. A place not known exactly gets a dashed pin and a note.
- **The map repeats the list, it doesn't replace it.** Every pin's link is also a row; a thing off the map is named under it.
- Draw the town with `TownStreets` / `RoadNames` on `getTownBase()` (`lib/assets.ts`), so every map looks the same.

## 18. Pictures (added 2026-12-26)

Design and review: [topic-pictures-design.md](topic-pictures-design.md). Pieces: `LeadPicture`, `PictureStrip`, `PictureThumb` (`components/topic-picture.tsx`).

- **Beside the words, never behind them.** The only thing on top of a picture is its kind.
- **Say what it is:** a rendering is marked "Drawing, not a photo". Always a caption, a credit, and a link to the page it came from.
- **One main picture per topic**, the same one in lists. A list with few pictures keeps its layout without them.
- 16:9, cropped to fill; much wider or upright ones are shown whole. Tap to enlarge.

## 19. Money pages (added 2026-12-26)

`/budget`, `/budget/why`, `/borrowing`, `/capital` and `/about` share one shape (§13): five figures, then an interactive card beside a decision or picture card,
then question-led chapters. Pieces: `components/money-pictures.tsx`, `components/home-share.tsx`, `components/capital-outlook.tsx`.

- **First screen answers "what does it mean for me?"**: `/budget` opens with the reader's own bill (`HomeShare`), `/capital` with the list heading to
  Town Meeting, `/budget/why` with the pieces of the rise, `/about` with one figure over time (`PickOne`).
- **A total and its parts:** one stacked bar in one blue ramp (`RAMP`), darkest first, with the list under it. **What added up to a change:** `Waterfall`.
  **Then and now:** `ThenNowBars`. **A few years side by side:** `YearsTable`. **This town among its neighbors:** `TownStrip`, a ring per town, ours solid.
- **Why a yearly payment changes:** one `Waterfall` per step, picked with `PickOne` tiles (`debt-rise.tsx`). What the source doesn't explain gets its own row
  ("Not itemized", "Everything else"), never spread over the others. A row names what the money buys and links to the vote and the topic.
- **Money nobody has approved is hatched** (`hatch` in `money-pictures.tsx`, `maybe` on a `Waterfall` row), approved money is solid, and the legend says "not approved".
  Choices that redraw a picture (`/borrowing`) keep one scale, so the bars move and the axis doesn't.
- **One scale per picture.** When rows have their own scale, say so above them.
- **Both modes have the same sections.** Year-by-year charts sit in a `Fold sub`: closed in Simple, open in Research. Sources, cites and notes
  on limits are Research only.
- **Each list lives on one page.** The others link to it.
- **Only add up like with like.** A year's total counts voted items when there are votes, never a recommendation and its vote together.
- **Chart labels stay readable on a phone:** give a phone the narrow `LineChart`, not the `wide` one. Labels in `StatStrip` stay under about 18 letters.
- `<OpenOnHash />` goes inside the part of the page that streams in, or links to an anchor stay at the top.
