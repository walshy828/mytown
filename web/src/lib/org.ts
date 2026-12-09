/**
 * The "Who decides what" chart on /government: which departments and boards sit where, with one line on what each
 * does. Each tile names a department history id (`history`, /government/<id>) and/or a board slug (`board`,
 * its meetings); the page links to whichever exists. Icons come from the slug (lib/visual.ts).
 */
export type OrgTile = { name: string; history?: string; board?: string; what: string };
export type OrgGroup = { area: string; title: string; tiles: OrgTile[] };

export const DEPARTMENTS: OrgTile[] = [
  { name: "Police", history: "police", what: "Patrol, emergency response and investigations." },
  { name: "Fire", history: "fire", what: "Fire, rescue and emergency medical response." },
  { name: "Public Works", history: "public-works", what: "Roads, snow, water, trees, parks and the transfer station." },
  { name: "Facilities", history: "facilities-management", what: "Upkeep of the town's buildings." },
  { name: "Library", history: "library", board: "library-board-of-trustees", what: "Books, programs and the library building, overseen by elected trustees." },
  { name: "Senior Center", history: "council-on-aging", board: "council-on-aging", what: "Programs and services for older residents (Council on Aging)." },
  { name: "Youth & Family Services", history: "youth-and-family-services", what: "Counseling and support for young people and families." },
  { name: "Recreation", history: "recreation-commission", board: "recreation-commission", what: "Sports, camps and community programs." },
  { name: "Building Department", history: "building-department", what: "Building permits and inspections." },
  { name: "Town Clerk", history: "town-clerk", what: "Elections, voter records, licenses and town records." },
  { name: "Treasurer / Collector", history: "treasurer-collector", what: "Collects taxes and bills; manages cash and borrowing." },
  { name: "Assessors", history: "assessors", board: "board-of-assessors", what: "Values property for the tax bill." },
  { name: "Technology", history: "technology-department", what: "The town's computers, network and systems." },
  { name: "Veterans' Services", history: "veterans-services", what: "Benefits and help for veterans and their families." },
  { name: "Emergency Management", history: "emergency-management", what: "Plans for storms and other emergencies." },
];

export const FINANCE: OrgTile[] = [
  { name: "Advisory Committee", board: "advisory", what: "Reviews every Town Meeting article, especially spending, and recommends how to vote." },
  { name: "Capital Improvement & Planning", board: "cipc", what: "Reviews the multi-year plan for buildings, vehicles and equipment." },
];

export const BOARDS: OrgGroup[] = [
  { area: "schools", title: "Schools", tiles: [
    { name: "Southborough School Committee", history: "schools", board: "school-committee", what: "Oversees the K–8 schools: budget, policies and the superintendent." },
    { name: "Regional School Committee", board: "regional-school-committee", what: "Oversees Algonquin Regional High School, with Northborough." },
    { name: "Elementary School Building Committee", board: "esbc", what: "Plans the elementary school building project." },
  ] },
  { area: "development", title: "Land use and housing", tiles: [
    { name: "Planning Board", history: "planning-board", board: "planning-board", what: "Subdivisions, site plans and proposed zoning changes." },
    { name: "Zoning Board of Appeals", history: "zoning-board-of-appeals", board: "zba", what: "Variances, special permits and 40B comprehensive permits." },
    { name: "Affordable Housing Trust", board: "affordable-housing-trust", what: "Funds and creates affordable housing." },
    { name: "Housing Authority", board: "housing-authority", what: "Runs the town's public housing." },
    { name: "Economic Development Committee", history: "economic-development-committee", what: "Supports local business and development." },
  ] },
  { area: "open-space", title: "Open space and preservation", tiles: [
    { name: "Conservation Commission", history: "conservation-commission", board: "conservation", what: "Protects wetlands and manages conservation land." },
    { name: "Community Preservation Committee", history: "community-preservation-committee", board: "community-preservation-committee", what: "Recommends how to spend Community Preservation Act money." },
    { name: "Open Space Preservation Commission", history: "open-space-preservation-commission", board: "open-space-preservation-commission", what: "Plans for preserving open land." },
    { name: "Trails Committee", history: "trails-committee", board: "trails-committee", what: "Builds and looks after the town's trails." },
    { name: "Stewardship Committee", history: "stewardship-committee", board: "stewardship-committee", what: "Cares for town-owned conservation land." },
  ] },
  { area: "community", title: "Health and community", tiles: [
    { name: "Board of Health", history: "board-of-health", board: "board-of-health", what: "Public health, septic systems and food permits." },
    { name: "Historical Commission", history: "historical-commission", board: "historical-commission", what: "Preserves historic buildings, places and records." },
    { name: "Cultural Arts Council", history: "cultural-arts-council", board: "cultural-arts-council", what: "Grants for local arts and culture." },
    { name: "Youth Commission", history: "youth-commission", board: "youth-commission", what: "Youth programs and a voice for young people." },
  ] },
];
