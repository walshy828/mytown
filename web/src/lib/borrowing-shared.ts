/**
 * The arithmetic behind /borrowing, shared by the server page and the planner in the browser (components/borrowing-planner.tsx).
 * A new loan is repaid in equal parts of principal plus interest on what is left, the way the finance director's own slides
 * work it out, with its first full payment the year after the bond. Rules: docs/borrowing-design.md.
 */
import type { Aid, ProposedLoan } from "./money-plan";
import type { IconName } from "./visual";

/** What borrowing is for, with its chart color (categorical slots in a fixed order, checked for color blindness). */
export type Cat = { id: string; label: string; icon: IconName; color: string };
export const CAT_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];
/** Money in a year's total that no loan on record explains. Always last, always gray. */
export const REST: Cat = { id: "rest", label: "Not broken down", icon: "CircleHelp", color: "#a8a29e" };
/** One payment in one year. `name` is the same from year to year, so a change can be worked out; `maybe` = not approved. */
export type Item = { cat: string; name: string; value: number; maybe?: boolean; note?: string; href?: string; linkText?: string };
export type ItemsByYear = Record<number, Item[]>;

/** Items of the same name added together, small leftovers dropped. */
export function mergeItems(items: Item[]): Item[] {
  const by = new Map<string, Item>();
  for (const i of items) { const k = `${i.cat}|${i.name}|${i.maybe ? 1 : 0}`, was = by.get(k); by.set(k, was ? { ...was, value: was.value + i.value } : { ...i }); }
  return [...by.values()].filter((i) => Math.abs(i.value) >= 500);
}
/** A year's total by category. */
export const byCat = (items: Item[]) => items.reduce<Record<string, number>>((m, i) => ({ ...m, [i.cat]: (m[i.cat] ?? 0) + i.value }), {});

/** A loan as the arithmetic sees it: `amount` is what the town borrows. `fy` = the year it is borrowed; `rate` in percent, fixed for the whole loan. */
export type Loan = { id: string; name: string; /** A Cat id. */ cat: string; amount: number; fy: number; term: number; rate: number };
/** Money from the state or anyone else that the town doesn't repay: a percent of the cost, or dollars. 0 = none. */
export type Grant = { kind: "pct" | "usd"; value: number };
/** A project's loan with what it was worked out from: `amount` = `cost` − `aid`. */
export type Project = Loan & { cost: number; aid: number; grant: Grant };
/** A reader's own project; `amount` is its whole cost. Without a rate of its own it follows the rate picked for all new loans. */
export type OwnLoan = Omit<Loan, "rate" | "cat"> & { cat?: string; rate?: number; grant?: Grant };
/** Where a reader's own project goes when they don't say. */
export const OWN_CAT = "town";
/** What a reader changed about a listed project: which estimate, its cost (a quarter off or on, or dollars), the grant, the year it is borrowed and its rate. */
export type Change = { option?: string; cost?: "low" | "high" | number; grant?: Grant; fy?: number; rate?: number };
export const NO_GRANT: Grant = { kind: "pct", value: 0 };
export type AidKinds = Record<string, Aid>;
/** The grant a listed project starts with: the state aid expected for it, or none. */
export const listedGrant = (p: ProposedLoan, aid: AidKinds): Grant => (p.aid && aid[p.aid] ? { kind: "pct", value: aid[p.aid].pct } : NO_GRANT);
/** A grant in dollars, never more than the cost. */
export const grantUsd = (g: Grant, cost: number) => Math.min(cost, Math.max(0, g.kind === "pct" ? (cost * g.value) / 100 : g.value));
export const isGrant = (g: unknown): g is Grant => { const x = g as Grant | null; return !!x && typeof x === "object" && (x.kind === "pct" || x.kind === "usd") && Number.isFinite(x.value) && x.value >= 0; };
const lessGrant = (cost: number, grant: Grant) => { const aid = grantUsd(grant, cost); return { cost, aid, grant, amount: cost - aid }; };
/** Low and high are 25% either side of the town's figure: our round number, not the town's. */
export const SPREAD = 0.25;

