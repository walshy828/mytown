import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getFiscalMetrics } from "@/lib/dashboard";

/**
 * Data behind /budget/why. Money comes live from fiscal_metrics; staffing, enrollment and inflation come from the files
 * in content/taxes/data (rebuild: scripts/research/headcount_data.py). The record of the research, with what each
 * figure means and what is not known, is content/taxes/research.md.
 */
export const DATA_FILES = ["money-by-year.csv", "census-town-staff.csv", "school-staff-fte.csv", "enrollment.csv", "inflation-cpi.csv"] as const;
export type DataFile = (typeof DATA_FILES)[number];

export const BASE_FY = 2026;
export const AS_OF = "December 24, 2026";
/** 2010 is the Census count; later years are DOR's estimates (the same ones the Databank prints). */
export const RESIDENTS = { 2010: 9767, 2016: 9896, 2026: 10429 };

const path = (name: string) => join(process.cwd(), "content", "taxes", name);
export const readResearch = () => readFileSync(path("research.md"), "utf8");
export const readData = (name: DataFile) => readFileSync(path(join("data", name)), "utf8");

/** These files are written by our own script; only job titles carry commas, inside double quotes. */
function csv(name: DataFile): Record<string, string>[] {
  const split = (line: string) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].slice(0, -1).map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"'));
  const [head, ...rows] = readData(name).trim().split(/\r?\n/);
  const keys = head.split(",");
  return rows.map((r) => Object.fromEntries((r.endsWith(",") ? [...split(r), ""] : split(r)).map((v, i) => [keys[i], v])));
}

/** US city average CPI for a fiscal year: the mean of its two calendar years. */
export function priceLevel() {
  const byYear = new Map<number, number[]>();
  for (const r of csv("inflation-cpi.csv")) {
    const v = Number(r.value);
    if (r.series !== "CUUR0000SA0" || r.period === "M13" || !v) continue;
    byYear.set(Number(r.year), [...(byYear.get(Number(r.year)) ?? []), v]);
  }
  const mean = (y: number) => { const v = byYear.get(y)!; return v.reduce((a, b) => a + b, 0) / v.length; };
  return (fy: number) => (mean(fy - 1) + mean(fy)) / 2;
}

function people() {
  const students = new Map(csv("enrollment.csv").map((r) => [`${r.district}|${r.school_year_ending}`, Number(r.students)]));
  const staff = new Map<string, number>();
  for (const r of csv("school-staff-fte.csv")) {
    if (r.job !== "All") continue;
    staff.set(`${r.district}|${r.school_year_ending}`, Number(r.fte));
  }
  const groups: Record<string, string> = { "062": "Police", "162": "Police", "024": "Fire", "124": "Fire", "023": "Administration and finance",
    "029": "Administration and finance", "025": "Administration and finance", "089": "Administration and finance", "044": "Highways" };
  const town: Record<string, Record<string, number>> = {};
  for (const r of csv("census-town-staff.csv")) {
    if (r.town !== "Southborough" || ["000", "012", "112"].includes(r.function_code)) continue;
    const year = (town[r.year] ??= {});
    const g = groups[r.function_code] ?? "Everything else";
    year[g] = (year[g] ?? 0) + Number(r.full_time);
    year.Total = (year.Total ?? 0) + Number(r.full_time);
  }
  return {
    students: (district: string, fy: number) => students.get(`${district}|${fy}`),
    staff: (district: string, fy: number) => staff.get(`${district}|${fy}`),
    town,
  };
}

export async function getTaxStory() {
  const metrics = await getFiscalMetrics();
  const price = priceLevel();
  const at = (metric: string, fy: number) => metrics.get(metric)?.find((p) => p.fiscal_year === fy)?.value;
  /** In FY2026 dollars; NaN when the year isn't on record, so a gap shows rather than a wrong number. */
  const real = (metric: string, fy: number) => (at(metric, fy) ?? NaN) * (price(BASE_FY) / price(fy));
  return { at, real, people: people() };
}
