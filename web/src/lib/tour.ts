import type { IconName } from "@/lib/visual";

/**
 * The walkthrough for new readers (components/tour.tsx, docs/tour-design.md): the stops, in order. Each one opens a real
 * page and points at the first visible element marked `data-tour="<target>"` there. No counts or dates in the words: the
 * page behind shows today's. worker/tests/test_tour.py checks that every page and mark exists.
 */
export type TourStop = {
  target: string;
  /** A page address; "top-topic" is the page of the topic ranked first today (GET /api/tour). */
  page: string;
  icon: IconName;
  /** The name on the tag that sits on the brackets, and in the list of stops. */
  label: string;
  title: string; text: string;
  /** Added where the top bar is folded into the Menu button (phones and tablets). */
  small?: string;
  /** How to get back here later. */
  where: string;
};

export const TOP_TOPIC = "top-topic";

export const TOUR: TourStop[] = [
  { target: "five", page: "/", icon: "TrendingUp", label: "The Southborough Five", title: "Start with the five biggest issues",
    text: "These topics are taking the most of the town's time and money right now. Each one shows the last thing that happened, what comes next and how far along it is.",
    where: "Home. The full list is under Topics" },
  { target: "topic", page: TOP_TOPIC, icon: "Tag", label: "Where a topic stands", title: "Every topic has its whole story",
    text: "Open a topic to see where the decision stands. Below that: the latest news, who wants what, how it got here and what it costs.",
    where: "Pick any topic's name" },
  { target: "headlines", page: "/headlines", icon: "Newspaper", label: "Headlines", title: "Catch up without watching the meeting",
    text: "Board meetings, told as short stories: what was decided, how the vote went and the money involved. Open one for the full summary.",
    where: "Headlines" },
  { target: "calendar", page: "/calendar", icon: "CalendarDays", label: "Calendar", title: "See what's coming before it's decided",
    text: "A dot is a meeting. A ring is a decision or deadline. Pick a day to see which board it is and what it's about.",
    where: "Calendar" },
  { target: "boards", page: "/boards", icon: "Users", label: "Boards", title: "Find out who decides",
    text: "Every board and committee has a page: what it's working on, who sits on it, what it has done and when it meets. You can also find open seats to apply for.",
    where: "Boards" },
  { target: "schools", page: "/schools", icon: "GraduationCap", label: "Schools", title: "Keep up with your school",
    text: "Pick a school for this week's news from its newsletter. The rest of the page covers class sizes, the school budget, results and buildings.",
    where: "Schools" },
  { target: "money", page: "/budget", icon: "Banknote", label: "Money", title: "Follow your tax dollars",
    text: "It starts with the average home's tax bill, then shows where the town's money comes from, where it goes and what is pushing costs up.",
    where: "More, then Money" },
  { target: "votes", page: "/town-meeting", icon: "Vote", label: "Town Meeting", title: "Look up any Town Meeting vote",
    text: "Each square is one article: green passed, red failed, grey was set aside. Pick a meeting to see what each article asked, what the boards advised and the result.",
    where: "More, then Town votes" },
  { target: "assets", page: "/assets", icon: "Truck", label: "Town assets", title: "See what the town owns",
    text: "Buildings, parks, conservation land, trucks and equipment. Pick a place on the map to see what it is. Parks and the golf course have their own pages.",
    where: "More, then Money, then Town assets" },
  { target: "search", page: "/", icon: "Search", label: "Search and detail", title: "Search, and choose how deep to go",
    text: "Search covers pages, topics, meetings and documents. Simple gives you the main points. Research adds every source and score.",
    small: "On this screen, the Simple and Research switch is in the Menu.",
    where: "The top of every page" },
  { target: "menu", page: "/", icon: "Menu", label: "The menu", title: "There's more to explore",
    text: "The menu also has departments and what they cost, building proposals, police activity, town history and the documents the town has posted.",
    where: "The top of every page" },
];

/** The last card: places to start, by what a reader came for. */
export const TOUR_NEXT: { href: string; icon: IconName; label: string; note: string }[] = [
  { href: "/headlines", icon: "Newspaper", label: "What just happened", note: "The latest meetings" },
  { href: "/budget", icon: "Banknote", label: "What it costs me", note: "Your tax bill" },
  { href: "/schools", icon: "GraduationCap", label: "My child's school", note: "News, classes and budget" },
  { href: "/learn", icon: "BookOpen", label: "What the words mean", note: "Levy, free cash, 40B" },
];

/** Opens the list of stops from any page. `/?tour=go` starts at the first stop. */
export const TOUR_HREF = "/?tour=1";
