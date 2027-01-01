/**
 * What waiting does to one building project's price, shared by /borrowing/waiting and its tool in the browser. Loans use `payment` from
 * borrowing-shared.ts, so this page and /borrowing can't disagree. Rules: docs/cost-of-waiting-design.md.
 */
/** `cost` = the price if the town builds now; `years` = how long it waits; `growth` and `share` in percent; `extras` = dollars a wait costs beside the price. */
export type Wait = { cost: number; years: number; growth: number; share: number; extras?: number };

/** The price after waiting. */
export const priceLater = (cost: number, years: number, growth: number) => cost * (1 + growth / 100) ** years;
/** Dollars of a later year in today's money, when prices in general rise `inflation` percent a year. */
export const inTodaysMoney = (usd: number, years: number, inflation: number) => usd / (1 + inflation / 100) ** years;
/** The state's share that exactly makes up for the higher price, in percent. `extras` = other costs of waiting, as a part of today's cost (0 to 1). */
export const shareNeeded = (years: number, growth: number, extras = 0) => Math.max(0, 100 * (1 - (1 - extras) / (1 + growth / 100) ** years));
/** How many years of price growth (after any `extras`) use up the state's share. Infinite when prices don't rise, 0 when there is nothing left to use up. */
export function yearsCovered(share: number, growth: number, extras = 0): number {
  const room = (1 - extras) / (1 - Math.min(share, 99.999) / 100);
  return room <= 1 ? 0 : growth <= 0 ? Infinity : Math.log(room) / Math.log(1 + growth / 100);
}

/** Both choices side by side. `extras` are spent during the wait in today's dollars; the state doesn't share them. */
export function compare(w: Wait, inflation: number) {
  const extras = w.extras ?? 0, price = priceLater(w.cost, w.years, w.growth), state = (price * w.share) / 100, town = price - state;
  return { price, state, town, extras, total: town + extras, diff: town + extras - w.cost,
    /** The same difference in today's money. */ realDiff: inTodaysMoney(town, w.years, inflation) + extras - w.cost,
    /** What the town pays if it waits and the state says no. */ refused: price + extras };
}

export type Verdict = "more" | "less" | "same" | "depends";
/** Which choice costs the town less. "depends" when plain dollars and today's money disagree; "same" when both are within 1% of the cost. */
export function verdict(r: { diff: number; realDiff: number }, cost: number): Verdict {
  const near = cost * 0.01, side = (n: number) => (Math.abs(n) < near ? 0 : Math.sign(n)), a = side(r.diff), b = side(r.realDiff);
  if (!a && !b) return "same";
  return a >= 0 && b >= 0 ? "more" : a <= 0 && b <= 0 ? "less" : "depends";
}
