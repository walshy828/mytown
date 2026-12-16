/**
 * Plain findings and series from the DLS Municipal Databank reports that are not in town-numbers.ts: Proposition 2½ votes,
 * the business share of the levy, long-term debt, stabilization funds, and the state's cherry sheets.
 * Pure functions over the fiscal-metrics map and the vote rows (no DB), so the sentences can't drift from the charts.
 * Units to remember: the debt and stabilization "% of budget" figures are fractions (0.036 = 3.6%); the levy shares are percents (15.7).
 */
import { FORMATS } from "./fmt";
import type { Fiscal, FiscalPt } from "./town-numbers";

const { usd, fullUsd } = FORMATS;
const series = (fiscal: Fiscal, name: string) => (fiscal.get(name) ?? []).filter((p) => Number.isFinite(p.value)).sort((a, b) => a.fiscal_year - b.fiscal_year);
const positive = (pts: FiscalPt[]) => pts.filter((p) => p.value > 0);
const fy2 = (n: number) => `FY${String(n).slice(2)}`;
const at = (pts: FiscalPt[], fy: number) => pts.find((p) => p.fiscal_year === fy);
/** The point about ten years before the latest (exact year if present, else the earliest on record). */
function tenYearsBack(pts: FiscalPt[]): FiscalPt | undefined {
  const now = pts.at(-1);
  if (!now || pts.length < 2) return undefined;
  return pts.find((p) => p.fiscal_year === now.fiscal_year - 10) ?? (pts[0].fiscal_year < now.fiscal_year ? pts[0] : undefined);
}
const change = (now: number, then: number) => `${now >= then ? "up" : "down"} ${Math.round(Math.abs((now / then - 1) * 100))}%`;

// ---------- Proposition 2½ votes ----------

export type Prop25Kind = "override" | "underride" | "debt_exclusion" | "capital_exclusion";
export type Prop25Vote = {
  id: number; kind: Prop25Kind; fiscal_year: number | null; vote_date: string; description: string; department: string | null;
  won: boolean; yes: number | null; no: number | null; amount: number | null;
};

export const VOTE_KIND: Record<Prop25Kind, { label: string; gloss: string }> = {
  override: { label: "Override", gloss: "a permanent raise of the tax limit" },
  underride: { label: "Underride", gloss: "a permanent cut of the tax limit" },
  debt_exclusion: { label: "Debt exclusion", gloss: "extra taxes only while a loan is repaid" },
  capital_exclusion: { label: "Capital exclusion", gloss: "extra taxes for one year for a one-time purchase" },
};

const SMALL = new Set(["and", "or", "of", "for", "the", "to", "a", "an", "in", "at", "on", "by", "with", "as", "from"]);
const ACRO: Record<string, string> = { gis: "GIS", dpw: "DPW", mbta: "MBTA", tri: "TRI", hs: "High School" };

/** "PURCHASE TWO POLICE CRUISERS" / "Purchase Two Police Cruisers" -> "Purchase two police cruisers"; the state's
 *  abbreviations for Algonquin are spelled out. Names (Neary, Woodward) keep their capitals. */
export function tidyVoteText(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim().replace(/alg(onquin|onquiin)?\.?\s*reg(ional|\.)?\s*h(igh|\.)?\s*s(chool|\.)?/i, "Algonquin Regional High School");
  s = s.replace(/\s*\/\s*/g, " / ").replace(/\.$/, "");
  if (!/[a-z]/.test(s)) s = s.toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const words = s.split(" ");
  const titled = words.length > 2 && words.filter((w) => /^[A-Z]/.test(w)).length >= words.length * 0.8;
  return words.map((w, i) => {
    const bare = w.toLowerCase().replace(/[^a-z]/g, "");
    if (ACRO[bare] && w.length <= 4) return ACRO[bare];
    return titled && i > 0 && SMALL.has(bare) ? w.toLowerCase() : w;
  }).join(" ");
}

