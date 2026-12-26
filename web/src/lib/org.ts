/**
 * The town's departments: what each does, and where its budget lines, topics, meeting news, capital asks and assets are
 * found (lib/departments.ts puts them together). `id` is the page (/departments/<id>) and, for all but the Town
 * Administrator, the department's name in the annual reports. These keep a page of their own even where a board oversees
 * them (`isDepartment`, lib/boards.ts). next.config.ts reads this file too, so it imports types only.
 */
import type { IconName } from "./visual";

export type DeptGroup = "safety" | "works" | "people" | "offices";
export const DEPT_GROUPS: { id: DeptGroup; title: string }[] = [
  { id: "safety", title: "Safety" }, { id: "works", title: "Roads, water and buildings" },
  { id: "people", title: "People and community" }, { id: "offices", title: "Town offices" },
];

export type Department = {
  id: string; name: string; group: DeptGroup;
  /** A few words for menus and tiles. */ what: string;
  /** What it is for, in a sentence or two at the top of its page. Hand-written from its annual reports. */ about: string;
  /** Its lines in the town budget. Each inner list is one line under the names it has had over the years; lines are added up. */
  budget: string[][];
  /** What its budget line leaves out, or covers besides. */ budgetNote?: string;
  /** The unit on the staff list whose first job is the head of the department; none when the list doesn't settle who that is. */ head?: string;
  /** Units on the staff list that have no page of their own (the rest name this page in staff.yaml). */ units?: string[];
  /** Topics it works on. Their meeting items count as its news, unless `titlesOnly`. */ topics?: string[];
  titlesOnly?: boolean;
  /** Its name in the titles of meeting items, and titles that match but are about something else. */ match: string; skip?: string;
  /** Its names in the capital ledger, and its ids on the assets page. */ capital?: string[]; assets?: string[];
  /** The category it posts under on the town's news page. */ posts?: string;
  /** Pages of this site about its work. */ links?: { href: string; label: string; icon: IconName }[];
  /** The counts from its annual reports that say how busy it is, for the top of its page (labels in history.json). */ figures?: string[];
  /** The same, read off a report by hand where the yearly series has stopped. Checked on the cited page. */ counts?: { icon: IconName; label: string; value: string; note: string }[];
};

