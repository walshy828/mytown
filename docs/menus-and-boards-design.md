# Menus, page families and the boards pages (design, 2026-12-24)

Status: **built 2026-12-24**: Menu 1, Boards page A, board page A, and the trimming in §6. **Changed 2026-12-26:** "How the town runs" left the Boards family; departments are their own family at `/departments` ([departments-design.md](departments-design.md)). The options as they were weighed, with real boards and headlines, are in
[mockups/boards-and-menus.html](mockups/boards-and-menus.html) (open in a browser; Desktop / Phone switch at the top right).
Follows the last menu review ([headlines-and-navigation-design.md](headlines-and-navigation-design.md) §1, 2026-12-17). The shared pattern is
[visual-language.md](visual-language.md) §16.

## 1. What's wrong today

The 2026-12-17 review got the top bar right and moved everything else into Reference. Since then Reference has grown to 17 entries
(18 with "Why taxes rose" on the `headcount-page` branch), and several are the same subject cut a different way.

| Page | Height, 1440x900 | Height, phone | What it repeats |
|---|---|---|---|
| `/boards` | 8.2 screens | 15 | 3 of 52 boards on the first screen, none on a phone |
| `/boards/planning-board` | 8.1 | 17 | Opens with the charge; latest votes and meetings are far down |
| `/government` | 11.1 | 28 | Lists the boards again as tiles, then again as annual-report cards |
| `/who-serves` | 14.9 | 35 | Lists every board twice: seat circles, then member cards that each board page also has |
| `/involved` | 6.3 | 15 | Lists the boards a fourth time, with last and next meeting |

- **Four pages list the boards.** Only `/boards` should.
- **A board can have two pages.** 24 bodies have both `/boards/<slug>` and an annual-report page at `/government/<id>`.
- **Town votes are already joined, but the menu doesn't say so.** Town Meeting articles, How the town votes and Town elections share one row
  of tabs (`RecordTabs`), yet take three menu entries.
- **The money pages have no shared tabs**, though Money, Capital plan, Town by the numbers and Town assets are one subject.

## 2. The idea: page families

Pages about one subject become a **family**: one menu entry, one row of tabs in the same place on every page of it. Schools and Town votes work
this way now. No page is lost and no address changes; there is just one door to each subject.

| Family | Tabs | In the menu |
|---|---|---|
| **Boards** | All boards · People and seats (`/who-serves`) · How the town runs (`/government`) · Take part (`/involved`) | Top bar |
| **Schools** | All schools · Finn · Woodward · Neary · Trottier · Algonquin (as now) | Top bar |
| **Money** | Budget and taxes · Why taxes rose (when merged) · Capital plan · By the numbers (`/about`) · Town assets | More |
| **Town votes** | Town Meeting · How the town votes · Elections (as now) | More |

On their own, in More: Development projects, Learn the terms, Meeting archive, Documents, Police activity. "Search everything" leaves the menu:
the search box is on every page.

## 3. The menu: two options

**Menu 1, Boards on top (recommended).** `Topics · Headlines · Calendar · Boards ▾ · Schools ▾ · More ▾`

- 17 Reference entries become 7. A family's tabs show as small links under its name, so every page is still one click from the menu.
- Boards opens a small panel: six key boards, five that just met, and the family's four pages. "All boards" goes to `/boards`. Schools opens the
  same kind of panel, so the two behave alike.
- It fits: the header has 115 px free at 1024 px wide and 169 px at 1280, Boards needs about 80, and "More" is shorter than "Reference".
- Phone: one list, families with their tabs as links underneath.

**Menu 2, by question.** `What's new ▾ · Who decides ▾ · Schools · Money ▾ · Town votes ▾ · Records ▾`

- Puts Money and Town votes on top and reads well to a newcomer.
- Topics, Headlines and Calendar, the pages people return to, each move one click further away. This is why it isn't the pick.

## 4. The boards page: three options

Two facts from the data shape this (2026-12-24):

- **"Recently active" alone doesn't narrow much.** 33 of 52 boards met in the last 30 days. And the Advisory Committee, which matters most before
  Town Meeting, last met October 6, so sorting only by date would bury it. Key boards need a fixed place.
- **"Next meeting" is almost always blank.** The site shows only posted meetings, and today 2 boards have one. Topic pages already hold dated next
  steps for 13 boards through February. Show those as the next step, never as a posted meeting.

| | A. Key tiles, then list (recommended) | B. List with preview | C. Columns by date |
|---|---|---|---|
| Boards on the first screen, 800 px tall (today 3) | 16 | 9, plus one in detail | 23 |
| On a phone (today 0) | 5 | 7 | 6, swiping sideways |
| Finding one board | Search box, or its fixed tile | Search box, or scan one list | Harder: boards change column |
| Seeing what's going on | Headline and next step per key board | One board at a time | Best |

