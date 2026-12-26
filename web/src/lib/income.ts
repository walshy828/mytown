import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";

/**
 * Where the town's money comes from: the budget recap's revenue lines (FY18 on), the tax rate by class, the
 * Schedule A revenue lines, and the Assessors' new-growth report. Everything here is read from fiscal_metrics
 * except LA13_FY27, which is transcribed from a scanned state form (source noted next to it).
 */

type Row = { metric: string; fiscal_year: number; value: string; source: string };

const fetchMetrics = cache(async (): Promise<Map<string, Map<number, { value: number; proposed: boolean }>>> => {
  const rows = await q<Row>(
    // voted figures first, then the Town Meeting request for years with no voted document (same rule as the budget waffle)
    `SELECT DISTINCT ON (metric, fiscal_year) metric, fiscal_year, value::text, source
       FROM fiscal_metrics
      WHERE town_slug=$1 AND (metric LIKE 'budget-recap:%' OR metric LIKE 'tax-rates-by-class:%'
            OR metric LIKE 'expenditures-by-function:%' OR metric LIKE 'levy-limit:%' OR metric LIKE '%by-class%')
      ORDER BY metric, fiscal_year, (source = 'town_budget_proposed'), (source LIKE 'dls_databank:%') DESC, source`,
    [TOWN],
  );
  const out = new Map<string, Map<number, { value: number; proposed: boolean }>>();
  for (const r of rows) {
    const m = out.get(r.metric) ?? new Map();
    m.set(r.fiscal_year, { value: Number(r.value), proposed: r.source === "town_budget_proposed" });
    out.set(r.metric, m);
  }
  return out;
});

export type IncomeGroup = "property" | "excluded" | "state" | "local" | "onetime";
export const GROUPS: { key: IncomeGroup; label: string; note: string }[] = [
  { key: "property", label: "Property tax, within the limit", note: "The 2½% yearly increase plus taxes on new construction" },
  { key: "excluded", label: "Property tax, for voter-approved debt", note: "Borrowing voters agreed to pay on top of the limit" },
  { key: "state", label: "State aid", note: "Chapter 70 school aid and unrestricted local aid" },
  { key: "local", label: "Fees, excise and other local receipts", note: "Motor vehicle excise, permits, fees, interest and penalties" },
  { key: "onetime", label: "One-time money", note: "Free cash, Community Preservation funds and other reserves" },
];

export type IncomeYear = { fy: number; proposed: boolean; total: number; parts: Record<IncomeGroup, number>; newGrowth: number | null; levyBalance: number | null };

export type ClassShare = { fy: number; rows: { key: string; label: string; value: number }[]; kind: "levy" | "value" };

export type Income = {
  years: IncomeYear[];
  rates: { fy: number; residential: number; commercial: number; industrial: number; personal: number }[];
  /** Schedule A revenue lines (FY24, FY25 on), by year. */
  scheduleA: { fy: number; lines: { label: string; value: number }[]; taxes: number; levy: number | null } | null;
  /** The split of the tax base by class, when the state's by-class reports have been imported. */
  classShare: ClassShare | null;
};

const CLASSES: [string, string][] = [["residential", "Homes"], ["commercial", "Commercial buildings"], ["industrial", "Industrial"], ["personal-property", "Business equipment (personal property)"]];