/** What a project costs under the option picked for it (Neary has several estimates). */
export const amountOf = (p: ProposedLoan, option?: string) => p.options?.find((o) => o.id === option)?.amount ?? p.options?.[0].amount ?? p.amount;
/** A listed project with the reader's changes made. `rate` = the one for every new loan. */
export function settle(p: ProposedLoan, rate: number, aid: AidKinds, c: Change = {}): Project {
  const listed = amountOf(p, c.option);
  const cost = typeof c.cost === "number" ? c.cost : c.cost === "low" ? listed * (1 - SPREAD) : c.cost === "high" ? listed * (1 + SPREAD) : listed;
  return { id: p.id, name: p.name, cat: p.category, ...lessGrant(cost, c.grant ?? listedGrant(p, aid)), fy: c.fy ?? p.fy, term: p.term, rate: c.rate ?? rate };
}
export const settleOwn = (p: OwnLoan, rate: number): Project => ({ id: p.id, name: p.name, cat: p.cat ?? OWN_CAT, ...lessGrant(p.amount, p.grant ?? NO_GRANT), fy: p.fy, term: p.term, rate: p.rate ?? rate });
export const firstYear = (p: Pick<Loan, "fy">) => p.fy + 1;
export const lastYear = (p: Pick<Loan, "fy" | "term">) => p.fy + p.term;

type Terms = Pick<Loan, "amount" | "fy" | "term" | "rate">;
/** What is still owed when a year's payment comes due: the amount that year's interest is charged on. 0 before the loan starts and after it ends. */
export function owedIn(p: Omit<Terms, "rate">, y: number): number {
  const k = y - firstYear(p);
  return k < 0 || k >= p.term ? 0 : p.amount - (k * p.amount) / p.term;
}
/** A new loan's payment in a year: 0 before it starts and after it ends. */
export function payment(p: Terms, y: number): number {
  const owed = owedIn(p, y);
  return owed ? p.amount / p.term + owed * (p.rate / 100) : 0;
}
/** All the interest a new loan costs. */
export const interestOf = (p: Terms) => (p.amount * (p.rate / 100) * (p.term + 1)) / 2;
/** Interest saved by swapping the loan for one at `rate` after `after` payments, ending the same year. Fees are left out. */
export function refinanceSaves(p: Terms, after: number, rate: number): number {
  const left = Math.max(0, p.term - after);
  return ((p.rate - rate) / 100) * (p.amount / p.term) * ((left * (left + 1)) / 2);
}

/** A year already paid, from the state's files. `aid` = what the state repaid for old school loans, null where the record doesn't split it. */
export type PastYear = { y: number; paid: number; aid: number | null; /** The town's whole budget. */ budget: number | null; /** Owed on every town loan. */ owed: number | null;
  /** The average home's share of $1. */ share: number; /** Multiply by this for this year's dollars. */ price: number };
/** What taxes paid; the whole payment where the state's part isn't on record. */
export const fromTaxes = (p: PastYear) => p.paid - (p.aid ?? 0);

/** A percent from what someone types, "5" or "4.75%". Interest stops at 15; a grant can reach 100. */
export function parseRate(text: string, max = 15): number | null {
  const m = text.replace(/[%\s]/g, "").match(/^(\d+\.?\d*|\.\d+)$/), n = m ? Number(m[1]) : NaN;
  return n >= 0 && n <= max ? n : null;
}

/** Dollars from what someone types in a "$ million" box: "6", "0.35", "6m", "350k"; a number of 1,000 or more is plain dollars. */
export function parseCost(text: string): number | null {
  const m = text.toLowerCase().replace(/[$,\s]/g, "").match(/^(\d*\.?\d+|\d+\.)(m|k)?(?:illion)?$/);
  if (!m) return null;
  const n = Number(m[1]), usd = m[2] === "k" ? n * 1e3 : m[2] === "m" || n < 1000 ? n * 1e6 : n;
  return usd > 0 && usd <= 1e9 ? Math.round(usd) : null;
}
