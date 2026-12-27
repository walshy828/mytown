import "server-only";
import { type Cat, CAT_COLORS, fromTaxes, type Item, type ItemsByYear, type Loan, mergeItems, type PastYear, payment, REST } from "./borrowing-shared";
import { q, TOWN } from "./db";
import { cpiForFY } from "./inflation";
import type { getDebt } from "./money";
import { jumpYear, type MoneyPlan, printedAmount } from "./money-plan";
import { priceLevel } from "./tax-why";

/** Payments already approved, from this year to the end of the outlook, from the general fund. */
export function approvedPayments(plan: MoneyPlan): { years: number[]; values: number[] } {
  const c = plan.capital, d = c.debt_outlook, now = d.years[0] - 1;
  return { years: [now, ...d.years], values: [c.spend_trend.general_fund.debt[c.spend_trend.years.indexOf(now)], ...d.funds[0].values] };
}

/**
 * Approved in 2026 with no long-term rate on record yet: the roads and sidewalks in their stages, and the school loans whose length
 * the town printed. The December totals already hold their payments at the planning rate, so only a change in rate uses these. The
 * stages follow the March plan, a year later, as the December totals start them.
 */
export function unlockedLoans(plan: MoneyPlan): Omit<Loan, "rate">[] {
  const c = plan.capital, bond = jumpYear(plan) - 1, roads = c.roads.payments, [a, b, ...later] = roads.phases;
  const road = (id: string, name: string, amount: number, fy: number) => ({ id, name, cat: "roads", amount, fy, term: roads.term });
  return [road("roads-1", "Road loan, stages 1 and 2", a.amount + b.amount, bond), road("sidewalks", "Sidewalk loan", roads.sidewalks.amount, bond), ...later.map((p, i) => road(`roads-${i + 3}`, `Road loan, stage ${i + 3}`, p.amount, bond + 1 + i)),
    ...c.debt_outlook.jump.parts.flatMap((p) => (p.loan?.years && p.loan.id !== "roads" ? [{ id: p.loan.id, name: p.short, cat: "schools", amount: p.loan.amount, fy: bond, term: p.loan.years }] : []))];
}

/** The categories for the page, in order, each with its color. */
export const categories = (plan: MoneyPlan): Cat[] => plan.capital.categories.map((c, i) => ({ id: c.id, label: c.label, icon: c.icon, color: CAT_COLORS[i] ?? REST.color }));
/** A loan's category, by its name in the town's budget (the check in money_plan.py makes sure each matches exactly one). */
export const categoryOf = (plan: MoneyPlan, name: string) => plan.capital.categories.find((c) => c.loans.some((x) => new RegExp(x).test(name)))?.id ?? REST.id;

const NEARY = "Neary School roof and study, and culverts";
const UNEXPLAINED = "Small loans, short-term notes and anything the town's totals don't itemize";

/** `items` made to add up to `total`: what they don't explain becomes its own line, and if they overshoot they are all scaled down. */
function fit(items: Item[], total: number): Item[] {
  const sum = items.reduce((s, i) => s + i.value, 0), rest = total - sum;
  if (rest < -500 && sum > 0) return mergeItems(items.map((i) => ({ ...i, value: (i.value * total) / sum })));
  return mergeItems([...items, { cat: REST.id, name: UNEXPLAINED, value: rest }]);
}

/**
 * The approved payments by what they are for, from this year until the last loan is repaid. `values` are the town's own totals where
 * it prints them (to `printedTo`); how each total splits is partly ours: loans being repaid now run off at this year's principal, the
 * 2026 loans on their own terms, and the Neary roof as the finance director's March 2026 plan had it. Past `printedTo` the totals are
 * our estimate too: what is left of the last printed one is treated as one 20-year loan first paid in the outlook's first year.
 */
