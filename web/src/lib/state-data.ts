import "server-only";
import { q, TOWN } from "./db";

/**
 * State open data, from the two Socrata sources (worker: dese_open_data and cthru_payments):
 * - school_stats kinds dese_chronic_absent_pct, dese_el_pct, dese_flne_pct, dese_swd_pct, dese_nss_*, dese_resident_enrollment,
 *   dese_grad_rate_4yr ... (school year ending in `fiscal_year`; 2025-26 = 2026);
 * - state_payments: what the state comptroller paid the town, by fiscal year and appropriation (CTHRU).
 * The sentences are built from the numbers here, never by AI.
 */

export const DESE_OPEN = "https://educationtocareer.data.mass.gov";
export const DESE_DATASETS = {
  absence: { name: "Chronic absence (DESE)", url: `${DESE_OPEN}/d/ak6h-9k7x` },
  populations: { name: "Enrollment and selected populations (DESE)", url: `${DESE_OPEN}/d/t8td-gens` },
  resident: { name: "Where resident students enroll (DESE)", url: `${DESE_OPEN}/d/vxt3-k35x` },
  nss: { name: "Net school spending (DESE)", url: `${DESE_OPEN}/d/5izv-jyrd` },
  graduation: { name: "Graduation rates (DESE)", url: `${DESE_OPEN}/d/n2xa-p822` },
};
export const CTHRU = { name: "CTHRU, state comptroller payments", url: "https://cthru.data.socrata.com/d/pegc-naaa" };

export type YearPt = { year: number; value: number };
/** school or district name -> points by school year (ending year), oldest first. */
export type ByName = Map<string, YearPt[]>;

type StatRow = { fiscal_year: number; school: string; category: string; value: string };

async function stat(kind: string): Promise<StatRow[]> {
  return q<StatRow>(
    `SELECT fiscal_year, school, category, value::text FROM school_stats WHERE town_slug=$1 AND kind=$2 ORDER BY fiscal_year`,
    [TOWN, kind],
  ).catch(() => []);
}

function byName(rows: StatRow[]): ByName {
  const m: ByName = new Map();
  for (const r of rows) m.set(r.school, [...(m.get(r.school) ?? []), { year: r.fiscal_year, value: Number(r.value) }]);
  return m;
}

/** "2025-26" for the school year ending in 2026. */
export const schoolYear = (y: number) => `${y - 1}-${String(y).slice(2)}`;

export type ResidentRow = { reason: string; district: string; count: number };

export type StudentsDoing = {
  absence: ByName;            // district and each school
  firstLang: YearPt[]; el: YearPt[]; swd: YearPt[]; lowIncome: YearPt[]; highNeeds: YearPt[];
  nss: { pct: YearPt[]; actual: YearPt[]; required: YearPt[] };
  resident: { year: number; rows: ResidentRow[]; total: number } | null;
};

export const HOME = "Southborough";

/** Everything the "How students are doing" section needs; null when none of it has been collected. */
export async function getStudentsDoing(): Promise<StudentsDoing | null> {
  const [abs, flne, el, swd, li, hn, nssPct, nssAct, nssReq, res] = await Promise.all([
    stat("dese_chronic_absent_pct"), stat("dese_flne_pct"), stat("dese_el_pct"), stat("dese_swd_pct"), stat("dese_low_income_pct"),
    stat("dese_high_needs_pct"), stat("dese_nss_pct_required"), stat("dese_nss_actual"), stat("dese_nss_required"), stat("dese_resident_enrollment"),
  ]);
  const home = (rows: StatRow[]) => byName(rows).get(HOME) ?? [];
  const resYear = Math.max(0, ...res.map((r) => r.fiscal_year));
  const resRows = res.filter((r) => r.fiscal_year === resYear).map((r) => ({ reason: r.category, district: r.school, count: Number(r.value) }))
    .sort((a, b) => Number(b.district === HOME) - Number(a.district === HOME) || b.count - a.count);
  const out: StudentsDoing = {
    absence: byName(abs), firstLang: home(flne), el: home(el), swd: home(swd), lowIncome: home(li), highNeeds: home(hn),
    nss: { pct: home(nssPct), actual: home(nssAct), required: home(nssReq) },
    resident: resRows.length ? { year: resYear, rows: resRows, total: resRows.reduce((t, r) => t + r.count, 0) } : null,
  };
  const any = out.absence.size || out.firstLang.length || out.nss.pct.length || out.resident;
  return any ? out : null;
}

