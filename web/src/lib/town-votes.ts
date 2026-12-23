/**
 * The counts behind /town-meeting/votes (docs/town-record-design.md). Counts and dollars only, no conclusions.
 * No database here.
 */
import { isRoutine, type RecordRow, type Result, resultOf } from "./town-record-shared";

export type Board = "select_board" | "advisory";
export type Stance = "support" | "not_support";
export type Outcome = Exclude<Result, "unknown">;
export const OUTCOMES: Outcome[] = ["passed", "failed", "postponed"];

const spendOf = (r: RecordRow) => r.money.filter((l) => l.use === "spend").reduce((t, l) => t + l.amount, 0);
export const isBudget = (r: RecordRow) => r.kind === "operating_budget";

/** Articles and dollars. Dollars leave the operating budget out: it is many times everything else. */
export type Tally = { count: number; dollars: number };
export const tally = (rows: RecordRow[]): Tally => ({ count: rows.length, dollars: rows.reduce((t, r) => t + (isBudget(r) ? 0 : spendOf(r)), 0) });

export function follow(rows: RecordRow[], board: Board, stance: Stance): Record<Outcome, Tally> {
  const mine = rows.filter((r) => !isRoutine(r) && r[board] === stance);
  return Object.fromEntries(OUTCOMES.map((o) => [o, tally(mine.filter((r) => resultOf(r) === o))])) as Record<Outcome, Tally>;
}

/** One board said support and the other not support. */
export const split = (rows: RecordRow[]) => rows.filter((r) => !isRoutine(r)
  && ((r.select_board === "support" && r.advisory === "not_support") || (r.select_board === "not_support" && r.advisory === "support")));

export type Group = "Money" | "Bylaws" | "Everything else";
export const groupOf = (r: RecordRow): Group =>
  ["zoning_bylaw", "general_bylaw", "home_rule"].includes(r.kind) ? "Bylaws"
    : spendOf(r) > 0 || ["capital", "cpa", "borrowing", "transfer", "operating_budget"].includes(r.kind) ? "Money" : "Everything else";

/** Where the town went the other way: passed although a board said no, or failed although one said yes. */
export function against(rows: RecordRow[], passed: boolean): { group: Group; rows: RecordRow[] }[] {
  const stance: Stance = passed ? "not_support" : "support";
  const mine = rows.filter((r) => !isRoutine(r) && resultOf(r) === (passed ? "passed" : "failed")
    && (r.select_board === stance || r.advisory === stance));
  return (["Money", "Bylaws", "Everything else"] as const).map((group) => ({ group, rows: mine.filter((r) => groupOf(r) === group) }))
    .filter((g) => g.rows.length);
}

export type SourceRow = { source: string; budget: number; other: number };
/** What passed articles spend, by where the money comes from. Savings, caps and cancellations are not spending. */
export function bySource(rows: RecordRow[]): SourceRow[] {
  const by = new Map<string, SourceRow>();
  for (const r of rows) {
    if (resultOf(r) !== "passed") continue;
    for (const l of r.money) {
      if (l.use !== "spend") continue;
      const row = by.get(l.source) ?? { source: l.source, budget: 0, other: 0 };
      row[isBudget(r) ? "budget" : "other"] += l.amount;
      by.set(l.source, row);
    }
  }
  return [...by.values()].sort((a, b) => b.budget + b.other - (a.budget + a.other));
}

export const approved = (rows: RecordRow[], use: "save" | "rescind") => rows.filter((r) => resultOf(r) === "passed")
  .reduce((t, r) => t + r.money.filter((l) => l.use === use).reduce((s, l) => s + l.amount, 0), 0);

/** The same ask brought back: hand-matched in content/town-meeting/returns.json, refs are "tm_key#article". */
export type Ask = { ask: string; refs: string[] };
export function returns(rows: RecordRow[], asks: Ask[]) {
  const by = new Map(rows.map((r) => [`${r.tm_key}#${r.num}`, r]));
  return asks.flatMap(({ ask, refs }) => {
    const tries = refs.map((ref) => by.get(ref)).filter((r): r is RecordRow => !!r)
      .sort((a, b) => a.meeting_date.localeCompare(b.meeting_date));
    return tries.length === refs.length ? [{ ask, tries, last: resultOf(tries[tries.length - 1]) }] : [];
  });
}