/** "May 12, 2026"; the state records many old votes only to the month (the 1st), shown as "May 1989". */
export function voteDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return d === 1 && y < 2000 ? `${month} ${y}` : `${month} ${d}, ${y}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function votesFinding(votes: Prop25Vote[]): string | null {
  if (!votes.length) return null;
  const sorted = [...votes].sort((a, b) => b.vote_date.localeCompare(a.vote_date));
  const won = votes.filter((v) => v.won).length;
  const first = sorted.at(-1)!.vote_date.slice(0, 4);
  let s = `Since ${first}, Southborough voters have decided ${votes.length} ballot questions to go beyond the Proposition 2½ limit and approved ${won} of them.`;
  const over = votes.filter((v) => v.kind === "override");
  if (over.length) {
    const lastOver = [...over].sort((a, b) => b.vote_date.localeCompare(a.vote_date))[0];
    s += ` Overrides, which raise the limit for good, passed ${over.filter((v) => v.won).length} of ${over.length}; the last override vote was in ${lastOver.vote_date.slice(0, 4)}.`;
  }
  const day = sorted[0].vote_date;
  const latest = sorted.filter((v) => v.vote_date === day);
  const lw = latest.filter((v) => v.won).length;
  const kinds = [...new Set(latest.map((v) => VOTE_KIND[v.kind].label.toLowerCase()))].join(" and ");
  s += ` The latest vote, on ${voteDate(day)}, ${latest.length === 1 ? `${lw ? "approved" : "turned down"} a ${kinds}` : lw === latest.length ? `approved all ${latest.length} ${kinds}s` : `approved ${lw} of ${plural(latest.length, kinds)}`}`;
  s += latest.length <= 4 ? `: ${latest.map((v) => tidyVoteText(v.description)).join("; ")}.` : ".";
  return s;
}

// ---------- business share of the levy ----------

export function businessShare(fiscal: Fiscal): { now: FiscalPt; then?: FiscalPt; pts: FiscalPt[] } | null {
  const pts = positive(series(fiscal, "levies-by-class:cip-levy-as-a-of-total"));
  const now = pts.at(-1);
  return now ? { now, then: tenYearsBack(pts), pts } : null;
}

// ---------- long-term debt ----------

const DEBT = "long-term-debt:total-outstanding-debt-schedule-a-part-10";
export const debtSeries = (fiscal: Fiscal) => positive(series(fiscal, DEBT));
export const debtPerCapita = (fiscal: Fiscal) => positive(series(fiscal, "long-term-debt:outstanding-debt-per-capita"));
/** Debt payments as a share of the budget, in percent (the report gives a fraction). */
export const debtServicePct = (fiscal: Fiscal): FiscalPt[] => positive(series(fiscal, "long-term-debt:debt-service-as-a-of-budget")).map((p) => ({ ...p, value: p.value * 100 }));
export const debtEqvPct = (fiscal: Fiscal): FiscalPt[] => positive(series(fiscal, "long-term-debt:outstanding-debt-as-a-of-eqv")).map((p) => ({ ...p, value: p.value * 100 }));

export function debtFinding(fiscal: Fiscal): string | null {
  const debt = debtSeries(fiscal), now = debt.at(-1);
  if (!now) return null;
  const then = tenYearsBack(debt), per = at(debtPerCapita(fiscal), now.fiscal_year), svc = at(debtServicePct(fiscal), now.fiscal_year);
  let s = `The town owes ${usd(now.value)} in long-term debt (${fy2(now.fiscal_year)})${per ? `, ${fullUsd(per.value)} for every resident` : ""}`;
  if (then) s += `, ${change(now.value, then.value)} from ${usd(then.value)} in ${fy2(then.fiscal_year)}`;
  s += ".";
  if (svc) s += ` Paying it off takes ${svc.value.toFixed(1)}% of the budget.`;
  return s;
}

// ---------- stabilization funds ----------

export const stabilizationSeries = (fiscal: Fiscal) => positive(series(fiscal, "stabilization:total-stabilization-fund-balance"));
export const stabilizationPct = (fiscal: Fiscal): FiscalPt[] => positive(series(fiscal, "stabilization:total-stabilization-as-of-budget")).map((p) => ({ ...p, value: p.value * 100 }));

export function stabilizationFinding(fiscal: Fiscal): string | null {
  const bal = stabilizationSeries(fiscal), now = bal.at(-1);
  if (!now) return null;
  const pct = at(stabilizationPct(fiscal), now.fiscal_year), then = tenYearsBack(bal);
  return `The stabilization (rainy-day) fund holds ${usd(now.value)} in ${fy2(now.fiscal_year)}${pct ? `, ${pct.value.toFixed(1)}% of the budget` : ""}${then ? `, ${change(now.value, then.value)} from ${usd(then.value)} in ${fy2(then.fiscal_year)}` : ""}.`;
}

// ---------- cherry sheets ----------

const CH = "cherry-sheets:";
const isTotalLine = (slug: string) => /^(sub-)?total/.test(slug);
const lineNames = (fiscal: Fiscal, kind: "receipts" | "charges") =>
  [...fiscal.keys()].filter((k) => k.startsWith(`${CH}${kind}:`)).map((k) => k.slice(`${CH}${kind}:`.length));

/** Total aid in (receipts) and charges out, by year: the report's own total rows, else the sum of the lines. */
function cherryTotal(fiscal: Fiscal, kind: "receipts" | "charges"): FiscalPt[] {
  const totalKey = kind === "receipts" ? "total-estimated-receipts" : "total-estimated-charges";
  const own = series(fiscal, `${CH}${kind}:${totalKey}`);
  if (own.length) return own;
  const sums = new Map<number, number>();
  for (const name of lineNames(fiscal, kind).filter((n) => !isTotalLine(n)))
    for (const p of series(fiscal, `${CH}${kind}:${name}`)) sums.set(p.fiscal_year, (sums.get(p.fiscal_year) ?? 0) + p.value);
  return [...sums].sort((a, b) => a[0] - b[0]).map(([fiscal_year, value]) => ({ fiscal_year, value }));
}

export type CherryYear = { fy: number; receipts: number; charges: number; net: number };
export function cherryYears(fiscal: Fiscal): CherryYear[] {
  const r = cherryTotal(fiscal, "receipts"), c = cherryTotal(fiscal, "charges");
  return r.filter((p) => p.value > 0).map((p) => { const ch = at(c, p.fiscal_year)?.value ?? 0; return { fy: p.fiscal_year, receipts: p.value, charges: ch, net: p.value - ch }; });
}
export const chapter70 = (fiscal: Fiscal) => positive(series(fiscal, `${CH}receipts:chapter-70`));

export function cherryFinding(years: CherryYear[], ch70: FiscalPt[]): string | null {
  const now = years.at(-1);
  if (!now) return null;
  const then = tenYearsBack(years.map((y) => ({ fiscal_year: y.fy, value: y.net })));
  const c70 = at(ch70, now.fy);
  let s = `The state's cherry sheet for ${fy2(now.fy)} lists ${usd(now.receipts)} of aid coming to the town and ${usd(now.charges)} of charges going back, a net ${usd(now.net)}.`;
  if (c70) s += ` Chapter 70 school aid is ${usd(c70.value)} of it (${Math.round((100 * c70.value) / now.receipts)}%).`;
  if (then) s += ` Net aid is ${change(now.net, then.value)} from ${usd(then.value)} in ${fy2(then.fiscal_year)}.`;
  return s;
}