/** Algonquin: four-year graduation rate and chronic absence for the regional district (Northboro-Southboro). */
export async function getAlgonquinOutcomes(): Promise<{ grad: YearPt[]; absence: YearPt[] }> {
  const [grad, abs] = await Promise.all([stat("dese_grad_rate_4yr"), stat("dese_chronic_absent_pct")]);
  return { grad: byName(grad).get("Northboro-Southboro") ?? [], absence: byName(abs).get("Northboro-Southboro") ?? [] };
}

const lastOf = (p: YearPt[]) => p.at(-1);

/** One sentence from the numbers: how absence and the student mix have moved. */
export function studentsFinding(d: StudentsDoing): string | null {
  const parts: string[] = [];
  const abs = d.absence.get(HOME) ?? [];
  const now = lastOf(abs);
  if (now) {
    const peak = abs.reduce((a, b) => (b.value > a.value ? b : a));
    const first = abs[0];
    let s = `${now.value.toFixed(1)}% of Southborough students were chronically absent (missing 10% or more of school days) in ${schoolYear(now.year)}`;
    if (peak.year !== now.year && peak.value - now.value >= 1) s += `, down from ${peak.value.toFixed(1)}% in ${schoolYear(peak.year)}`;
    else if (first.year !== now.year) s += `, ${now.value >= first.value ? "up" : "down"} from ${first.value.toFixed(1)}% in ${schoolYear(first.year)}`;
    parts.push(s + ".");
  }
  const fl = lastOf(d.firstLang), fl0 = d.firstLang[0];
  if (fl && fl0 && fl0.year !== fl.year) {
    parts.push(`${fl.value.toFixed(0)}% of students first spoke a language other than English at home in ${schoolYear(fl.year)}, compared with ${fl0.value.toFixed(0)}% in ${schoolYear(fl0.year)}.`);
  } else if (fl) parts.push(`${fl.value.toFixed(0)}% of students first spoke a language other than English at home in ${schoolYear(fl.year)}.`);
  const nss = lastOf(d.nss.pct);
  if (nss) parts.push(`In ${schoolYear(nss.year)} the district spent ${nss.value.toFixed(0)}% of the state's required minimum on its schools.`);
  return parts.length ? parts.join(" ") : null;
}

/** "Resident/Member" and friends, in plain words. Unknown reasons are shown as the state prints them. */
export function reasonLabel(reason: string): string {
  const m: Record<string, string> = {
    "Resident/Member": "Home district (resident)", "School Choice Program": "School choice (another district's public school)",
    "Charter School": "Charter school", "METCO": "METCO", "Tuitioned Out - Private School or Collaborative Program": "Tuition paid to a private school or collaborative",
    "Tuitioned - Out of State": "Tuition paid to an out-of-state school", "Out of District - Foster Care Student": "Foster care placement outside the district",
    "Foreign Exchange Student": "Foreign exchange student",
  };
  if (m[reason]) return m[reason];
  const t = reason.match(/^Tuitioned In - (.+)$/);
  return t ? `Tuition arrangement: ${t[1].toLowerCase()}` : reason;
}

// ---------------- state payments (CTHRU) ----------------

export type PaymentRow = { fiscal_year: number; department: string; appropriation: string; amount: number; payments: number };

