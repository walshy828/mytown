# Town assets (discovery and /assets page)

Status: research done 2026-12-14, nothing built. Question: what public information exists on the town's vehicles,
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
