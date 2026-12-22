import "server-only";
import { cache } from "react";
import { firstSentence } from "@/components/topic-bits";
import { getBoardDefsLive } from "@/lib/boards";
import { q, TOWN } from "@/lib/db";
import { displayName, getAllHistories } from "@/lib/history";
import { listExplainers } from "@/lib/learn";
import { DEPARTMENTS } from "@/lib/org";
import { matchName, readings } from "@/lib/page-match";
import { getSchoolsPlan, proposalHref } from "@/lib/schools";
import { PAGE_KIND, type PageKind, type Suggestion } from "@/lib/page-kinds";
import { LINKS, OTHER_PAGES, REFERENCE_GROUPS } from "@/lib/site-pages";
import { bodyIcon, type IconName } from "@/lib/visual";

/**
 * Pages in site search (docs/search-design.md §9): the site's own pages, each school, board, department and explainer,
 * matched by name. Built from the same data the pages use, so a new board or explainer is searchable with no extra step.
 */
export { PAGE_KIND };
export type PageEntry = { kind: PageKind; href: string; title: string; note: string; icon: IconName; names: string[] };

/** Names people use that the board files don't have. A board's title, slug and roster headings are already names. */
const BOARD_NAMES: Record<string, string[]> = {
  "select-board": ["Board of Selectmen", "Selectmen", "Selectboard"],
  "cipc": ["Capital Planning Committee", "Capital Committee"],
  "zba": ["Zoning Board"],
  "conservation": ["ConCom"],
  "community-preservation-committee": ["CPC", "Community Preservation Act"],
  "council-on-aging": ["COA"],
  "board-of-health": ["BOH", "Health Department"],
  "economic-development-committee": ["EDC"],
  "affordable-housing-trust": ["Housing Trust"],
  "school-committee": ["SSC", "K-8 School Committee"],
  "regional-school-committee": ["RSC", "School Committee", "Regional School Committee", "Algonquin School Committee"],
  "esbc": ["School Building Committee", "Neary Building Committee"],
  "metrowest-regional-transit-authority": ["MWRTA"],
  "library-board-of-trustees": ["Library Trustees"],
  "open-space-preservation-commission": ["OSPC"],
  "golf-course-committee": ["Golf Committee"],
  "tricentennial-committee": ["300th anniversary"],
};
const SCHOOL_NAMES: Record<string, string[]> = { algonquin: ["ARHS", "Algonquin", "High School", "Regional High School"], trottier: ["Middle School"] };
const DEPARTMENT_NAMES: Record<string, string[]> = {
  "public-works": ["DPW", "Department of Public Works", "Highway Department"], "library": ["Southborough Library"],
  "council-on-aging": ["Senior Center"], "treasurer-collector": ["Treasurer", "Tax Collector"], "technology-department": ["IT Department"],
  "building-department": ["Building Inspector", "Building permits"],
};

