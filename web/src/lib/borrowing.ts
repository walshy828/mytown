import "server-only";
import { type Loan, type PastYear, payment, type Step } from "./borrowing-shared";
import { q, TOWN } from "./db";
import { cpiForFY } from "./inflation";
import type { getDebt } from "./money";
import { jumpYear, type MoneyPlan, printedAmount } from "./money-plan";
import { priceLevel } from "./tax-why";

/** Approved loans that add less than this a year share one row; the panel below the planner lists each. */
const SMALL = 100_000;
const fy = (y: number) => `FY${String(y).slice(2)}`;

/** Payments already approved, from this year to the end of the outlook, from the general fund. */
export function approvedPayments(plan: MoneyPlan): { years: number[]; values: number[] } {
  const c = plan.capital, d = c.debt_outlook, now = d.years[0] - 1;
  return { years: [now, ...d.years], values: [c.spend_trend.general_fund.debt[c.spend_trend.years.indexOf(now)], ...d.funds[0].values] };
}

/**
 * What changes in the approved payments each year. The committee's totals (December 2026) are not itemized, so the pieces come
 * from the finance director's plan of March 2026 and from each loan's own schedule, and whatever they don't explain is a row of
 * its own: the two sources are never blended into one figure.
 */
export function approvedSteps(plan: MoneyPlan, debt: ReturnType<typeof getDebt>): Record<number, Step[]> {
  const c = plan.capital, dp = c.debt_plan, roads = c.roads.payments, { years, values } = approvedPayments(plan), jump = jumpYear(plan);
  const at = (v: number[], y: number) => v[dp.years.indexOf(y)];
  const out: Record<number, Step[]> = {};
  years.slice(1).forEach((y, i) => {
    const change = values[i + 1] - values[i], rows: Step[] = [];
    if (y === jump) {
      const parts = c.debt_outlook.jump.parts.map((p) => ({ ...p, value: printedAmount(p.printed) })), small = (v: number) => Math.abs(v) < SMALL;
      for (const p of parts.filter((x) => x.loan && !small(x.value))) rows.push({ label: p.short, value: p.value, note: `Approved in 2026: ${p.loan!.what}.`,
        href: `/town-meeting/${p.loan!.article.meeting}/${p.loan!.article.num}`, linkText: "The vote" });
      const bundle = (label: string, ps: typeof parts) => { if (ps.length) rows.push({ label: ps.length > 1 ? label : ps[0].short, value: ps.reduce((s, p) => s + p.value, 0),
        note: ps.length > 1 ? `${ps.map((p) => p.short).join(", ")}.` : undefined, href: "#debt-rise", linkText: "One by one" }); };
      bundle("Smaller new loans, approved in 2026", parts.filter((p) => p.loan && small(p.value)));
      bundle("Older borrowing that ends", parts.filter((p) => !p.loan));
    } else if (dp.years.includes(y)) {
      const ended = (debt?.active ?? []).filter((r) => r.payoff === y - 1).map((r) => ({ name: r.name, last: r.principal * (1 + (r.rate ?? 0)) }));
      const early = y === c.debt_outlook.years[0] ? at(dp.approved_unbonded.values, y) - at(dp.approved_unbonded.values, y - 1) : 0;
      if (early) rows.push({ label: dp.approved_unbonded.label, value: early, note: "Approved, but not yet borrowed for in March 2026. The Neary roof has since come in about $1.67 million under what was approved.", href: dp.approved_unbonded.since.cite.href, linkText: "Meeting summary" });
      // The road payments start a year later in the December totals, so the March road rows are used only after the jump.
      if (y > jump) {
        const up = at(roads.total, y) - at(roads.total, y - 1), stage = roads.phases.findIndex((p) => !at(p.values, y - 1) && at(p.values, y) > 0);
        rows.push(up > 0 ? { label: stage >= 0 ? `Road work, stage ${stage + 1}` : "Road work", value: up, note: "Approved in 2026 and borrowed in stages. Each stage adds a payment.", href: "#roads-loan", linkText: "The stages" }
          : { label: "Road loans are paid down", value: up });
      }
      for (const e of ended) rows.push({ label: `${e.name}: paid off`, value: -e.last, note: `Its last payment is about ${fy(y - 1)}, by our estimate.` });
      // The 2026 school loans are left out before the jump: the March plan starts them a year earlier than the December totals do.
      const rest = [dp.bonded, ...(y > jump ? [dp.atm_2026.values, dp.approved_unbonded.values] : [])];
      const others = rest.reduce((s, v) => s + at(v, y) - at(v, y - 1), 0) + ended.reduce((s, e) => s + e.last, 0);
      // A rise here has no reason in the plan, so it stays in "Not itemized".
      if (others < 0) rows.push({ label: "Other approved loans", value: others, note: "Interest falls as each loan is paid down." });
    }
    const rest = change - rows.reduce((s, r) => s + r.value, 0);
    if (Math.abs(rest) >= 500) rows.push({ label: "Not itemized", value: rest,
      note: y > dp.years.at(-1)! ? "The March plan stops at FY36, so nothing breaks this year down. Older loans are being paid off."
        : y === jump ? "The difference between the listed items and the total. The slide doesn't explain it."
        : "The pieces above are from the March 2026 plan. The December totals don't quite match them, and don't say why." });
    out[y] = rows;
  });
  return out;
}