**A in detail**

1. Title and family tabs, then one row: search box and filters (All, Met this week, Open seats, areas).
2. Six key boards: Select Board, Advisory, both school committees, Planning, Capital Planning. Icon, latest headline and its date, next step.
   The list is kept by hand (`key:` in the board file). Boards a reader follows come first.
3. Every board under what it looks after (added 2026-12-28, the default): eight groups drawn like the ones on `/departments`, key boards first in
   theirs, subcommittees under their board, and a line on what each is for. Based on the governance study's six policy areas, plus Money, Schools
   and regional bodies. The group is `area:` in the board file; titles and order are `AREAS` in `web/src/lib/boards.ts`. "Met this week" and "Open
   seats" keep the groups; a search or one area is a plain list.
   **By latest meeting** (`?by=latest`) is the other view: everyone else, two to a row, newest meeting first: "Also met in the last two weeks", "Earlier this fall", then "Quiet, or no meetings on
   record", folded.
4. When the newest meeting has no summary yet, the headline is from an older one and says its date.

Search filters as you type, on names, short names (ZBA, CPC) and the latest headline, and lives in the address (`?q=`). Elected / appointed / ad hoc
moves to People and seats. The empty "My boards" box goes; once a reader follows a board, what other boards said about it is a fold under the tiles.

## 5. One board's page: two options

**A, chapters like a school page (recommended).** Family tabs and a "Go to another board" picker, name and one line, five figures, then **What it is
working on** beside **Meetings**. Below, folded, each with its answer on the right:

| Chapter | Replaces |
|---|---|
| What does it decide? | What it does in practice, Latest votes, Major outcomes |
| What do other boards want from it? | Mentioned elsewhere, Works with |
| What has it brought to Town Meeting? | At Town Meeting |
| Who serves? | Who serves, members over time |
| Why does it exist? | Why it exists: first today, near the end here, because it rarely changes |
| Did it do what it said? | The separate annual-report page |

On a phone, what it is working on and its meetings come before the figures. Boards with few meetings show fewer figures and open on Why does it
exist. Questions the record doesn't answer stay near the top when there are any.

**B, facts at the side.** The charge, power and members stay in a side column while activity runs down the page. More of the "who are they" is visible,
but it looks unlike the school pages.

## 6. What each other page becomes

| Page | Keeps | Drops |
|---|---|---|
| People and seats | Figures, then every board's seats (key boards first, names written out) with one search by person or board that narrows them and shows the person's card, then people on 2+ boards (reordered 2026-12-26) | The member card for every board (it's on the board's page) |
| How the town runs | The who-decides-what chart, departments, promises kept | Board tiles and board annual-report cards; one link to All boards |
| Take part | How to speak, vote and apply; open seats; help wanted | The boards table |
| `/government/<id>` | Departments (police, fire, public works ...) | Pages for boards: they redirect to the board's page. A few names are both a department and a board (Library, Senior Center, Recreation, Assessors, Town Clerk, schools): those keep the department page, linked from the board |

## 7. Build order

Each step stands alone. None uses AI or changes the database.

1. **Menu and families.** `FAMILIES` in `lib/site-pages.ts`; one `TabRow` (`FamilyHead` / `FamilyBar`) replaces the copies in `SchoolTabs` and `RecordTabs`; menu
   panels; Money tabs. Site search reads the same list.
2. **All boards** (option A): one query for every board's latest headline, next posted meeting and next topic step; search and filters in the browser.
3. **One board** (option A): `BoardHead`, figures, the two cards (reusing `DecidingCard` and `DateLeaf`), chapters as folds. Old anchors
   (`#why`, `#practice`, `#outcomes`, `#mentioned`, `#works-with`, `#town-meeting`, `#meetings`, `#members`) keep working through `OpenOnHash`.
4. **Trim** People and seats, How the town runs and Take part; redirect the boards' annual-report pages.

Check each at 1440x900, 1280x720, 1024x768 and 375x812.

Two things to know: the `headcount-page` branch also edits `site-pages.ts`, so merge it before step 1; and the topic pages' next steps are written
on a schedule, so a step dated in the past must not show as "next".

## 8. Decided 2026-12-24

Menu 1, boards page A, one board A, and the six key boards as proposed (`key: 1..6` in the board's yaml, then `board_profiles --build`).
The questions were:

1. Menu 1 or 2.
2. Boards page A, B or C.
3. One board A or B.
4. The six key boards: is this the right list? The Board of Health and Zoning Board of Appeals are the closest left out.
