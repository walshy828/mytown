import { TOUR_HREF } from "@/lib/tour";
import type { IconName } from "@/lib/visual";

/**
 * The site's own pages: the menus (components/nav.tsx) and site search (lib/pages.ts) both read this list, so a page
 * added here is in the menu and can be searched. `names` are other words readers use for the page ("tax bill" for Money).
 * Schools, boards, departments and explainers are not listed: search takes them from their own data.
 */
export type SitePage = {
  href: string; label: string; note: string; icon: IconName; also?: string[]; names?: string[];
  /** What the page is called in its family's tab row, and shorter still on a phone, when `label` is too long there. */
  tab?: string; short?: string;
};

// The logo goes home, so Home isn't repeated in the desktop bar; the phone menu lists it.
// Top bar: Topics, Headlines and Calendar, then the Boards, Departments and Schools panels, then More (docs/menus-and-boards-design.md).
export const LINKS: SitePage[] = [
  { href: "/topics", label: "Topics", note: "Everything the town is working on, ranked", icon: "Tag", names: ["Issues"] },
  { href: "/headlines", label: "Headlines", note: "What happened at every board's meetings, newest first", also: ["/meetings/"], icon: "Newspaper",
    names: ["News", "Meeting summaries"] },
  { href: "/calendar", label: "Calendar", note: "Meetings, decisions and deadlines coming up", also: ["/decisions"], icon: "CalendarDays",
    names: ["Decisions", "Upcoming meetings", "Meeting schedule", "Deadlines"] },
];

/**
 * A family: pages about one subject behind one menu entry, with one row of tabs on each of them (components/family-tabs.tsx,
 * docs/visual-language.md §16). A new page about a subject here is a tab in its family, not a new menu entry. The first
 * page is the family's front door. The Schools tabs are the schools themselves, from schools.yaml.
 */
export type FamilyId = "boards" | "departments" | "schools" | "money" | "votes";
export type Family = { label: string; note: string; icon: IconName; pages: SitePage[] };
export const FAMILIES: Record<FamilyId, Family> = {
  boards: { label: "Boards", note: "Who decides, what they are working on and how to take part", icon: "Users", pages: [
    { href: "/boards", label: "Boards and committees", tab: "All boards", note: "Every board: its latest news, members and meetings", icon: "Users",
      names: ["Boards", "Committees", "Commissions", "Subcommittees", "Boards and who's who"] },
    { href: "/who-serves", label: "People and seats", short: "People", note: "Who serves, term ends and open seats", icon: "IdCard",
      names: ["Who serves", "Board members", "Committee members", "Open seats", "Vacancies", "Elected officials"] },
    { href: "/involved", label: "Take part", note: "Speak, vote, or apply for an open seat", icon: "Megaphone",
      names: ["Get involved", "Volunteer", "Public comment", "Open seats"] },
  ] },
  departments: { label: "Departments", note: "Police, fire, public works and the rest: the news, the cost and who runs each", icon: "Building", pages: [
    { href: "/departments", label: "Departments", tab: "All departments", note: "Every department: its latest news, budget and who runs it", icon: "Building",
      names: ["Town departments", "Government", "How the town runs", "Who decides", "Town offices", "Town services"] },
    { href: "/departments/staff", label: "Town staff", note: "Who works in each department, by job title", icon: "IdCard",
      names: ["Staff", "Employees", "Town employees", "Job titles", "Staff directory", "Who works for the town"] },
  ] },
  schools: { label: "Schools", note: "Students, staff, the school budget and plans", icon: "GraduationCap", pages: [
    { href: "/schools", label: "Schools", tab: "All schools", note: "Students, staff, the school budget and plans", icon: "GraduationCap",
      names: ["School", "School budget", "School enrollment", "Class sizes", "MCAS"] },
  ] },
  money: { label: "Money", note: "The budget, your tax bill and what the town buys and owns", icon: "Banknote", pages: [
    { href: "/budget", label: "Money", tab: "Budget and taxes", short: "Budget", note: "The budget, your tax bill and what's driving costs", icon: "Banknote",
      names: ["Budget", "Tax bill", "Taxes", "Property tax", "Tax rate", "Spending", "Free cash"] },
    { href: "/budget/why", label: "Why taxes rose", note: "Residents, students, staff and taxes over time, with the full research", icon: "Scale",
      names: ["Tax increase", "Headcount", "Staffing", "Town staff", "School staff", "Why are my taxes going up", "Inflation"] },
    { href: "/borrowing", label: "Borrowing", note: "What the town owes, what it has approved and what could come next", icon: "Landmark",
      names: ["Debt", "Loans", "Bonds", "Bond", "Debt payments", "Road loan", "Neary cost", "What will Neary cost me", "Debt exclusion"] },
    { href: "/capital", label: "Capital plan", note: "What the town bought and put off, year by year", icon: "Construction",
      names: ["Capital", "Capital requests", "Capital projects", "Capital budget"] },
    { href: "/about", label: "Town by the numbers", tab: "By the numbers", note: "Spending, taxes, savings, schools and people, year by year", icon: "TrendingUp",
      names: ["Population", "Demographics", "Town statistics", "Statistics"] },
    { href: "/assets", label: "Town assets", note: "Vehicles, equipment, buildings and land, and what's missing", icon: "Truck",
      names: ["Town vehicles", "Town buildings", "Town equipment", "Town land"] },
  ] },
  votes: { label: "Town votes", note: "Town Meeting and the ballot box since 2013", icon: "Vote", pages: [
    { href: "/town-meeting", label: "Town Meeting articles", tab: "Town Meeting", note: "Every article since 2013: recommendations and results", icon: "Landmark",
      names: ["Town Meeting", "Warrant", "Warrant articles", "Town Meeting votes", "Citizen petitions"] },
    { href: "/town-meeting/votes", label: "How the town votes", short: "How we vote", note: "Town Meeting beside what the boards advised", icon: "Scale",
      names: ["Town votes", "Voting record", "Against advice", "Spending approved", "Town Meeting history"] },
    { href: "/elections", label: "Town elections", tab: "Elections", note: "Ballot questions and who was elected since 2013", icon: "Vote",
      names: ["Elections", "Ballot questions", "Override", "Debt exclusion", "Election results"] },
  ] },
};

