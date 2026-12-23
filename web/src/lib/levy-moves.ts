/**
 * What changed the total property tax levy each year, from the state's levy limit report:
 *   levy = limit before exclusions + debt and capital excluded from it − room left unused
 * so each year's change splits exactly into the 2.5% increase, the rest of the limit's growth (new construction, and any
 * override), the change in what's outside the limit, and the change in unused room. No database here.
 */
import type { FiscalPoint } from "./dashboard";

export type Move = {
  year: number; levy: number; change: number; allowed: number; growth: number; outside: number; room: number;
  unused: number; bill: number | null;
};

/** Town elections are recorded from 2013, so from this year on "no override was on the ballot" can be checked. */
const FIRST = 2014;

export function levyMoves(fiscal: Map<string, FiscalPoint[]>): Move[] {
  const at = (name: string) => new Map((fiscal.get(name) ?? []).map((p) => [p.fiscal_year, p.value]));
  const levy = at("levy-limit:total-tax-levy"), base = at("levy-limit:levy-limit-w-o-debt-and-capital-exclusions");
  const max = at("levy-limit:maximum-levy-limit"), bill = at("average-single-family-tax-bill:single-family-tax-bill");
  const have = (y: number) => [levy, base, max].every((m) => (m.get(y) ?? 0) > 0);
  return [...levy.keys()].filter((y) => y >= FIRST && have(y) && have(y - 1)).sort((a, b) => a - b).map((y) => {
    const unused = (n: number) => max.get(n)! - levy.get(n)!;
    const outside = (n: number) => max.get(n)! - base.get(n)!;
    const allowed = base.get(y - 1)! * 0.025;
    return {
      year: y, levy: levy.get(y)!, change: levy.get(y)! - levy.get(y - 1)!, allowed,
      growth: base.get(y)! - base.get(y - 1)! - allowed,
      outside: outside(y) - outside(y - 1), room: unused(y - 1) - unused(y), unused: unused(y),
      bill: bill.get(y) ?? null,
    };
  });
}
