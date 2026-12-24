import type { IconName } from "@/lib/visual";

/**
 * The site's own pages: the menus (components/nav.tsx) and site search (lib/pages.ts) both read this list, so a page
 * added here is in the menu and can be searched. `names` are other words readers use for the page ("tax bill" for Money).
 * Schools, boards, departments and explainers are not listed: search takes them from their own data.
 */
export type SitePage = { href: string; label: string; note: string; icon: IconName; also?: string[]; names?: string[] };

// The logo goes home, so Home isn't repeated in the desktop bar; the phone menu lists it.
// The main questions get the top bar (docs/headlines-and-navigation-design.md): the big issues (Topics), what happened
// (Headlines), what's coming (Calendar) and Schools. Everything else sits in Reference.
export const LINKS: SitePage[] = [
  { href: "/topics", label: "Topics", note: "Everything the town is working on, ranked", icon: "Tag", names: ["Issues"] },
  { href: "/headlines", label: "Headlines", note: "What happened at every board's meetings, newest first", also: ["/meetings/"], icon: "Newspaper",
    names: ["News", "Meeting summaries"] },
  { href: "/calendar", label: "Calendar", note: "Meetings, decisions and deadlines coming up", also: ["/decisions"], icon: "CalendarDays",
    names: ["Decisions", "Upcoming meetings", "Meeting schedule", "Deadlines"] },
  { href: "/schools", label: "Schools", note: "Students, staff, the school budget and plans", icon: "GraduationCap",
    names: ["School", "School budget", "School enrollment", "Class sizes", "MCAS"] },
];

export const REFERENCE_GROUPS: { heading: string; items: SitePage[] }[] = [
  { heading: "Money and plans", items: [
    { href: "/budget", label: "Money", note: "The budget, your tax bill and what's driving costs", icon: "Banknote",
      names: ["Budget", "Tax bill", "Taxes", "Property tax", "Tax rate", "Spending", "Free cash", "Debt"] },
    { href: "/budget/why", label: "Why taxes rose", note: "Residents, students, staff and taxes over time, with the full research", icon: "Scale",
      names: ["Tax increase", "Headcount", "Staffing", "Town staff", "School staff", "Why are my taxes going up", "Inflation"] },
    { href: "/capital", label: "Capital plan", note: "What the town bought and put off, year by year", icon: "Construction",
      names: ["Capital", "Capital requests", "Capital projects", "Capital budget"] },
    { href: "/about", label: "Town by the numbers", note: "Spending, taxes, savings, schools and people, year by year", icon: "TrendingUp",
      names: ["Population", "Demographics", "Town statistics", "Statistics"] },
    { href: "/assets", label: "Town assets", note: "Vehicles, equipment, buildings and land, and what's missing", icon: "Truck",
      names: ["Town vehicles", "Town buildings", "Town equipment", "Town land"] },
  ] },
  { heading: "Government", items: [
    { href: "/government", label: "Boards and who's who", note: "How the town is run and who decides what", icon: "Landmark",
      names: ["Government", "Departments", "Town departments", "Who decides"] },
    { href: "/boards", label: "Boards and committees", note: "Every board: its charge, members, meetings and what it has done", icon: "Users",
      names: ["Boards", "Committees", "Commissions", "Subcommittees"] },
    { href: "/who-serves", label: "Who serves", note: "Board members, term ends and open seats", icon: "IdCard",
      names: ["Board members", "Committee members", "Open seats", "Vacancies"] },
    { href: "/involved", label: "Get involved", note: "Open seats, public comment and ways to help", icon: "Megaphone",
      names: ["Volunteer", "Public comment", "Open seats"] },
    { href: "/learn", label: "Learn the terms", note: "Levy, free cash, 40B and more", icon: "BookOpen", names: ["Glossary", "Definitions"] },
  ] },
  { heading: "Records", items: [
    { href: "/town-meeting", label: "Town Meeting articles", note: "Every article since 2013: recommendations and results", icon: "Vote",
      names: ["Town Meeting", "Warrant", "Warrant articles", "Town Meeting votes", "Citizen petitions"] },
    { href: "/town-meeting/votes", label: "How the town votes", note: "Town Meeting beside what the boards advised", icon: "Scale",
      names: ["Voting record", "Against advice", "Spending approved", "Town Meeting history"] },
    { href: "/elections", label: "Town elections", note: "Ballot questions and who was elected since 2013", icon: "Vote",
      names: ["Elections", "Ballot questions", "Override", "Debt exclusion", "Election results"] },
    { href: "/meetings", label: "Meeting archive", note: "Every meeting with its agenda, packet, minutes and video", icon: "Video",
      names: ["Meetings", "Minutes", "Agendas", "Meeting videos"] },
    { href: "/documents", label: "Documents", note: "Everything the town has posted", icon: "Files", names: ["Reports", "Town documents"] },
    { href: "/police", label: "Police activity", note: "Calls, stops and arrests from the daily logs, on a map", icon: "Siren",
      names: ["Police log", "Police logs", "Arrests", "Traffic stops", "Crime"] },
    { href: "/development", label: "Development projects", note: "Housing and building proposals before the land-use boards", icon: "Building2",
      names: ["Housing projects", "Building projects", "Developments"] },
    { href: "/search", label: "Search everything", note: "Pages, boards, topics, meetings and documents", icon: "SearchCheck" },
  ] },
];

/** Pages that no menu lists (another page links to them), for search only. */
export const OTHER_PAGES: SitePage[] = [
  { href: "/assets/golf", label: "Town golf course", note: "The Southborough Golf Club: seasons, money, irrigation and the management contract", icon: "Flag",
    names: ["Golf course", "Golf club", "Southborough Golf Club", "Golf", "St. Mark's Golf Club"] },
];