export const getIncome = cache(async (): Promise<Income | null> => {
  const m = await fetchMetrics();
  const get = (name: string, fy: number) => m.get(`budget-recap:${name}`)?.get(fy);
  const val = (name: string, fy: number) => get(name, fy)?.value ?? 0;
  const fys = [...(m.get("budget-recap:total-levy-limit")?.keys() ?? [])].sort((a, b) => a - b);
  const years: IncomeYear[] = fys.flatMap((fy) => {
    const limit = val("total-levy-limit", fy);
    if (!limit) return [];
    const excluded = val("debt-cap-exempt", fy);
    const parts: Record<IncomeGroup, number> = {
      property: limit - excluded, excluded,
      state: val("revenue-local-aid", fy) + val("revenue-sbab-payments", fy),
      local: val("revenue-local-receipts", fy),
      onetime: val("revenue-certified-free-cash", fy) + val("revenue-comm-preserv-funds", fy) + val("revenue-other-available", fy),
    };
    const total = Object.values(parts).reduce((a, b) => a + b, 0);
    return [{ fy, proposed: !!get("total-levy-limit", fy)?.proposed, total, parts,
      newGrowth: get("new-growth", fy)?.value ?? null, levyBalance: get("levy-balance", fy)?.value ?? null }];
  });
  if (!years.length) return null;

  const rate = (c: string) => m.get(`tax-rates-by-class:${c}`);
  const rateYears = [...(rate("residential")?.keys() ?? [])].sort((a, b) => a - b);
  const rates = rateYears.flatMap((fy) => {
    const [r, c, i, p] = ["residential", "commercial", "industrial", "personal-property"].map((k) => rate(k)?.get(fy)?.value);
    return r && c && i && p ? [{ fy, residential: r, commercial: c, industrial: i, personal: p }] : [];
  });

  // Schedule A: the newest year with a real total.
  // Revenues come from the schedule-a-revenues export; an older export filed them under expenditures-by-function.
  const sa = (k: string, fy: number) =>
    m.get(`schedule-a-revenues:${k}`)?.get(fy)?.value || m.get(`expenditures-by-function:${k}`)?.get(fy)?.value || 0;
  const saYears = [...new Set([...(m.get("schedule-a-revenues:total-revenues")?.keys() ?? []), ...(m.get("expenditures-by-function:total-revenues")?.keys() ?? [])])]
    .filter((fy) => sa("total-revenues", fy) > 0).sort((a, b) => a - b);
  const saFy = saYears.at(-1);
  const levy = saFy ? m.get("levy-limit:total-tax-levy")?.get(saFy)?.value ?? null : null;
  const scheduleA = saFy ? {
    fy: saFy, taxes: sa("taxes", saFy), levy,
    lines: ([
      ["Service charges", "service-charges"], ["Licenses and permits", "licenses-and-permits"], ["Fines and forfeitures", "fines-and-forfeitures"],
      ["Interest, rentals, gifts", "miscellaneous"], ["Transfers from funds", "transfers"],
      ["Other governments", "revenue-from-other-governments"], ["Special assessments", "special-assessments"], ["Other financing", "other-financing-sources"],
    ] as [string, string][]).map(([label, k]) => ({ label, value: sa(k, saFy) })).filter((l) => l.value > 0),
  } : null;

  return { years, rates, scheduleA, classShare: classShare(m) };
});

/** Lights up on its own when the state's "levy by class" or "assessed values by class" reports are imported. */
function classShare(m: Map<string, Map<number, { value: number; proposed: boolean }>>): ClassShare | null {
  for (const [kind, re] of [["levy", /(levy|levies|tax).*by-class/], ["value", /(assess|value).*by-class/]] as const) {
    const names = [...m.keys()].filter((k) => re.test(k.split(":")[0]) && !k.startsWith("tax-rates-by-class"));
    // The state's report calls the columns "residential-levy", "commercial-levy", ...
    const bySlug = (slug: string) => names.find((n) => [slug, `${slug}-levy`, `${slug}-value`].includes(n.split(":")[1]));
    const found = CLASSES.map(([slug, label]) => ({ slug, label, name: bySlug(slug) })).filter((c) => c.name);
    if (found.length < 2) continue;
    const fy = Math.max(...found.flatMap((c) => [...m.get(c.name!)!.keys()]));
    const rows = found.flatMap((c) => { const v = m.get(c.name!)!.get(fy)?.value; return v && v > 0 ? [{ key: c.slug, label: c.label, value: v }] : []; });
    if (rows.length >= 2) return { fy, rows, kind };
  }
  return null;
}

/**
 * The Assessors' LA-13 "Tax Base Levy Growth" for FY2027 (printed 9/15/2026): what new construction and new business
 * equipment added to the levy limit, by property class. Transcribed from the page; the new-growth line in the budget
 * recap is only the estimate made in the spring.
 */
export const LA13_FY27 = {
  fy: 2027, rate: 14.36,
  rows: [
    { key: "personal", label: "Business equipment", value: 317_611, valuation: 22_117_760 },
    { key: "residential", label: "Homes", value: 172_667, valuation: 12_024_150 },
    { key: "commercial", label: "Commercial buildings", value: 1_156, valuation: 80_500 },
    { key: "industrial", label: "Industrial", value: 0, valuation: 0 },
  ],
  total: 491_434,
  source: { title: "Board of Assessors, LA-13 Tax Base Levy Growth, FY2027", url: "https://southboroughma.gov/AgendaCenter/ViewFile/Minutes/_09152026-6937", page: 9 },
};

/** The Select Board's FY27 tax classification vote (draft minutes of the Nov 4, 2026 meeting, in the Nov 17 packet). */
export const CLASSIFICATION_VOTE = {
  date: "Nov 4, 2026", fy: 2027, tally: "4–1",
  source: { title: "Select Board draft minutes, Nov 4, 2026", url: "https://southboroughma.gov/DocumentCenter/View/6505", page: 60 },
};