export const getPageIndex = cache(async (): Promise<PageEntry[]> => {
  const site = [...LINKS, ...REFERENCE_GROUPS.flatMap((g) => g.items), ...OTHER_PAGES].filter((p) => p.href !== "/search")
    .map((p): PageEntry => ({ kind: "page", href: p.href, title: p.label, note: p.note, icon: p.icon, names: p.names ?? [] }));

  const plan = getSchoolsPlan();
  const schools = (plan?.schools ?? []).map((s): PageEntry => ({
    kind: "school", href: `/schools/${s.id}`, title: s.name, icon: "School",
    note: `Grades ${s.grades}: classes, budget, staff and results`, names: [s.short, `${s.short} School`, ...(SCHOOL_NAMES[s.id] ?? [])],
  }));
  const ny = plan?.next_year;
  if (ny?.proposal) {
    const fy = `FY${String(ny.fiscal_year).slice(2)}`;
    schools.push({ kind: "page", href: proposalHref(ny.fiscal_year), title: `${fy} school budget proposal`, icon: "GraduationCap",
      note: "What the schools ask for next year, what it adds and what it gives up", names: ["School budget", `${fy} budget`] });
  }

  const defs = await getBoardDefsLive();
  const boards = defs.map((d): PageEntry => ({
    kind: "board", href: `/boards/${d.slug}`, title: d.name, icon: bodyIcon(d.slug),
    note: firstSentence(d.charter?.charge ?? d.profile?.summary, 140) || "Members, meetings and what it has done",
    names: [d.slug, ...d.roster_names, ...d.meeting_boards, ...(BOARD_NAMES[d.slug] ?? [])],
  }));

  // Departments: the /government chart's tiles, then any other annual-report body that has no board page.
  const tiles = DEPARTMENTS.filter((t) => t.history);
  const covered = new Set([...tiles.map((t) => t.history!), ...defs.flatMap((d) => [d.slug, d.history ?? ""]), "schools"]);
  const departments = [
    ...tiles.map((t) => ({ id: t.history!, title: t.name, note: t.what })),
    ...getAllHistories().filter((h) => !covered.has(h.body))
      .map((h) => ({ id: h.body, title: displayName(h), note: firstSentence(h.timeline.at(-1)?.summary, 140) })),
  ].map((t): PageEntry => ({
    kind: "department", href: `/government/${t.id}`, title: t.title, note: t.note, icon: bodyIcon(t.id),
    names: [t.id, `${t.title} Department`, ...(DEPARTMENT_NAMES[t.id] ?? [])],
  }));

  const learn = listExplainers().map((e): PageEntry => ({ kind: "explainer", href: `/learn/${e.slug}`, title: e.title, note: e.summary, icon: "BookOpen",
    names: [e.slug, ...(e.slug === "prop-2-5" ? ["Proposition 2½", "Prop 2½", "Proposition 2.5", "Override"] : []),
      ...(e.slug === "land-and-housing" ? ["40B", "Chapter 40B", "Chapter 61", "Article 97"] : [])] }));
  return [...site, ...schools, ...boards, ...departments, ...learn];
});

export type PageHit = PageEntry & { score: number };

function score(entry: PageEntry, reads: string[][], typing: boolean) {
  const opts = { typing, distinct: entry.kind === "school" };
  let best = 0;
  // The title itself beats another name for the page by a little, so ties go to the page that is called that.
  for (const w of reads) for (const [i, n] of [entry.title, ...entry.names].entries()) best = Math.max(best, matchName(w, n, opts) - (i ? 3 : 0));
  return best;
}

/** Pages, schools, boards and departments the search names, best first. */
export async function searchPages(query: string, opts: { typing?: boolean } = {}): Promise<PageHit[]> {
  const reads = readings(query);
  if (!reads.length) return [];
  return (await getPageIndex()).map((e) => ({ ...e, score: score(e, reads, opts.typing ?? false) }))
    .filter((e) => e.score > 0).sort((a, b) => b.score - a.score);
}

/** The short list under the search box while typing: pages and boards, then topics, by name only. */
export async function suggest(query: string): Promise<Suggestion[]> {
  const text = query.trim().slice(0, 100);
  const reads = readings(text);
  if (text.length < 2 || !reads.length) return [];
  const [pages, topics] = await Promise.all([
    searchPages(text, { typing: true }),
    q<{ topic_id: string; title: string; terms: string[] }>(
      `SELECT t.topic_id, t.title, coalesce(t.search_terms, '{}') AS terms FROM topics t WHERE t.town_slug = $1 AND NOT t.hidden`, [TOWN]),
  ]);
  const topicHits = topics.map((t) => ({
    t, score: Math.max(0, ...reads.flatMap((w) => [t.title, ...t.terms].map((n) => matchName(w, n, { typing: true, cover: 0 })))),
  })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.t.title.length - b.t.title.length);
  // Room for both: up to five pages, and topics fill the rest of eight (at least three when there are that many).
  const top = pages.slice(0, Math.max(5, 8 - topicHits.length));
  return [
    ...top.map(({ kind, href, title, icon }) => ({ kind, href, title, icon })),
    ...topicHits.slice(0, 8 - top.length).map(({ t }) => ({ kind: "topic" as const, href: `/topics/${t.topic_id}`, title: t.title, icon: "Tag" as const })),
  ];
}
