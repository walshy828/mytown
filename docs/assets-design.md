# Town assets (discovery and /assets page)

Status: built 2026-12-14, page redone 2026-12-25 (last section). Question: what public information exists on the town's vehicles,
equipment and buildings, and how do we list them on an assets page?

## What we already hold

- **Capital plan evidence** (topic `capital-plan`, area `town-buildings`): FY28 requests by item (plow trucks, cruiser $77,252,
  body cameras, school roofs and sinks, library parking lot). These are *requests*, not an inventory.
- **Water CIP** (doc 315, p.27, "Service Fleet Vehicle Replacement"): named trucks with years (2010 utility dump and 2015
  pickup #39, 2006 cab and chassis, water truck with crane #33) and the year each is to be replaced. The best fleet list we have.
- **Annual reports** (2013-2025): each Town Meeting article that bought a vehicle (2024: $2.186M for a ladder truck, ambulance,
  trash trailer, sidewalk tractor; 2025 Art. 15: replaces a 2001 loader and a 2010 utility dump truck). Gives purchase year and cost.
- **Audited financial statements** (docs 203, 228, 234, 250; board `finance`): the capital assets note gives totals by category
  (land $22.1M, buildings $84.9M cost, machinery/equipment/vehicles $15.4M cost, accumulated depreciation, water fund separately).
  No item list. The FY24 note's heading says "June 30, 2023" while its balances roll forward to the FY24 total of $85.3M; check
  before quoting.
- **Not ingested**: the Fire apparatus page, police and DPW fleet lists, any insurance schedule, parcel data.

## Public sources found (not yet ingested)

| Source | What it gives | Effort |
|---|---|---|
| southboroughma.gov/317/Apparatus (fetched 2026-12-14) | Fire roster, 10 units with model year: Engine 23 (2017), Engine 22 (2021), Tower 21 (2010), Ambulance 28 (2018), Ambulance 29 (2014), Squad 24 (2014), Cars 20/26/27, Utility 1 (2023) | Small: `page_watch`-style adapter |
| Capital plan / CIPC packets, warrant articles | Replacement year, cost, funding source per vehicle | Cards already cover some; add an "asset" tag to cards |
| Audited statements, capital assets note | Category totals, depreciation lives (buildings 7-40 yrs, vehicles 5-10 yrs) | Small: parse the note once a year |
| MassGIS property tax parcels (statewide, by town, with assessor use code and owner) | Every town-owned parcel: land, buildings, acres, assessed value. Use codes for municipal property still to be confirmed with the Assessor | Medium: new adapter, geometry optional |
| List of 18 town-owned parcels (Cemetery Expansion Committee scored 18 town-owned parcels, meeting 103) | Starting list of land | Ask the committee or Town Administrator |
| Insurance statement of values (property carrier schedule) | The one document that lists every building and vehicle with a value | Not found online; public records request |
| Police fleet, DPW fleet roster | Cruisers and trucks by year and mileage | Not found online; public records request |

## Gaps

No published town-wide fixed asset register or fleet list turned up. Police and DPW rosters are not on the website as far as
this search showed (the department pages were not checked page by page). The financial statements prove the town keeps an
asset ledger for GASB 34; a records request for it (or the insurance schedule) is the fastest way to a full list.

## Page design (proposal)

`/assets`, under Reference or Money: tabs **Buildings**, **Land**, **Vehicles and equipment** (grouped by department), **Totals**.

- Table `assets`: id, kind (building | land | vehicle | equipment | infrastructure), name, department/board, address or parcel,
  year in service, replacement year (planned), cost or value, status (in service | requested | replaced), `source` (doc+page or
  meeting item), `by` (`ai` | `human` | `records_request`), notes. Humans' rows are never overwritten (as with `triage_by`).
- Each row cites its source like key numbers do. A row with no source does not ship.
- Age shown as a small bar against typical life (vehicles 5-10 yrs from the audit note's depreciation lives; fire apparatus
  longer, so label that as the town's own policy only if a document says so).
- Link each asset to its topic (public-safety-building, capital-plan) and to the CIPC request that would replace it.
- Seed order: Fire roster (10 units) -> DPW and water trucks from the Water CIP and warrant articles -> town-owned parcels and
  buildings from MassGIS -> police fleet and the rest from a records request.
- Follow `docs/visual-language.md`: `BodyIcon` per department, icon + word, no status color without a glyph.

## Built 2026-12-14

- `towns/southborough-ma/assets.yaml` (hand-kept, one cite per row) -> `python -m towndigest.assets` -> `web/content/assets/assets.json`
  -> `/assets` (Reference menu). Fields per asset: name or unit, year, what it is (make and model), notes.
- Gaps are data, not code: each department lists `expects` kinds; an expected kind with nothing listed shows a dashed
  "Not listed yet" box; `gaps:` entries add cited "what we do know" lines and "how to fill it" steps. A listed asset with no
  year or description shows a "needed" tag and counts in "details needed".
- To fill a gap: add rows under the department's `assets`, delete or trim its `gaps` entry, rebuild. Tests: `tests/test_assets.py`.
- Not built: item-level adapters (fire page watch, MassGIS parcels), purchase-year extraction from warrant articles, cost columns.

## Parks, fields and open land (2026-12-25)

The `parks` department lists every town park, field, school ground with town fields, conservation parcel, other vacant parcel
of an acre or more, and looked-after trail. Land fields: `acres`, `section` (parks | fields | school | conservation | open |
trails; the page folds one list per section, each line opening to its facts) and fact groups "Fields and features", "Use now",
"Upkeep and money", "History and work done", "Size and ownership". A department can carry its own `facts` (town-wide upkeep and
revenue). Land with a section needs `what` and, except trails, `acres`.

- Ownership is the assessor's (MassGIS parcels). The 2019 Open Space and Recreation Plan (document 270) gives use and features,
  but its "town" tables include parcels that belong to land trusts: don't list a parcel from the plan without checking the owner.
- Upkeep is published only town-wide (DPW grounds contract, conservation maintenance line), never by park.
- "Use now" lines are dated by hand: refresh them from meeting summaries, the budget and each Town Meeting.
- Not listed: cemeteries, sub-acre vacant lots except the ones the 2019 plan names, and land owned by others.

## The page redone (2026-12-25)

The page had grown to 171 rows in one long scroll (about 20,000 px on a desktop, 40,000 on a phone). It now follows the
Schools pages (docs/visual-language.md §13): first screen, one list, then short chapters.

- **First screen**: five figures (each a link to its chapter), the map, What's being decided (the soonest two topics in areas
  town-buildings and open-space), Pages that go deeper.
- **Map** (`components/asset-map.tsx`): the outline of every parcel the assessor lists under the town, over the street map the police page
  stores. Color = what it is for; the key filters; a picked place links to its row.
- **One list** (`components/asset-list.tsx`) for all four kinds. Each kind has its own columns and starting sort: buildings by size, land by acres,
  vehicles and equipment by year. Search reads the write-ups too and shows the line it matched. CSV download of what is showing.
- **Chapters answer, the list lists**: buildings by size and age, acres by use, model years, cost by department. Names link to the row.
- **What's missing**: a department by kind grid (dashed ring = missing or partial), a card per gap, and the town's parcels
  that no row explains. Editors also get every blank with a copy button.
- Known soft spot: the insurance schedule doesn't set the Water Department's trucks apart, so a few may be counted twice. The page says so.

Pages worth building next, in order:

1. **Water system**: tanks, pump stations, mains and the water fund. First fill the blanks (three sites lack a year or address).
2. Fleet replacement: only once the fire and DPW unit numbers are matched to the schedule; until then `/capital` covers it.

## Parks, fields and trails page (2026-12-25)

`/assets/parks` reads the same rows as `/assets`; nothing is stored twice. It answers: where can I go, what is there, what is changing, who looks after it.

- **What do you want to do?** Buttons from `offers`. Picking one lights those places on the map and filters the list (`?do=`).
- **Near a street** (`?near=`): straight-line miles from the middle of the street to the place's largest parcel. Nothing about the reader is stored or
  sent anywhere. Land with no stated use, and land with no public access, is left out of the nearest list.
- **Parking and access** facts come from the town's 2021 accessibility plan (document 241, pages 133-170) and are worded "In 2021". The plan is a list
  of things to fix, so say what was there then, and update a line when a repair is on record.
- Not on the map: state land and places with no matched parcel (listed under What's missing).
- Open: opening hours, what has been fixed since 2021, newer detail for the conservation land (the inventory is from 2019).

## Golf course page (2026-12-25)

`/assets/golf` was ten folds under six boxes. It now follows the same shape as `/assets` (docs/visual-language.md §13).

- **First screen**: five figures, the course hole by hole, the topic's next step, and who does what (play, runs, oversees, protects).
- **Course map**: pick a hole on the photo or in the length bars and the photo moves in, a ball runs tee to green, and the panel gives par, yards for the chosen
  tees, difficulty and what the record says was changed or is planned there. Numbers come from the club's printed scorecard; its artwork is not used. The lines were
  placed by eye from the card's map and come within 6% of the printed yards. No motion for readers who ask for less. The full scorecard is a fold under Who plays.
- **Photo**: a federal summer photo (NAIP, August 23, 2023, public domain), chosen over the state's 2025 one, which was taken before the leaves were out. The colors are
  enhanced and everything outside the parcel, plus a neighbor's house the line clips, is blurred; the caption says so. Nothing is added or moved: greens, fairways, 22 bunkers
  and 13 lone trees were traced from what the photo shows. The parcel outline is the assessor's.
- **Chapters**, in the order a resident would ask: who plays, where the money goes, what needs fixing, who runs it, what it cost, how we got it, what's missing.
  Each answers in a sentence or two, shows one or two pictures, and folds the tables. Simple hides sources, Research shows them.
- **Live**: the next step, the committee's latest headline and every golf article at Town Meeting. The rest is `golf.yaml`.
- The town's share is worked out from the contract's 12% / 20%. For 2024 that is about $112,400, which the warrant also reports; the committee's own table
  says $98,600. The difference is listed under What's missing.
