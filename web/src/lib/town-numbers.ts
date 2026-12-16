/**
 * "Town by the numbers" helpers: spending groups, then-vs-now, and the one plain finding per section.
 * Pure functions over the fiscal-metrics map (no AI, no DB), so the sentences can't drift from the charts.
 * Only `movingNow` reads the database (through the topic scores).
 * Money here is DLS Schedule A: what the general fund actually spent, as the town filed it.
 */
import { FORMATS } from "./fmt";

export type FiscalPt = { fiscal_year: number; value: number };
export type Fiscal = Map<string, FiscalPt[]>;

const { usd, fullUsd } = FORMATS;
const EXP = "expenditures-by-function:";
const TOTAL = `${EXP}total-expenditures`;

export type SpendingGroup = { id: string; label: string; short: string; parts: string[] };

/** The site-wide spending vocabulary: six named groups and everything else. */
export const SPENDING_GROUPS: SpendingGroup[] = [
  { id: "education", label: "Education", short: "schools", parts: ["education"] },
  { id: "fixed-costs", label: "Fixed costs (employee benefits, insurance)", short: "fixed costs (mostly employee benefits)", parts: ["fixed-costs"] },
  { id: "public-safety", label: "Public safety", short: "public safety", parts: ["public-safety"] },
  { id: "general-government", label: "General government", short: "general government", parts: ["general-government"] },
  { id: "public-works", label: "Public works", short: "public works", parts: ["public-works"] },
  { id: "debt-service", label: "Debt service", short: "debt service", parts: ["debt-service"] },
  { id: "everything-else", label: "Everything else", short: "everything else (library, recreation, human services, state assessments)",
    parts: ["culture-and-recreation", "human-services", "intergov-assessments", "other-expenditures"] },
];

const valueAt = (pts: FiscalPt[] | undefined, fy: number) => pts?.find((p) => p.fiscal_year === fy)?.value;

/** Total spending by year. A year of zeros (not filed yet) is not a year: zero and missing are both left out. */
export function spendingYears(fiscal: Fiscal): number[] {
  return (fiscal.get(TOTAL) ?? []).filter((p) => p.value > 0).map((p) => p.fiscal_year).sort((a, b) => a - b);
}

export const spendingTotal = (fiscal: Fiscal, fy: number): number | null => {
  const v = valueAt(fiscal.get(TOTAL), fy);
  return v && v > 0 ? v : null;
};

/** One group's dollars in a year, or null when none of its parts have a figure that year. */
export function spendingByGroup(fiscal: Fiscal, fy: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of SPENDING_GROUPS) {
    const vals = g.parts.map((p) => valueAt(fiscal.get(EXP + p), fy)).filter((v): v is number => v !== undefined);
    if (vals.length) out.set(g.id, vals.reduce((a, b) => a + b, 0));
  }
  return out;
}

/** One group over the years (only years with a filed total). */
export function groupSeries(fiscal: Fiscal, groupId: string): FiscalPt[] {
  return spendingYears(fiscal).flatMap((fy) => { const v = spendingByGroup(fiscal, fy).get(groupId); return v === undefined ? [] : [{ fiscal_year: fy, value: v }]; });
}

export type ThenNowRow = { id: string; label: string; short: string; then: number; now: number; change: number; pct: number | null };
export type ThenNow = { then: number; now: number; rows: ThenNowRow[]; total: ThenNowRow };

/** FY2015 against the latest filed year (or the earliest year on record when 2015 isn't there). */
export function thenVsNow(fiscal: Fiscal): ThenNow | null {
  const years = spendingYears(fiscal);
  const now = years.at(-1);
  if (now === undefined) return null;
  const then = years.includes(2015) && 2015 < now ? 2015 : years[0];
  if (then === undefined || then >= now) return null;
  const a = spendingByGroup(fiscal, then), b = spendingByGroup(fiscal, now);
  const mk = (id: string, label: string, short: string, t: number, n: number): ThenNowRow => ({ id, label, short, then: t, now: n, change: n - t, pct: t > 0 ? ((n / t) - 1) * 100 : null });
  const rows = SPENDING_GROUPS.flatMap((g) => (a.has(g.id) && b.has(g.id) ? [mk(g.id, g.label, g.short, a.get(g.id)!, b.get(g.id)!)] : []))
    .sort((x, y) => y.now - x.now);
  if (!rows.length) return null;
  const t0 = spendingTotal(fiscal, then), t1 = spendingTotal(fiscal, now);
  if (t0 === null || t1 === null) return null;
  return { then, now, rows, total: mk("total", "Total general fund", "the general fund", t0, t1) };
}

