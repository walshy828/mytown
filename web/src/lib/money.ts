import { citeHref } from "./source";
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { q, TOWN } from "./db";

/** Written by `python -m towndigest.money` from the town's budget detail and audited statements (see worker/towndigest/money.py). */
type Source = { document_id: number; title: string; url: string; page: number; excluded_page?: number };
type RevRow = { section: "revenue" | "charges" | "town" | "school" | "total"; label: string; values: number[]; occ?: number };
type DebtProject = {
  code: string; name: string; issue: number; principal: number[]; interest: number[]; excluded: "town" | "school" | null;
  estimate: { rate: number | null; balance: number; payoff_fy: number; years_left: number } | null;
};
type MoneyFile = {
  revcap: { years: number[]; rows: RevRow[]; source: Source };
  debt: { years: number[]; projects: DebtProject[]; source: Source };
  future_payments?: { rows: { years: string; from: number; to: number; principal: number; interest: number }[]; source: Source };
};

const FILE = path.join(process.cwd(), "content", "money", "money.json");

const load = cache((): MoneyFile | null => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
});

/** A Money-page source opens in the site's reader at that page (or the original file when we don't hold its text). */
export const srcUrl = (s: { url: string; page: number; document_id?: number | null }) =>
  s.document_id ? citeHref({ doc: s.document_id, page: s.page }) : citeHref({ url: s.url, page: s.page });

export type Driver = { label: string; note: string; from: number; to: number; change: number };

export type Outlook = {
  years: number[];
  first: number; last: number;           // index of the first approved year shown in the driver comparison, and the last outlook year
  revenue: number[]; spending: number[]; balance: number[]; levyLimit: number[]; taxRate: number[];
  excludedDebt: number[]; assessedThousands: number[];
  spendingDrivers: Driver[]; revenueDrivers: Driver[];
  source: Source;
};

/** Labels follow Town by the numbers' groups (lib/town-numbers.ts SPENDING_GROUPS) where the revenue sheet allows: it
 * doesn't split town departments into public safety, public works and general government, so they stay together. */
const SPEND_GROUPS: { label: string; note: string; match: (r: RevRow) => boolean }[] = [
  { label: "Education", note: "Southborough K-8, Algonquin regional and Assabet", match: (r) => r.label === "SCHOOLS BUDGET" },
  { label: "Fixed costs (benefits, insurance)", note: "Health insurance, pensions and Medicare for town and school staff, and liability insurance", match: (r) => r.label === "EMPLOYEE BENEFITS" || /LIABILITY/.test(r.label) },
  { label: "Debt service", note: "Paying back money borrowed for buildings, roads, trucks and land", match: (r) => /DEBT & INTEREST|LEASE DEBT/.test(r.label) },
  { label: "Town departments", note: "Public safety, public works, general government, library, recreation and the rest", match: (r) => r.label === "TOWN BUDGET" },
  { label: "Capital and one-off articles", note: "Vehicles, equipment and building work paid in cash, and other articles voted at Town Meeting", match: (r) => /CAPITAL ARTICLES|BUDGET ARTICLES/.test(r.label) },
  { label: "State charges and reserves", note: "County and state assessments, and the overlay for abatements", match: (r) => r.section === "charges" && !r.label.startsWith("TOTAL") },
];

const REV_GROUPS: { label: string; note: string; match: (r: RevRow) => boolean }[] = [
  // The sheet lists LEVY twice: last year's limit, then this year's after the 2½% and new growth.
  { label: "Property tax within the limit", note: "The 2½% yearly increase plus taxes on new construction", match: (r) => r.label === "LEVY" && r.occ === 1 },
  { label: "Property tax for excluded debt", note: "Voter-approved borrowing paid on top of the limit", match: (r) => r.label === "DEBT-CAP EXEMPT" },
  { label: "State aid", note: "Chapter 70 school aid and unrestricted local aid", match: (r) => r.label === "LOCAL AID" },
  { label: "Fees and excise", note: "Motor vehicle excise, permits, fees and interest", match: (r) => r.label === "LOCAL RECEIPTS" },
  { label: "One-time money", note: "Free cash, Community Preservation funds and other reserves", match: (r) => /FREE CASH|COMM. PRESERV|OTHER AVAILABLE/.test(r.label) },
];

