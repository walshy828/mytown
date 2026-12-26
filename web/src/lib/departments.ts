import "server-only";
import { cache } from "react";
import { shortBoardName } from "./board-order";
import { type Asset, KIND, KIND_ORDER } from "./assets-shared";
import { getAssets } from "./assets";
import { getBoardDefs } from "./boards";
import { getCapital, type Entry, PUT_OFF } from "./capital";
import { q, TOWN } from "./db";
import { isRoutine } from "./final-say";
import { getBodyHistory, getYearEnd } from "./history";
import { type Department, DEPARTMENTS } from "./org";
import { countedCount, getStaff, namedCount, type StaffDepartment } from "./staff";

/**
 * What the site knows about each town department, put together by rules (no AI): its budget lines, the head on the staff
 * list, meeting items that name it, capital asks and what it looks after. Which lines, topics and names belong to whom is
 * hand-kept in lib/org.ts. Design: docs/departments-design.md.
 */
export const getDepartment = (id: string): Department | null => DEPARTMENTS.find((d) => d.id === id) ?? null;

// ---------------- budget ----------------

export type BudgetYear = { fy: number; amount: number; /** Asked of Town Meeting; the voted figure isn't on record yet. */ proposed: boolean; url: string | null };

const budgetLines = cache(async () => {
  const rows = await q<{ slug: string; fy: number; amount: number; source: string; url: string | null }>(
    `SELECT substr(metric, 12) AS slug, fiscal_year AS fy, value::float8 AS amount, source, source_url AS url FROM fiscal_metrics
      WHERE town_slug=$1 AND metric LIKE 'department:%' AND source IN ('town_budget','town_budget_proposed')`, [TOWN]);
  const by = new Map<string, BudgetYear>();
  // A voted figure beats a requested one for the same year.
  for (const r of rows) if (r.source === "town_budget" || !by.has(`${r.slug}|${r.fy}`)) by.set(`${r.slug}|${r.fy}`, { fy: r.fy, amount: r.amount, proposed: r.source !== "town_budget", url: r.url });
  return { by, years: [...new Set(rows.map((r) => r.fy))].sort((a, b) => a - b) };
});

/** Its budget by year, oldest first. A year counts only when every one of its lines is on record. */
export async function getBudget(lines: string[][]): Promise<BudgetYear[]> {
  const { by, years } = await budgetLines();
  return years.flatMap((fy) => {
    const parts = lines.map((names) => names.map((n) => by.get(`${n}|${fy}`)).find((x) => x && x.amount > 0));
    if (!parts.length || parts.some((p) => !p)) return [];
    return [{ fy, amount: parts.reduce((s, p) => s + p!.amount, 0), proposed: parts.some((p) => p!.proposed), url: parts[0]!.url }];
  });
}
export const fyLabel = (fy: number) => `FY${String(fy).slice(2)}`;

// ---------------- meetings ----------------

export type DeptItem = { meeting: number; idx: number; date: string; board: string; title: string; topic: string | null; status: string | null; vote: string | null };

/** Every item of every summarized meeting in the last year, newest first. */
const yearOfItems = cache(async () => q<DeptItem>(
  `SELECT m.id AS meeting, (x.n - 1)::int AS idx, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.slug AS board,
          x.it->>'title' AS title, x.it->>'topic_id' AS topic, x.it->'decision'->>'status' AS status, x.it->'decision'->>'vote' AS vote
     FROM meeting_summaries s JOIN meetings m ON m.id = s.meeting_id JOIN boards b ON b.id = m.board_id
     CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
    WHERE m.town_slug=$1 AND m.meeting_date > current_date - 365 AND m.meeting_date <= current_date AND m.status <> 'canceled'
      AND x.it->'editor_removed' IS NULL AND x.it->>'title' IS NOT NULL
    ORDER BY m.meeting_date DESC, m.id DESC, x.n`, [TOWN]));