const WORD: Record<string, string> = { sba: "SBA", mbta: "MBTA", mapc: "MAPC", vbs: "VBS", dpw: "DPW", rmv: "RMV", strap: "STRAP" };
/** "school-choice-sending-tuition" -> "School choice sending tuition". */
export function lineLabel(slug: string): string {
  const s = slug.replace(/^(sub-total|total)-?/, (m) => (m.startsWith("sub") ? "Subtotal: " : "Total ")).replace(/-/g, " ").replace(/\s+/g, " ").trim();
  const t = s.split(" ").map((w) => WORD[w] ?? w).join(" ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export type CherryLine = { label: string; value: number; total?: boolean };
/** Every non-zero line for one year, then its totals; for the Research table. */
export function cherryLines(fiscal: Fiscal, fy: number, kind: "receipts" | "charges"): CherryLine[] {
  const rows = lineNames(fiscal, kind).flatMap((n) => { const v = at(series(fiscal, `${CH}${kind}:${n}`), fy)?.value; return v ? [{ n, v }] : []; });
  const lines = rows.filter((r) => !isTotalLine(r.n)).sort((a, b) => b.v - a.v).map((r) => ({ label: lineLabel(r.n), value: r.v }));
  const totals = rows.filter((r) => /^total-estimated/.test(r.n)).map((r) => ({ label: kind === "receipts" ? "Total aid to the town" : "Total charges to the town", value: r.v, total: true }));
  return [...lines, ...totals];
}