function sum(rows: RevRow[], i: number) { return rows.reduce((a, r) => a + r.values[i], 0); }

export const getOutlook = cache((): Outlook | null => {
  const f = load();
  if (!f) return null;
  const { years, source } = f.revcap;
  const rows = f.revcap.rows.map((r, i, all) => ({ ...r, occ: all.slice(0, i).filter((x) => x.label === r.label && x.section === r.section).length }));
  const row = (label: string) => rows.find((r) => r.label === label)?.values ?? years.map(() => 0);
  // The whole sheet: from the oldest year shown (an actual budget) to the newest (the outlook).
  const first = 0, last = years.length - 1;
  const drivers = (groups: { label: string; note: string; match: (r: RevRow) => boolean }[], pool: RevRow[]): Driver[] =>
    groups.map((g) => {
      const rs = pool.filter(g.match);
      const from = sum(rs, first), to = sum(rs, last);
      return { label: g.label, note: g.note, from, to, change: to - from };
    }).filter((d) => d.from || d.to).sort((a, b) => b.change - a.change);
  return {
    years, first, last,
    revenue: row("TOTAL REVENUE"), spending: row("TOTAL EXPENDITURES"), balance: row("LEVY BALANCE"),
    levyLimit: row("TOTAL LEVY LIMIT"), taxRate: row("TAX RATE"), excludedDebt: row("DEBT-CAP EXEMPT"),
    assessedThousands: row("ASSESSED VALUE"),
    spendingDrivers: drivers(SPEND_GROUPS, rows.filter((r) => ["town", "school", "charges"].includes(r.section))),
    revenueDrivers: drivers(REV_GROUPS, rows.filter((r) => r.section === "revenue")),
    source,
  };
});

export type DebtRow = {
  name: string; payment: number; principal: number; interest: number; excluded: "town" | "school" | null;
  payoff: number | null; balance: number | null; rate: number | null; history: { fy: number; principal: number; interest: number }[];
  what: string;
  project: string;   // the project this bond pays for ("Public Safety Complex")
  bond: string;      // which bond it is, within the project ("issued May 2018", "first bond")
};

/** One project, which may have been borrowed for in several bonds. */
export type DebtProjectRow = {
  name: string; what: string; payment: number; balance: number | null; payoff: number | null;
  excluded: "town" | "school" | null; bonds: DebtRow[];
  /** The project's yearly payment from this year to its last, dropping as each bond is paid off (this year's payment per bond). */
  steps: { fy: number; payment: number }[];
};

