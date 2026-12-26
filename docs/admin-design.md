# Admin: navigation, review flows and lists

Built 2026-12-22. Code: `web/src/app/admin/`, `web/src/lib/admin-nav.ts`, `web/src/lib/admin-attention.ts`.

## 1. One map of the pages

`ADMIN_NAV` in `lib/admin-nav.ts` is the only list of admin pages. The sidebar, the phone menu and quick find all read it. A new
page needs an entry there (group, icon, one line, other words people use) and an `AdminHeader` at the top.

| Group | Pages |
|---|---|
| (top) | Overview |
| Editing | Review queue, Topics, Topic areas, Under the radar, Transcripts, Corrections |
| Sources | All sources, Document catalog, YouTube, Budget data |
| Processing | Pipeline, What's behind, Refresh plan, AI work and tokens |
| Runs | Start a run, Run history, Schedule |
| Site | Settings |

- **Desktop (1024 px up):** a sidebar that stays put; the page uses the full width (`[data-admin-shell]` in `globals.css`).
- **Phone and tablet:** a bar under the site header with the page's name; tapping it opens the same list as a drawer.
- **Quick find (⌘K, Ctrl K, or "Find in admin"):** pages, topics, sources, and a run by its number (`quick-find.tsx`, `find-action.ts`).
  `/` stays the public site search.

## 2. The Overview is an inbox

Three lists, by who has to act (`Task.who` in `lib/admin-attention.ts`):

1. **Waiting for you** (`getYourTasks`): decisions and repairs only an editor can make. Each has one button that opens the first
   item, not the list. Only the first button is solid.
2. **To hand off:** work for Claude Code or the Mac, with the prompt to copy.
3. **Already handled** (folded): pauses and queues the worker deals with itself.

The numbers in the sidebar come from `getYourTasks` too, so they always agree with the Overview. A number means "waits for you"
and nothing else. Add a new kind of admin work there, not as a banner on its page.

## 3. Review flows

The Document catalog page's "Check what the AI decided" list (titles sorted by API) is not in the chain: its answers are already in use.

Decide, the next item opens, and at the end the next queue is offered. A queue marked `flow: true` joins the chain:

Review queue → Transcripts → Corrections → Topic areas → Overview (empty ones are skipped).

- Every step shows where you are ("Item 3 of 39"), the evidence, and the decision buttons in a footer that stays on screen.
  Skipping is always possible and never decides anything.
- When a queue is empty its page shows `NextUp` (`next-up.tsx`): it's clear, what was just done, and the next queue's button.
- Addresses open the exact step: `/admin/topics/review?item=ID`, `/admin/transcripts/review?file=`, `/admin/topics/grouping?step=1`.
  The older `/admin/topics?review=ID` still redirects.

## 4. Lists

Anything that can grow uses `FilterList` (`components/filter-list.tsx`): search, filter chips with counts, menus where there are
more than about five choices, and pages of 25 with "1–25 of 174". Rules: docs/visual-language.md §12. Run history pages on the
server instead (`getRunHistory` / `countRuns`), because it grows without limit.