/** Items about this department: its own topics, or its name in the title. School boards' items count only by topic. */
export const getDeptItems = cache(async (id: string): Promise<DeptItem[]> => {
  const d = getDepartment(id);
  if (!d) return [];
  const match = new RegExp(d.match, "i"), skip = d.skip ? new RegExp(d.skip, "i") : null;
  const topics = new Set(d.titlesOnly ? [] : d.topics);
  const seen = new Set<string>();
  return (await yearOfItems()).filter((i) => {
    if (isRoutine(i.title) || skip?.test(i.title)) return false;
    if (!(i.topic && topics.has(i.topic)) && !(match.test(i.title) && !/school/.test(i.board))) return false;
    const key = `${i.date}|${i.title.toLowerCase()}`;   // one meeting of two boards is stored under both
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
});
const boardNames = cache(() => new Map(getBoardDefs().flatMap((b) => [b.slug, ...b.meeting_boards].map((s) => [s, shortBoardName(b.name)] as const))));
export const boardLabel = (slug: string) => boardNames().get(slug) ?? slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

// ---------------- people ----------------

export function getUnits(d: Department): StaffDepartment[] {
  return getStaff().departments.filter((u) => u.page === d.id || d.units?.includes(u.name));
}
export function getHead(d: Department): { name: string; title: string } | null {
  const role = d.head ? getStaff().departments.find((u) => u.name === d.head)?.roles?.[0] : null;
  return role?.people.length === 1 ? { name: role.people[0], title: role.title } : null;
}
export function staffCount(d: Department) {
  const units = getUnits(d);
  return { named: units.reduce((n, u) => n + namedCount(u), 0), counted: units.reduce((n, u) => n + countedCount(u), 0) };
}

// ---------------- capital and assets ----------------

export type CapitalAsks = { next: { fy: number; entries: Entry[]; total: number } | null; past: Entry[]; putOff: number };
/** What it has asked to buy: the newest year on the capital ledger, then the years before it. */
export const getAsks = cache(async (id: string): Promise<CapitalAsks> => {
  const d = getDepartment(id), { entries, years } = await getCapital();
  const mine = entries.filter((e) => d?.capital?.includes(e.department)).sort((a, b) => b.fy - a.fy || (b.amount ?? 0) - (a.amount ?? 0));
  const fy = years[0]?.fy, now = mine.filter((e) => e.fy === fy);
  const past = mine.filter((e) => e.fy !== fy);
  return { next: now.length ? { fy, entries: now, total: now.filter((e) => !PUT_OFF.includes(e.outcome)).reduce((s, e) => s + (e.amount ?? 0), 0) } : null, past, putOff: past.filter((e) => PUT_OFF.includes(e.outcome)).length };
});

/** What it looks after, by kind, biggest or newest first. */
export function getHoldings(d: Department): { dept: string; label: string; icon: (typeof KIND)["building"]["icon"]; rows: Asset[] }[] {
  const all = (getAssets()?.departments ?? []).filter((x) => d.assets?.includes(x.id));
  return KIND_ORDER.flatMap((k) => {
    const rows = all.flatMap((x) => x.assets.filter((a) => a.kind === k && !a.owner));
    const dept = all.find((x) => x.assets.some((a) => a.kind === k))?.id ?? "";
    rows.sort((a, b) => (b.cost ?? b.assessed ?? 0) - (a.cost ?? a.assessed ?? 0) || (b.sqft ?? b.acres ?? 0) - (a.sqft ?? a.acres ?? 0) || (b.year ?? 0) - (a.year ?? 0));
    return rows.length ? [{ dept, label: KIND[k].plural, icon: KIND[k].icon, rows }] : [];
  });
}

// ---------------- what it says it did ----------------

export type DoneList = { title: string; note: string; href: string | null; items: { what: string; quote?: string }[]; challenges: string[]; from: string };
/** The newest account of its year: the December readout to the Select Board when there is one, else the annual report. */
export function getDone(d: Department): DoneList | null {
  const y = getYearEnd(d.id), last = getBodyHistory(d.id)?.timeline.at(-1);
  if (y && (!last || y.year > last.year)) return { title: `What it did in ${y.year}`, note: "Read out to the Select Board in December", href: `/meetings/${y.meeting}`, items: y.items, challenges: last?.challenges ?? [], from: last ? `${last.year} annual report` : "" };
  if (!last || !(last.accomplishments.length || last.challenges.length)) return null;
  return { title: `What it did in ${last.year}`, note: "From its annual report", href: last.pages[0] ? `/documents/${last.doc}?page=${last.pages[0]}` : null,
    items: last.accomplishments.map((what) => ({ what })), challenges: last.challenges, from: `${last.year} annual report` };
}

/** Notices it put on the town's news page, still up, newest first. */
export async function getPosts(d: Department) {
  return d.posts ? q<{ id: number; title: string; date: string }>(
    `SELECT id, title, to_char(published_at AT TIME ZONE 'America/New_York','YYYY-MM-DD') AS date FROM documents
      WHERE town_slug=$1 AND kind='town_post' AND meta->>'category'=$2 AND meta->>'archived_on' IS NULL AND published_at IS NOT NULL
      ORDER BY published_at DESC LIMIT 6`, [TOWN, d.posts]) : [];
}

// ---------------- the overview ----------------

export type DeptCard = { d: Department; head: ReturnType<typeof getHead>; budget: BudgetYear | null; news: DeptItem | null; staff: number };
export const getDeptCards = cache(async (): Promise<DeptCard[]> => Promise.all(DEPARTMENTS.map(async (d) => {
  const [budget, items] = await Promise.all([getBudget(d.budget), getDeptItems(d.id)]);
  return { d, head: getHead(d), budget: budget.at(-1) ?? null, news: items[0] ?? null, staff: staffCount(d).named };
})));