const DATED = /\s+((?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?\s+20\d\d)$/i;

/** Plain-English "what is this" for the project names the Treasurer uses. */
const WHAT: [RegExp, string][] = [
  [/public safety complex/i, "The town's police and fire headquarters"],
  [/breakneck/i, "Cleaning up the old farm dump on Breakneck Hill conservation land, under a state order"],
  [/neary/i, "Renovations at the Neary School"],
  [/ladder/i, "A new aerial ladder truck to replace Tower 21"],
  [/fire tender/i, "A fire department water tender truck"],
  [/fire truck/i, "A fire engine"],
  [/ps radios/i, "Portable radios for police and fire"],
  [/boiler/i, "A new school boiler"],
  [/dpw trailer/i, "A transfer-station trailer for Public Works"],
  [/dpw tractor/i, "A sidewalk tractor for Public Works"],
  [/mwra|title v/i, "An interest-free state loan (Title V septic program)"],
];

export const getDebt = cache(() => {
  const f = load();
  if (!f) return null;
  const { years, projects, source } = f.debt;
  const n = years.length - 1;
  const ORDINAL = ["first", "second", "third", "fourth"];
  const rows: DebtRow[] = projects.map((p) => {
    const dated = p.name.match(DATED);
    const project = dated ? p.name.slice(0, dated.index).trim() : p.name;
    const twins = projects.filter((x) => x.name === p.name).length > 1;
    const bond = dated ? `issued ${dated[1]}` : twins ? `${ORDINAL[p.issue - 1] ?? `#${p.issue}`} bond` : "";
    return {
      name: twins ? `${p.name} (${bond})` : p.name, project, bond,
      principal: p.principal[n], interest: p.interest[n], payment: p.principal[n] + p.interest[n],
      excluded: p.excluded, payoff: p.estimate?.payoff_fy ?? null, balance: p.estimate?.balance ?? null, rate: p.estimate?.rate ?? null,
      history: years.map((fy, i) => ({ fy, principal: p.principal[i], interest: p.interest[i] })),
      what: WHAT.find(([re]) => re.test(p.name))?.[1] ?? "",
    };
  });
  const year = years[n];
  const active = rows.filter((r) => r.payment > 0).sort((a, b) => b.payment - a.payment);
  const paidOff = rows.filter((r) => r.payment === 0);

  const groups = new Map<string, DebtRow[]>();
  for (const r of active) groups.set(r.project, [...(groups.get(r.project) ?? []), r]);
  const grouped: DebtProjectRow[] = [...groups.entries()].map(([name, bonds]) => {
    const known = bonds.every((b) => b.payoff);
    const last = Math.max(year, ...bonds.map((b) => b.payoff ?? year));
    const steps = Array.from({ length: last - year + 1 }, (_, i) => year + i)
      .map((fy) => ({ fy, payment: bonds.filter((b) => (b.payoff ?? year) >= fy).reduce((a, b) => a + b.payment, 0) }));
    const balances = bonds.map((b) => b.balance);
    return {
      name, what: bonds[0].what, bonds: [...bonds].sort((a, b) => (a.payoff ?? 0) - (b.payoff ?? 0)),
      payment: bonds.reduce((a, b) => a + b.payment, 0),
      balance: balances.every((x) => x !== null) ? balances.reduce((a, b) => a! + b!, 0) : null,
      payoff: known ? last : null,
      excluded: bonds.find((b) => b.excluded)?.excluded ?? null,
      steps,
    };
  }).sort((a, b) => b.payment - a.payment);

  return { year, projects: grouped, active, paidOff, source, future: f.future_payments ?? null };
});

/** The average single-family home's value and tax bill (DLS Databank), for "what it means for you". */
export const getAverageHome = cache(async () => {
  const rows = await q<{ metric: string; fiscal_year: number; value: number }>(
    `SELECT metric, fiscal_year, value::float8 AS value FROM fiscal_metrics
      WHERE town_slug=$1 AND metric IN ('average-single-family-tax-bill:average-single-family-value','average-single-family-tax-bill:single-family-tax-bill')
      ORDER BY fiscal_year`, [TOWN]);
  const series = (m: string) => rows.filter((r) => r.metric.endsWith(m));
  const value = series("average-single-family-value"), bill = series(":single-family-tax-bill");
  const lv = value.at(-1), lb = bill.at(-1), pb = bill.at(-2);
  return lv && lb ? { fy: lb.fiscal_year, value: lv.value, bill: lb.value, prevBill: pb?.value ?? null, prevFy: pb?.fiscal_year ?? null,
    bills: bill.map((b) => ({ fy: b.fiscal_year, value: b.value })) } : null;
});

/** Dollars a year on a home of `homeValue`, for `amount` raised on a tax base of `assessedThousands` ($1,000s). */
export const perHome = (amount: number, assessedThousands: number, homeValue: number) =>
  assessedThousands > 0 ? (amount / (assessedThousands * 1000)) * homeValue : 0;