/**
 * Approved in 2026 with no long-term rate on record yet: the roads and sidewalks in their stages, and the school loans whose length
 * the town printed. The December totals already hold their payments at the planning rate, so only a change in rate uses these. The
 * stages follow the March plan, a year later, as the December totals start them.
 */
export function unlockedLoans(plan: MoneyPlan): Omit<Loan, "rate">[] {
  const c = plan.capital, bond = jumpYear(plan) - 1, roads = c.roads.payments, [a, b, ...later] = roads.phases;
  const road = (id: string, name: string, amount: number, fy: number) => ({ id, name, amount, fy, term: roads.term });
  return [road("roads-1", "Road loan, stages 1 and 2", a.amount + b.amount, bond), road("sidewalks", "Sidewalk loan", roads.sidewalks.amount, bond), ...later.map((p, i) => road(`roads-${i + 3}`, `Road loan, stage ${i + 3}`, p.amount, bond + 1 + i)),
    ...c.debt_outlook.jump.parts.flatMap((p) => (p.loan?.years && p.loan.id !== "roads" ? [{ id: p.loan.id, name: p.short, amount: p.loan.amount, fy: bond, term: p.loan.years }] : []))];
}

/**
 * The approved payments carried on past the last total the town prints (`printedTo`), until the last loan is repaid. Our estimate: loans being
 * repaid now run off at this year's principal, the 2026 loans on their own terms, and what is left of the last printed total (the Neary roof,
 * culverts and small loans) as one 20-year loan first paid in the outlook's first year. It meets the printed total exactly in `printedTo`.
 */
export function approvedLongRun(plan: MoneyPlan, debt: ReturnType<typeof getDebt>): { years: number[]; values: number[]; steps: Record<number, Step[]>; printedTo: number } {
  const { years, values } = approvedPayments(plan), steps = approvedSteps(plan, debt), printedTo = years.at(-1)!, rate = plan.capital.proposed.rate, TERM = 20;
  const old = (debt?.active ?? []).filter((r) => r.balance && r.principal > 0).map((r) => ({ name: r.name, pay: (y: number) => { const owed = r.balance! - r.principal * (y - debt!.year); return owed > 1 ? Math.min(r.principal, owed) + owed * (r.rate ?? 0) : 0; } }));
  const fresh = unlockedLoans(plan).map((l) => ({ name: l.name, pay: (y: number) => payment({ ...l, rate }, y) }));
  const at = (ls: typeof old, y: number) => ls.reduce((s, l) => s + l.pay(y), 0);
  const one = { amount: 1, fy: plan.capital.debt_outlook.years[0] - 1, term: TERM, rate }, left = Math.max(0, values.at(-1)! - at(old, printedTo) - at(fresh, printedTo)) / payment(one, printedTo);
  const all = [...old, ...fresh, { name: "Neary School roof, culverts and small loans", pay: (y: number) => left * payment(one, y) }];
  for (let y = printedTo + 1; y < printedTo + 40; y++) {
    const total = at(all, y), ended = all.filter((l) => l.pay(y - 1) > 0 && !l.pay(y));
    const lower = total - at(all, y - 1) + at(ended, y - 1);
    steps[y] = [...ended.map((l) => ({ label: `${l.name}: paid off`, value: -l.pay(y - 1), note: `Its last payment is about ${fy(y - 1)}, by our estimate.` })),
      ...(Math.abs(lower) >= 500 ? [{ label: "Interest falls on approved loans", value: lower }] : [])];
    years.push(y); values.push(total);
    if (!total) break;
  }
  return { years, values, steps, printedTo };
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