/** Millions with one decimal, for the finding sentence ($56.0M, $3.5M); small amounts fall back to the short form. */
const m1 = (n: number) => (Math.abs(n) >= 1e6 ? `${n < 0 ? "−" : ""}$${(Math.abs(n) / 1e6).toFixed(1)}M` : usd(n));
const pctText = (p: number) => `${Math.round(Math.abs(p))}%`;

/** "General fund spending rose 49% from $45.5M in FY2015 to $67.6M in FY2026. Schools took $10.2M of the $22.1M increase, and fixed costs ... $5.7M." */
export function spendingFinding(t: ThenNow | null): string | null {
  if (!t) return null;
  const { total } = t;
  if (total.pct === null) return null;
  const head = `General fund spending ${total.change >= 0 ? "rose" : "fell"} ${pctText(total.pct)} from ${m1(total.then)} in FY${t.then} to ${m1(total.now)} in FY${t.now}.`;
  if (total.change <= 0) return head;
  const top = [...t.rows].filter((r) => r.change > 0).sort((a, b) => b.change - a.change).slice(0, 2);
  if (!top.length) return head;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const [a, b] = top;
  return `${head} ${cap(a.short)} took ${m1(a.change)} of the ${m1(total.change)} increase${b ? `, and ${b.short} ${m1(b.change)}` : ""}.`;
}

const series = (fiscal: Fiscal, name: string) => (fiscal.get(name) ?? []).filter((p) => Number.isFinite(p.value)).sort((a, b) => a.fiscal_year - b.fiscal_year);
const latest = (pts: FiscalPt[]) => pts.at(-1);

/** The point about ten years before the latest (exact year if present, else the earliest on record). */
function tenYearsBack(pts: FiscalPt[]): FiscalPt | undefined {
  const now = latest(pts);
  if (!now || pts.length < 2) return undefined;
  const target = pts.find((p) => p.fiscal_year === now.fiscal_year - 10);
  return target ?? (pts[0].fiscal_year < now.fiscal_year ? pts[0] : undefined);
}

export function taxFinding(fiscal: Fiscal): string | null {
  const bill = series(fiscal, "average-single-family-tax-bill:single-family-tax-bill").filter((p) => p.value > 0);
  const now = latest(bill);
  if (!now) return null;
  const then = tenYearsBack(bill);
  const inc = latest(series(fiscal, "average-single-family-tax-bill:average-tax-bill-as-a-of-income"));
  let s = `The average single-family tax bill is ${fullUsd(now.value)} in FY${now.fiscal_year}`;
  if (then) s += `, ${now.value >= then.value ? "up" : "down"} ${pctText((now.value / then.value - 1) * 100)} from ${fullUsd(then.value)} in FY${then.fiscal_year}`;
  s += ".";
  if (inc && inc.value > 0) s += ` That is ${inc.value.toFixed(1)}% of per-capita income${inc.fiscal_year !== now.fiscal_year ? ` (FY${inc.fiscal_year})` : ""}.`;
  return s;
}

export function reservesFinding(fiscal: Fiscal): string | null {
  const room = series(fiscal, "levy-limit:excess-levy-capacity");
  const fc = series(fiscal, "free-cash:certified-free-cash-as-of-7-1");
  const fcPct = series(fiscal, "free-cash:certified-free-cash-as-a-of-the-budget");
  const parts: string[] = [];
  const r = latest(room);
  if (r) {
    const prev = room.find((p) => p.fiscal_year === r.fiscal_year - 1);
    parts.push(`Unused taxing room is ${usd(r.value)} in FY${r.fiscal_year}${prev ? `, ${r.value < prev.value ? "down" : "up"} from ${usd(prev.value)} a year earlier` : ""}.`);
  }
  const f = latest(fc);
  if (f) {
    const p = fcPct.find((x) => x.fiscal_year === f.fiscal_year);
    parts.push(`Free cash (savings certified each July) is ${usd(f.value)} in FY${f.fiscal_year}${p ? `, ${(p.value * 100).toFixed(1)}% of the budget` : ""}.`);
  }
  return parts.length ? parts.join(" ") : null;
}

export type MovingTopic = { id: string; title: string };

/** Open or watching topics in a home area (or listed under it), highest score first. */
export async function movingNow(areaId: string, n = 2): Promise<MovingTopic[]> {
  const { getTopicScores } = await import("./priority");
  const all = await getTopicScores();
  return all.filter((t) => t.status !== "closed" && (t.area_id === areaId || t.also_area_ids.includes(areaId)))
    .sort((a, b) => b.score - a.score).slice(0, n).map((t) => ({ id: t.topic_id, title: t.title }));
}
