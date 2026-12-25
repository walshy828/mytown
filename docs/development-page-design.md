# Development projects page (/development)

Built 2026-12-25, replacing the first version (a paragraph and two columns of cards: two projects on a laptop screen, one on
a phone). How projects are found: [blind-spots-design.md](blind-spots-design.md). Look: [visual-language.md](visual-language.md) §17.

## The first screen answers three questions

1. **What is being proposed?** One numbered list. Projects with a date ahead come first, soonest first; then the ones with no date, by
   latest activity. Each row: title, size, Last, Next, and the step bar when a date is set.
2. **Where is it?** A map with the same numbers. Solid pin = a date is set, outlined = none. A dashed pin is approximate.
3. **When can I show up?** Every hearing and decision date ahead across all projects, by day.

Four figures run across the top on a desktop. On a phone the order is list, map, dates, figures, with links to jump, because
activity comes before figures (§16) and each row already carries its next date. Below: zoning and housing topics, and finished
reviews, both folded. Research adds what each project is, the boards, and how many meetings it has had.

Checked at 1440x900 (seven of eight projects in full, the map, and dates), 1280x720, 1024x768 and 375x812.

## Rules

- **"Last" needs a meeting behind it.** The step bar counts an undated step before the next dated one as done (`roadmapPath`). That is
  an assumption, so "Last" is the newest done step a meeting record shows (`lastOnRecord`, `web/src/lib/decision-path.ts`), here and site-wide.
- **"Next" is the first dated step ahead**, even when an undated one comes before it.
- **Homes planned** adds up the homes in open projects' key numbers, permitted ones included. It is not a forecast.
- Pointing at a row lights its pin, lot and dates, in CSS only (`PairStyles`).

## Where projects are

`towns/<slug>/project_places.yaml` (hand-kept) → `cd worker && .venv/bin/python -m towndigest.project_places` →
`web/content/development/places.json`. Give the assessor's lot as the agenda prints it, never a lookup by street address: MassGIS has a
"0 Southville Road" on Map 3, and the 60 apartments are on Map 5, Lot 8. With no lot on record, name the street `corner`. A project
not in the file still shows in the list; the map says which numbers are missing.