export async function getStatePayments(): Promise<PaymentRow[]> {
  return q<{ fiscal_year: number; department: string; appropriation: string; amount: string; payments: number }>(
    `SELECT fiscal_year, department, appropriation, amount::text, payments FROM state_payments WHERE town_slug=$1 ORDER BY fiscal_year`,
    [TOWN],
  ).then((rows) => rows.map((r) => ({ ...r, amount: Number(r.amount) }))).catch(() => []);
}

const ACRONYMS: Record<string, string> = { ETF: "ETF", DCR: "DCR", MBTA: "MBTA", MSBA: "MSBA", DOR: "DOR", DOT: "DOT", COVID: "COVID", FEMA: "FEMA", ARPA: "ARPA", SPED: "SPED", EMS: "EMS", MA: "MA", MASS: "Mass.", CH: "Chapter", IT: "IT", EOHED: "EOHED", DEP: "DEP", DHCD: "DHCD" };

/** "(70610008) REIMBURSEMENT OF SCHOOL AID TO CITIES," -> "Reimbursement of school aid to cities". */
export function appropriationLabel(raw: string): string {
  const name = raw.replace(/^\(\w+\)\s*/, "").replace(/[\s,;-]+$/, "").trim();
  if (!name) return "Unnamed state budget line";
  const words = name.split(/\s+/).map((w, i) => {
    const core = w.replace(/[^A-Za-z]/g, "").toUpperCase();
    if (ACRONYMS[core]) return w.replace(/[A-Za-z]+/, ACRONYMS[core]);
    const l = w.toLowerCase();
    return i === 0 ? l.charAt(0).toUpperCase() + l.slice(1) : l;
  });
  return words.join(" ");
}

export type StateAid = {
  year: number; partialYear: number | null; total: number; payments: number; partialTotal: number | null;
  top: { label: string; department: string; amount: number }[]; rest: number;
};

/** The state's fiscal year N runs July of N-1 to June of N, so it is complete once June 30 of N has passed. */
export function latestFullFiscalYear(today: Date): number {
  const y = today.getFullYear();
  return today.getMonth() >= 6 ? y : y - 1;
}

/** Total paid in the latest full fiscal year, its biggest lines (cleaned names, merged), and the newer partial year. */
export function stateAid(rows: PaymentRow[], today = new Date(), topN = 10): StateAid | null {
  const full = latestFullFiscalYear(today);
  const years = [...new Set(rows.map((r) => r.fiscal_year))].sort((a, b) => a - b);
  const year = [...years].reverse().find((y) => y <= full);
  if (year === undefined) return null;
  const inYear = rows.filter((r) => r.fiscal_year === year);
  const merged = new Map<string, { label: string; department: string; amount: number }>();
  for (const r of inYear) {
    const label = appropriationLabel(r.appropriation);
    const cur = merged.get(label) ?? { label, department: r.department, amount: 0 };
    cur.amount += r.amount;
    merged.set(label, cur);
  }
  const sorted = [...merged.values()].sort((a, b) => b.amount - a.amount);
  const top = sorted.slice(0, topN);
  const total = inYear.reduce((t, r) => t + r.amount, 0);
  const newer = years.find((y) => y > year) ?? null;
  return {
    year, partialYear: newer, total, payments: inYear.reduce((t, r) => t + r.payments, 0),
    partialTotal: newer ? rows.filter((r) => r.fiscal_year === newer).reduce((t, r) => t + r.amount, 0) : null,
    top, rest: total - top.reduce((t, r) => t + r.amount, 0),
  };
}

const lower = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const m1 = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);

export function stateAidFinding(a: StateAid): string {
  const [one, two] = a.top;
  let s = `The state paid the town ${m1(a.total)} in FY${a.year}.`;
  if (one) s += ` The largest line was ${lower(one.label)} (${m1(one.amount)})${two ? `, then ${lower(two.label)} (${m1(two.amount)})` : ""}.`;
  if (a.partialYear && a.partialTotal !== null) s += ` FY${a.partialYear} is only partly paid so far (${m1(a.partialTotal)}).`;
  return s;
}
