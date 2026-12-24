/**
 * The "Who decides what" chart on /government: the departments, with one line on what each does and its
 * annual-report id (`history`, /government/<id>). These names keep a department page even where a board oversees them
 * (`isDepartment`, lib/boards.ts); every other annual-report name is written up on its board's page. next.config.ts reads this too.
 */
export type OrgTile = { name: string; history: string; what: string };

export const DEPARTMENTS: OrgTile[] = [
  { name: "Police", history: "police", what: "Patrol, emergency response and investigations." },
  { name: "Fire", history: "fire", what: "Fire, rescue and emergency medical response." },
  { name: "Public Works", history: "public-works", what: "Roads, snow, water, trees, parks and the transfer station." },
  { name: "Facilities", history: "facilities-management", what: "Upkeep of the town's buildings." },
  { name: "Library", history: "library", what: "Books, programs and the library building, overseen by elected trustees." },
  { name: "Senior Center", history: "council-on-aging", what: "Programs and services for older residents (Council on Aging)." },
  { name: "Youth & Family Services", history: "youth-and-family-services", what: "Counseling and support for young people and families." },
  { name: "Recreation", history: "recreation-commission", what: "Sports, camps and community programs." },
  { name: "Building Department", history: "building-department", what: "Building permits and inspections." },
  { name: "Town Clerk", history: "town-clerk", what: "Elections, voter records, licenses and town records." },
  { name: "Treasurer / Collector", history: "treasurer-collector", what: "Collects taxes and bills; manages cash and borrowing." },
  { name: "Assessors", history: "assessors", what: "Values property for the tax bill." },
  { name: "Technology", history: "technology-department", what: "The town's computers, network and systems." },
  { name: "Veterans' Services", history: "veterans-services", what: "Benefits and help for veterans and their families." },
  { name: "Emergency Management", history: "emergency-management", what: "Plans for storms and other emergencies." },
];