/** The More panel: a family by its id (shown with its pages as small links), or a page on its own. */
export const MORE_GROUPS: { heading: string; items: (FamilyId | SitePage)[] }[] = [
  { heading: "Money and projects", items: [
    "money",
    { href: "/development", label: "Development projects", note: "Housing and building proposals before the land-use boards", icon: "Building2",
      names: ["Housing projects", "Building projects", "Developments"] },
  ] },
  { heading: "Votes and terms", items: [
    "votes",
    { href: "/learn", label: "Learn the terms", note: "Levy, free cash, 40B and more", icon: "BookOpen", names: ["Glossary", "Definitions"] },
    { href: TOUR_HREF, label: "Take the tour", note: "What's on this site, in two minutes", icon: "Play",
      names: ["Tour", "Tutorial", "Walkthrough", "Getting started", "New here", "Help", "How to use this site"] },
  ] },
  { heading: "Records", items: [
    { href: "/history", label: "Town history", note: "Founding, families, turning points and the 300th anniversary", icon: "History",
      names: ["History", "Timeline", "300th anniversary", "Tricentennial", "Founding", "Burnett", "Old buildings", "Historical"] },
    { href: "/meetings", label: "Meeting archive", note: "Every meeting with its agenda, packet, minutes and video", icon: "Video",
      names: ["Meetings", "Minutes", "Agendas", "Meeting videos"] },
    { href: "/documents", label: "Documents", note: "Everything the town has posted", icon: "Files", names: ["Reports", "Town documents"] },
    { href: "/police", label: "Police activity", note: "Calls, stops and arrests from the daily logs, on a map", icon: "Siren",
      names: ["Police log", "Police logs", "Arrests", "Traffic stops", "Crime"] },
  ] },
];

/** Pages that no menu lists (another page links to them), for search only. */
export const OTHER_PAGES: SitePage[] = [
  { href: "/how-it-works", label: "How this site works", note: "Who it is not, where the records come from and what AI writes", icon: "CircleHelp",
    names: ["About this site", "Disclaimer", "Not affiliated with the town", "AI", "Privacy", "Contact"] },
  { href: "/borrowing/waiting", label: "What does waiting cost?", note: "Build now, or wait for state money or a better year? Try it with the Neary School and other projects", icon: "Hourglass",
    names: ["Cost of waiting", "Cost of delay", "Deferral", "Put off a project", "MSBA", "State aid for Neary", "Construction inflation", "Construction costs", "Neary state money"] },
  { href: "/assets/parks", label: "Parks, fields and trails", note: "Playgrounds, courts, ball fields, trails and conservation land: where they are and what is changing", icon: "Trees",
    names: ["Parks", "Playgrounds", "Playground", "Ball fields", "Soccer fields", "Tennis courts", "Pickleball", "Basketball court", "Hiking", "Walking trails", "Trails", "Conservation land", "Town forest", "Dog walking", "Open space", "Recreation"] },
  { href: "/assets/golf", label: "Town golf course", note: "The Southborough Golf Club: seasons, money, irrigation and the management contract", icon: "Flag",
    names: ["Golf course", "Golf club", "Southborough Golf Club", "Golf", "St. Mark's Golf Club"] },
];

/** Every page a menu leads to, families' pages included. */
export const MENU_PAGES: SitePage[] = [
  ...LINKS, ...Object.values(FAMILIES).flatMap((f) => f.pages),
  ...MORE_GROUPS.flatMap((g) => g.items.filter((i): i is SitePage => typeof i !== "string")),
];