export function approvedLongRun(plan: MoneyPlan, debt: ReturnType<typeof getDebt>): { years: number[]; values: number[]; items: ItemsByYear; printedTo: number } {
  const c = plan.capital, dp = c.debt_plan, printed = approvedPayments(plan), years = [...printed.years], values = [...printed.values], printedTo = years.at(-1)!, rate = c.proposed.rate, TERM = 20;
  const old = (debt?.active ?? []).filter((r) => r.balance && r.principal > 0).map((r) => ({ cat: categoryOf(plan, r.name), name: r.name, pay: (y: number) => { const owed = r.balance! - r.principal * (y - debt!.year); return owed > 1 ? Math.min(r.principal, owed) + owed * (r.rate ?? 0) : 0; } }));
  const fresh = unlockedLoans(plan).map((l) => {
    const vote = c.debt_outlook.jump.parts.find((p) => p.loan?.id === l.id)?.loan?.article;
    return { cat: l.cat, name: l.name, note: "Approved in 2026.", href: vote ? `/town-meeting/${vote.meeting}/${vote.num}` : "#roads-loan", linkText: vote ? "The vote" : "The stages", pay: (y: number) => payment({ ...l, rate }, y) };
  });
  const loans = [...old, ...fresh];
  const at = (y: number): Item[] => loans.map(({ pay, ...l }) => ({ ...l, value: pay(y) }));
  const neary = (y: number): Item => ({ cat: "schools", name: NEARY, value: dp.approved_unbonded.values[Math.min(dp.years.indexOf(y) < 0 ? Infinity : dp.years.indexOf(y), dp.years.length - 1)], note: "From the March 2026 plan." });
  const items: ItemsByYear = {};
  const nowYear = years[0], history = (debt?.active ?? []).map((r) => ({ cat: categoryOf(plan, r.name), name: r.name, value: r.payment }));
  items[nowYear] = fit(history, values[0]);
  for (const [i, y] of years.entries()) if (i) items[y] = fit([...at(y), neary(y)], values[i]);
  // Past the printed totals: the same loans, and the remainder of the last total run off as one loan.
  const one = { amount: 1, fy: c.debt_outlook.years[0] - 1, term: TERM, rate }, sumAt = (y: number) => loans.reduce((s, l) => s + l.pay(y), 0);
  const left = Math.max(0, values.at(-1)! - sumAt(printedTo)) / payment(one, printedTo), share = Math.min(left, neary(printedTo).value / payment(one, printedTo));
  for (let y = printedTo + 1; y < printedTo + 40; y++) {
    const tail = payment(one, y), total = sumAt(y) + left * tail;
    items[y] = mergeItems([...at(y), { ...neary(printedTo), value: share * tail }, { cat: REST.id, name: UNEXPLAINED, value: (left - share) * tail }]);
    years.push(y); values.push(total);
    if (!total) break;
  }
  return { years, values, items, printedTo };
}

/** Past years by category, for the years the town's budget lists loan by loan. Each adds up to what taxes paid that year. */
export function pastItems(plan: MoneyPlan, debt: ReturnType<typeof getDebt>, past: PastYear[]): ItemsByYear {
  const all = [...(debt?.active ?? []), ...(debt?.paidOff ?? [])], out: ItemsByYear = {};
  for (const p of past) {
    const rows = all.flatMap((r) => { const h = r.history.find((x) => x.fy === p.y), value = h ? h.principal + h.interest : 0; return value ? [{ cat: categoryOf(plan, r.name), name: r.name, value }] : []; });
    if (!rows.length) continue;
    // What the state repaid was for old school buildings, so it comes off those.
    const school = rows.filter((r) => r.cat === "schools").reduce((s, r) => s + r.value, 0), keep = school ? Math.max(0, 1 - (p.aid ?? 0) / school) : 1;
    out[p.y] = fit(rows.map((r) => (r.cat === "schools" ? { ...r, value: r.value * keep } : r)), fromTaxes(p));
  }
  return out;
}

/** Inflation assumed for years with no price index yet, in percent. */
export const INFLATION = 2.5;

/** What the general fund paid on its loans in each past year, from the state's files, up to the year before `now`. */
export async function pastPayments(now: number): Promise<PastYear[]> {
  const M = { paid: "long-term-debt:gf-debt-service-schedule-a-part-2", owed: "long-term-debt:total-outstanding-debt-schedule-a-part-10", budget: "long-term-debt:total-budget", levy: "levies-by-class:total-levy",
    bill: "average-single-family-tax-bill:single-family-tax-bill", early: "cherry-sheets:receipts:sba-ongoing", later: "budget-recap:revenue-sbab-payments" } as const;
  const rows = await q<{ metric: string; fiscal_year: number; value: number }>("SELECT metric, fiscal_year, value::float8 AS value FROM fiscal_metrics WHERE town_slug=$1 AND metric = ANY($2)", [TOWN, Object.values(M)]);
  const of = new Map(rows.map((r) => [`${r.metric}|${r.fiscal_year}`, r.value])), get = (k: keyof typeof M, y: number) => of.get(`${M[k]}|${y}`) ?? null;
  const measured = priceLevel(), price = (y: number) => cpiForFY(y) ?? measured(y), today = price(now - 1) * (1 + INFLATION / 100);
  return rows.filter((r) => r.metric === M.paid && r.fiscal_year < now).map((r) => r.fiscal_year).sort((a, b) => a - b).flatMap((y) => {
    const bill = get("bill", y), levy = get("levy", y);
    // The state's yearly list stopped showing these payments after FY05 and the town's budget shows them from FY18; the last came in FY23.
    const aid = y >= 2024 ? 0 : get("later", y) ?? (y <= 2005 ? get("early", y) : null);
    return bill && levy ? [{ y, paid: get("paid", y)!, aid, budget: get("budget", y), owed: get("owed", y), share: bill / levy, price: today / price(y) }] : [];
  });
}