export const DEPARTMENTS: Department[] = [
  { id: "police", name: "Police", group: "safety", what: "Patrol, emergency response and investigations",
    about: "Patrols the town, answers emergency calls and investigates crimes.",
    budget: [["police-department"]], budgetNote: "Dispatch has its own budget line and isn't in this figure.", head: "Police",
    topics: ["police-staffing", "police-body-cameras", "police-drone-program", "regional-dispatch"], match: "\\bpolice\\b|\\bdispatch", skip: "drone show|tenant", figures: ["Dispatch log entries", "In-custody arrests"],
    capital: ["Police", "Fire/Police", "Police and Fire"], assets: ["police"],
    links: [{ href: "/police", label: "Calls, stops and arrests on a map", icon: "MapPin" }] },
  { id: "fire", name: "Fire", group: "safety", what: "Fire, rescue and ambulance",
    about: "Fights fires, runs the town's ambulances and inspects buildings for fire safety. Most of its calls are medical.",
    budget: [["fire-department"]], head: "Fire", topics: ["regional-fire-services"],
    match: "\\bfire (dep|chief|truck|engine|hose|station|prevention)|firefighter|ambulance|\\band fire\\b", skip: "bonfire|memorial day", counts: [{ icon: "HeartPulse", label: "Medical calls", value: "1,028", note: "in 2025" }],
    capital: ["Fire", "Fire/Police", "Police and Fire"], assets: ["fire"] },
  { id: "emergency-management", name: "Emergency Management", group: "safety", what: "Plans for storms and other emergencies",
    about: "Plans for storms, long power outages and other emergencies. It is a small budget line, and its annual reports say little.",
    budget: [["emergency-management", "civil-defense"]], match: "emergency (management|preparedness|plan)|\\bshelter\\b" },
  { id: "animal-control", name: "Animal Control", group: "safety", what: "Loose dogs, bites and barn inspections",
    about: "Handles loose dogs, bites and animal complaints, and inspects barns and kennels.",
    budget: [["animal-control-officer"]], match: "animal control|\\bdogs?\\b|\\bkennel", skip: "dog park" },

  { id: "public-works", name: "Public Works", group: "works", what: "Roads, snow, water, trees and the transfer station",
    about: "Paves and plows the roads, delivers drinking water, and looks after drains, trees, fields, the transfer station and the cemetery.",
    budget: [["dpw", "dpw-highway-cemetery-tree"]], budgetNote: "Water is separate: users pay for it through their water bills.", head: "Public Works",
    topics: ["water-system", "sidewalks-and-roads", "stormwater", "transfer-station", "trash-disposal-contract", "scenic-roads-and-trees", "atwood-water-tower", "cemetery-expansion", "route-9-wastewater", "parkerville-road-landfill"],
    skip: "historic signs", match: "public works|\\bdpw\\b|snow (and|removal|plow)|culvert|water main|pavement|\\bpaving\\b",
    figures: ["Refuse hauled to Wheelabrator (incinerator)"], capital: ["DPW", "Water"], assets: ["public-works", "water"], posts: "Public Works" },
  { id: "facilities-management", name: "Facilities", group: "works", what: "Upkeep of the town's buildings",
    about: "Repairs and upgrades the town's buildings, from the Town House and Library to the public safety complex.",
    budget: [["facilities-department", "public-bldgs-and-property-maint"]], head: "Facilities", topics: ["ada-transition-plan"],
    match: "\\bfacilities (director|department|manager|pickup)|^facilities\\b|cordaville hall|town house (roof|repair|renovation)", skip: "rental|school",
    capital: ["Facilities"], assets: ["facilities"] },
  { id: "building-department", name: "Building Department", group: "works", what: "Building permits and inspections",
    about: "Issues building, electrical, plumbing and gas permits, inspects the work and enforces the zoning code.",
    budget: [["building-department"]], head: "Building Department", match: "building (department|commissioner|inspector)|building permit", figures: ["Total permits issued"] },

  { id: "library", name: "Library", group: "people", what: "Books, programs and the library building",
    about: "Lends books and other materials, offers computers and Wi-Fi, and runs programs for all ages. Elected trustees oversee it.",
    budget: [["library"]], head: "Library", topics: ["library-operations", "library-building"], match: "\\blibrary\\b", figures: ["Residents with library cards"],
    capital: ["Library"] },
  { id: "council-on-aging", name: "Senior Center", group: "people", what: "Programs, meals and help for older residents",
    about: "Runs classes, trips, meals and caregiver support for older residents. The Council on Aging advises it.",
    budget: [["senior-center-coa", "senior-center", "council-on-aging"]], head: "Senior Center", topics: ["senior-tax-relief"], titlesOnly: true, match: "senior center|council on aging", skip: "drone show" },
  { id: "youth-and-family-services", name: "Youth & Family Services", group: "people", what: "Counseling and help for young people and families",
    about: "Offers short-term counseling, mental health referrals and prevention programs, and helps families with fuel, camp and holiday needs.",
    budget: [["youth-commission"]], head: "Youth & Family Services", topics: ["youth-and-family-services", "substance-misuse-prevention"],
    match: "youth (and|&) family|youth services", counts: [{ icon: "HeartHandshake", label: "Given mental health support", value: "119 people", note: "in 791 appointments, 2025" }], posts: "Youth and Family Services" },
  { id: "recreation-commission", name: "Recreation", group: "people", what: "Sports, camps, events and field permits",
    about: "Runs sports, camps, concerts and town events, and schedules the fields and gyms. An appointed commission advises it.",
    budget: [["recreation"]], budgetNote: "Programs run through a separate revolving fund, which isn't in this figure.", head: "Recreation",
    topics: ["recreation-fields", "fayville-park-improvements"], match: "\\brecreation\\b", figures: ["Recreation Department registrations", "Field and gym use permits issued"],
    capital: ["Recreation"], assets: ["parks"], links: [{ href: "/assets/parks", label: "Parks, fields and trails", icon: "Trees" }] },
  { id: "veterans-services", name: "Veterans' Services", group: "people", what: "Benefits and help for veterans",
    about: "Helps veterans, their dependents and survivors apply for federal, state and local benefits.",
    budget: [["veterans-services"]], head: "Veterans' Services", match: "\\bveterans'? (services|agent|benefits|officer)", figures: ["Federal veterans benefit claims processed", "Rides provided to veterans for appointments"] },

  { id: "town-administrator", name: "Town Administrator", group: "offices", what: "Runs the town day to day",
    about: "Hired by the Select Board to run the town day to day: oversees the departments, builds the budget and carries out the Board's decisions.",
    budget: [["selectboard", "board-of-selectmen"]], budgetNote: "This is the budget's Select Board line, which pays for the Town Administrator's office.",
    head: "Town Administrator", units: ["Town Administrator"], titlesOnly: true,
    topics: ["fy28-town-budget", "personnel-and-pay", "financial-policies", "budget-process-policy", "governance-study", "vision-2032-strategic-plan"],
    match: "town administrator", skip: "members' reports" },
  { id: "town-clerk", name: "Town Clerk", group: "offices", what: "Elections, voter records and town records",
    about: "Runs elections, keeps the voter rolls and the town's official records, and records Town Meeting's votes.",
    budget: [["town-clerk"], ["elected-clerk"]], match: "town clerk|clerk article|election workers|early voting", figures: ["Registered voters", "Annual town election turnout"],
    links: [{ href: "/elections", label: "Town elections", icon: "Vote" }, { href: "/town-meeting", label: "Town Meeting articles", icon: "Landmark" }] },
  { id: "treasurer-collector", name: "Treasurer / Collector", group: "offices", what: "Tax bills, cash and borrowing",
    about: "Bills and collects property tax, excise and water charges, and manages the town's cash, borrowing and payroll.",
    budget: [["treasurer-collector"]], head: "Treasurer / Collector", topics: ["tax-payment-plans"],
    match: "treasurer.?\\/?.?collector|tax collector|finance director|tax title", links: [{ href: "/budget", label: "The town's money and your tax bill", icon: "Banknote" }] },
  { id: "assessors", name: "Assessors", group: "offices", what: "Values property for the tax bill",
    about: "Sets the value of every property each year, which decides how the tax levy is shared, and handles exemptions and abatements.",
    budget: [["assessors"]], head: "Assessors", topics: ["property-assessing", "tax-rate-and-classification", "senior-tax-relief"],
    match: "\\bassessors?\\b|revaluation|cyclical inspection", figures: ["Average single-family home assessment", "Property tax rate per $1,000 of assessed value"], capital: ["Board of Assessors"],
    links: [{ href: "/budget", label: "How your tax bill is set", icon: "Banknote" }] },
  { id: "technology-department", name: "Technology", group: "offices", what: "The town's computers and network",
    about: "Runs the town's computers, network, phones and cybersecurity.",
    budget: [["information-technology", "management-information-sys"]], head: "Technology", topics: ["municipal-technology"],
    match: "\\b(it|technology) (director|department|budget)|cybersecurity|phone system", capital: ["Technology"] },
];

/** Offices that do a board's work: the board's page tells their story. */
export const BOARD_OFFICES: { name: string; board: string; budget: string[][] }[] = [
  { name: "Planning", board: "planning-board", budget: [["planning-board"]] },
  { name: "Health", board: "board-of-health", budget: [["board-of-health"]] },
  { name: "Conservation", board: "conservation", budget: [["conservation-commission"]] },
  { name: "Zoning", board: "zba", budget: [["zoning-board-of-appeals", "zoning-board", "board-of-appeals"]] },
];
