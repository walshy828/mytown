import { FUNCTION_INFO, LINE_INFO, prettySlug } from "./budget-help";

type Pt = { fiscal_year: number; value: number };
type Fiscal = Map<string, Pt[]>;

export type DrillLine = { label: string; note?: string; value: number; prev?: number };
export type DrillFunction = {
  slug: string; label: string; blurb: string; value: number; prev?: number;
  linesTitle: string; lines: DrillLine[];
  /** Plain facts shown under the lines (e.g. the part of the debt that sits outside the levy limit). */
  facts: string[];
};
export type Drill = {
  year: number; prevYear: number; total: number; prevTotal?: number; functions: DrillFunction[];
  /** All school costs, including the schools' share of benefits, debt and insurance counted in other rows. */
  schoolAll?: { value: number; prev?: number; parts: DrillLine[] };
};

const at = (f: Fiscal, metric: string, year: number) => f.get(metric)?.find((p) => p.fiscal_year === year)?.value;

/** Functions whose total is town + school combined; the recap splits them. */
const SPLITS: Record<string, { label: string; metric: string }[]> = {
  "unclassified-benefits": [
    { label: "Town employees' benefits", metric: "budget-recap:town-employee-benefits" },
    { label: "School employees' benefits", metric: "budget-recap:school-employee-benefits" },
  ],
  "liability-insurance": [
    { label: "Town insurance", metric: "budget-recap:town-gen-liability-insurance" },
    { label: "School insurance", metric: "budget-recap:school-gen-liability-insurance" },
  ],
  "debt-service-gen-fund": [
    { label: "Town borrowing (buildings, roads, equipment)", metric: "budget-recap:town-debt-and-interest" },
    { label: "School borrowing", metric: "budget-recap:school-debt-and-interest" },
  ],
};

const SCHOOL_PARTS: { label: string; metric: string }[] = [
  { label: "Schools' own budget (the Education row)", metric: "budget-recap:schools-budget" },
  { label: "School employees' benefits", metric: "budget-recap:school-employee-benefits" },
  { label: "School borrowing (principal & interest)", metric: "budget-recap:school-debt-and-interest" },
  { label: "School insurance", metric: "budget-recap:school-gen-liability-insurance" },
  { label: "Settlement with Northborough", metric: "budget-recap:school-settlement-nboro" },
];

/** The newest year of the operating budget by function, with what's inside each function. Null if there is none. */
export function drillYears(fiscal: Fiscal): number[] {
  const ys = new Set<number>();
  for (const [m, pts] of fiscal) {
    if (!m.startsWith("budget-by-function:") || m.endsWith(":grand-total") || m.endsWith(":town")) continue;
    for (const p of pts) if (p.value > 0) ys.add(p.fiscal_year);
  }
  return [...ys].sort((a, b) => a - b);
}

export function buildDrill(fiscal: Fiscal, wantYear?: number): Drill | null {
  const fnSlugs = [...fiscal.keys()].filter((m) => m.startsWith("budget-by-function:"))
    .map((m) => m.slice("budget-by-function:".length)).filter((s) => s !== "grand-total" && s !== "town");
  if (fnSlugs.length < 3) return null;
  const year = wantYear ?? Math.max(...fnSlugs.flatMap((s) => (fiscal.get(`budget-by-function:${s}`) ?? []).filter((p) => p.value > 0).map((p) => p.fiscal_year)));
  const prevYear = year - 1;

  const functions: DrillFunction[] = [];
  for (const slug of fnSlugs) {
    const value = at(fiscal, `budget-by-function:${slug}`, year);
    if (!value || value <= 0) continue;
    const prev = at(fiscal, `budget-by-function:${slug}`, prevYear);
    const info = FUNCTION_INFO[slug] ?? { label: prettySlug(slug), blurb: "" };

    // Department lines filed under this function.
    let lines: DrillLine[] = [...fiscal.keys()]
      .filter((m) => m.startsWith(`budget-line:${slug}:`))
      .flatMap((m) => {
        const v = at(fiscal, m, year);
        if (v === undefined || v <= 0) return [];
        const dept = m.slice(`budget-line:${slug}:`.length);
        const li = LINE_INFO[dept];
        return [{ label: li?.label ?? prettySlug(dept), note: li?.note, value: v, prev: at(fiscal, m, prevYear) }];
      });
    let linesTitle = "Departments and accounts";

    // Where the function is town + school combined, show the split when it adds up.
    const split = SPLITS[slug]?.map((s) => ({ label: s.label, value: at(fiscal, s.metric, year), prev: at(fiscal, s.metric, prevYear) }));
    if (split && split.every((s) => s.value !== undefined) && Math.abs(split.reduce((a, s) => a + s.value!, 0) - value) <= value * 0.01) {
      lines = split.filter((s) => s.value! > 0).map((s) => ({ label: s.label, value: s.value!, prev: s.prev }));
      linesTitle = "Who it pays for";
    } else {
      // Merge lines that were renamed across years into a single row of the same label.
      const merged = new Map<string, DrillLine>();
      for (const l of lines) {
        const o = merged.get(l.label);
        merged.set(l.label, o ? { ...o, value: o.value + l.value, prev: (o.prev ?? 0) + (l.prev ?? 0) || undefined } : l);
      }
      lines = [...merged.values()];
      const rest = value - lines.reduce((a, l) => a + l.value, 0);
      if (lines.length && rest > value * 0.01) lines.push({ label: "Other (not itemized)", value: rest });
    }
    lines.sort((a, b) => b.value - a.value);

    const facts: string[] = [];
    if (slug === "debt-service-gen-fund") {
      const exempt = at(fiscal, "budget-recap:debt-cap-exempt", year);
      if (exempt) facts.push(`Voters approved $${(exempt / 1e6).toFixed(2)}M of yearly debt payments (including regional school debt listed under Education) as a debt exclusion. That money is collected on top of the normal 2.5% limit until each loan is paid off.`);
    }
    if (slug === "education") {
      facts.push("Line-by-line school detail (such as the superintendent's office, teachers and special education) lives in the School Committee's budget book. It isn't part of this page yet.");
    }
    functions.push({ slug, label: info.label, blurb: info.blurb, value, prev, linesTitle, lines, facts });
  }
  if (functions.length < 3) return null;
  functions.sort((a, b) => b.value - a.value);

  const total = at(fiscal, "budget-by-function:grand-total", year) ?? functions.reduce((a, f) => a + f.value, 0);
  const prevTotal = at(fiscal, "budget-by-function:grand-total", prevYear);

  let schoolAll: Drill["schoolAll"];
  const sAll = at(fiscal, "budget-recap:total-school", year);
  if (sAll) {
    schoolAll = {
      value: sAll, prev: at(fiscal, "budget-recap:total-school", prevYear),
      parts: SCHOOL_PARTS.flatMap((p) => {
        const v = at(fiscal, p.metric, year);
        return v && v > 0 ? [{ label: p.label, value: v, prev: at(fiscal, p.metric, prevYear) }] : [];
      }),
    };
  }
  return { year, prevYear, total, prevTotal, functions, schoolAll };
}
