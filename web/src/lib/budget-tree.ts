import type { Drill } from "./budget-detail";
import type { SchoolLine, SchoolStats } from "./dashboard";

/**
 * One node of the drill-down. Keys are short because the tree is sent to the browser whole:
 * k key figures, l label, v dollars, p dollars a year earlier, n note, f facts, c children, w alternative ways of splitting it.
 */
/** What to divide a node's dollars by for per-student and per-staff views (inherited by everything below it). */
export type Den = { s?: number; f?: number; h?: number; who: string };
/** Staff by role and year: full-time equivalents and people on the payroll. */
export type StaffTable = { who: string; years: number[]; rows: { role: string; fte: (number | null)[]; heads: (number | null)[] }[]; students: (number | null)[] };
export type Node = { d?: Den; t?: StaffTable; k?: { label: string; value: string }[]; l: string; v: number; p?: number; n?: string; f?: string[]; c?: Node[]; w?: { name: string; c: Node[] }[] };

const KEEP_UPPER = new Set(["SPED", "ESL", "ELL", "HR", "IT", "ADA", "DESE", "PL", "MCAS", "ELA", "PE", "K-8", "II", "III", "IV", "AV", "RTI", "SEL", "BOCES", "OT", "PT", "SLP", "ELD", "EL", "ESP", "TA"]);
const SMALL = new Set(["and", "of", "for", "to", "in", "the", "a", "on", "at", "by", "w/", "or", "vs"]);
const ABBREV: Record<string, string> = {
  SAL: "Salary", SALS: "Salaries", SUPP: "Supplies", SUPT: "Superintendent", ASST: "Assistant", PROF: "Professional", DEV: "Development",
  DEVEL: "Development", EXP: "Expenses", INSTR: "Instructional", MISC: "Miscellaneous", ADMIN: "Administration", SECY: "Secretary",
  SECYS: "Secretaries", EQ: "Equipment", EQUIPT: "Equipment", MAINT: "Maintenance", SVCS: "Services", SERV: "Services", TECH: "Technology",
  BLDG: "Building", DEPT: "Department", CONT: "Contracted", LT: "Long-term", ST: "Short-term", COORD: "Coordinator", PRINC: "Principal",
  NON: "Non", INST: "Instructional", TROTT: "Trottier", WOOD: "Woodward", RESOURCE: "Resource", OFC: "Office", DIR: "Director",
  SUBS: "Substitutes", SUB: "Substitute", PD: "Professional development", THERAP: "Therapeutic", MED: "Medical", PSYCH: "Psychological",
};

/** "SAL - PRINCIPAL - TROTTIER" -> "Salary - Principal - Trottier". */
export function nice(raw: string): string {
  const words = raw.replace(/\s+/g, " ").trim().split(" ");
  return words.map((w, i) => {
    const bare = w.replace(/[^A-Za-z/&-]/g, "").toUpperCase();
    if (/\d/.test(w) || KEEP_UPPER.has(bare)) return w;
    if (ABBREV[bare]) return w.replace(/[A-Za-z]+/, ABBREV[bare]);
    const low = w.toLowerCase();
    if (i > 0 && SMALL.has(low)) return low;
    return low.replace(/(^|[-/(])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  }).join(" ").replace(/^\w/, (c) => c.toUpperCase());
}

const GROUPS: Record<string, { label: string; note: string }> = {
  "1": { label: "District leadership & administration", note: "School committee, superintendent's office, finance, human resources and legal." },
  "2": { label: "Instruction", note: "Teachers, principals' offices, aides, substitutes, books, supplies and classroom technology." },
  "3": { label: "Other school services", note: "Health services, busing, athletics and student activities." },
  "4": { label: "Buildings & operations", note: "Custodians, heating, electricity, water, grounds and building maintenance." },
  "5": { label: "Fixed charges & contracts", note: "Separation costs, rentals and contractual obligations." },
  "9": { label: "Programs with other districts", note: "Tuition and fees for students placed in other districts or collaboratives." },
};

const sum = (xs: { v: number }[]) => xs.reduce((a, x) => a + x.v, 0);
const bySize = (a: Node, b: Node) => b.v - a.v;

type L = { line: SchoolLine; prev?: number };

function lineNode(x: L, showWhere: boolean): Node {
  const where = x.line.location && !x.line.description.toUpperCase().includes(x.line.location.split(" ")[0].toUpperCase()) ? x.line.location : undefined;
  return { l: nice(x.line.description), v: x.line.value, p: x.prev, n: showWhere ? where : undefined };
}

/** function groups -> functions -> account lines */
function byFunction(ls: L[], showWhere = true): Node[] {
  const groups = new Map<string, Map<string, L[]>>();
  for (const x of ls) {
    const g = x.line.function_code[0], f = x.line.function_code;
    const fm = groups.get(g) ?? new Map<string, L[]>();
    fm.set(f, [...(fm.get(f) ?? []), x]);
    groups.set(g, fm);
  }
  return [...groups.entries()].map(([g, fm]): Node => {
    const fns = [...fm.entries()].map(([code, xs]): Node => {
      const kids = xs.map((x) => lineNode(x, showWhere)).sort(bySize);
      return { l: nice(xs[0].line.function_name), v: sum(kids), p: prevSum(xs), c: kids.length > 1 ? kids : undefined, n: kids.length === 1 ? kids[0].n : undefined };
    }).sort(bySize);
    const info = GROUPS[g] ?? { label: `Function group ${g}000`, note: "" };
    return { l: info.label, v: sum(fns), p: prevSum([...fm.values()].flat()), n: info.note, c: fns };
  }).sort(bySize);
}

const prevSum = (xs: L[]) => (xs.every((x) => x.prev === undefined) ? undefined : xs.reduce((a, x) => a + (x.prev ?? 0), 0));

const isSped = (l: SchoolLine) => /9$/.test(l.function_code) || l.location_code === "52" || l.location_code === "53" || l.location_code === "51";

/** All the ways to look at one school budget: by what it buys, by school, and regular vs special education. */
function budgetNode(label: string, ls: L[], extra: Partial<Node> = {}): Node {
  const types = byFunction(ls);
  const sites = new Map<string, L[]>();
  for (const x of ls) sites.set(x.line.location ?? "Other", [...(sites.get(x.line.location ?? "Other") ?? []), x]);
  const siteNodes = [...sites.entries()].map(([name, xs]): Node => {
    const kids = byFunction(xs, false);
    return { l: name, v: sum(kids), p: prevSum(xs), c: kids };
  }).sort(bySize);
  const sped = ls.filter((x) => isSped(x.line)), reg = ls.filter((x) => !isSped(x.line));
  const progs: Node[] = [
    { l: "Regular education", v: sum(byFunction(reg)), p: prevSum(reg), c: byFunction(reg), n: "General classroom instruction, school operations and administration." },
    { l: "Special education", v: sum(byFunction(sped)), p: prevSum(sped), c: byFunction(sped), n: "Services, staff, transportation and out-of-district tuition for students with disabilities." },
  ].filter((n) => n.v > 0).sort(bySize);
  const total = sum(types);
  const facts = [...(extra.f ?? [])];
  const spedTotal = sum(sped.map((x) => ({ v: x.line.value })));
  if (spedTotal > 0 && total) facts.push(`Special education accounts for ${(spedTotal / total * 100).toFixed(0)}% of this budget.`);
  return {
    ...extra, l: label, v: total, p: prevSum(ls), f: facts.length ? facts : undefined,
    w: [{ name: "What it buys", c: types }, { name: "By school or office", c: siteNodes }, { name: "Regular vs. special ed", c: progs }],
  };
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const SCHOOL_KEY: Record<string, string> = { "Woodward School": "Woodward", "Finn School": "Finn", "Neary School": "Neary", "Trottier Middle School": "Trottier" };

/**
 * Adds enrollment, cost per student and staffing to the K-8 budget node, using the newest year that has enrollment.
 * The figures use that year's own budget, which can differ from the year the waffle is showing, so each chip says which year.
 */
function addK8Stats(node: Node, school: Map<string, SchoolLine[]>, stats: SchoolStats, year: number): Node {
  if (!stats.has(`enrollment|${year}|All K-8|`)) return node;
  const fy = year, tag = `FY${String(fy).slice(2)}`;
  const lines = school.get(`southborough-k8:${fy}`);
  const total = stats.get(`enrollment|${fy}|All K-8|`);
  const fteOf = (sch: string) => [...stats.entries()].filter(([k]) => k.startsWith(`fte|${fy}|${sch}|`));
  const allSchools = Object.values(SCHOOL_KEY);
  const out: Node = { ...node, k: [...(node.k ?? [])], d: { s: total, f: sumKind(stats, "fte", fy, allSchools), h: sumKind(stats, "persons", fy, allSchools), who: "all four PreK–8 schools" }, t: staffTable(stats, allSchools, "All four schools") };
  if (total && lines?.length) {
    const budget = lines.reduce((a, r) => a + r.value, 0);
    out.k!.push({ label: `Students, ${tag}`, value: total.toLocaleString("en-US") }, { label: `Budget per student, ${tag}`, value: money(budget / total) });
    out.f = [...(out.f ?? []), `Per-student cost is the ${tag} budget (${fmtM(budget)}) divided by ${total.toLocaleString("en-US")} PreK–8 students enrolled on October 1. It includes special education tuition and district-wide costs, so it is higher than what any one classroom costs.`];
  }
  // Students receiving special education (state school profiles). The district figure counts students placed in other districts, whose tuition is in this budget.
  const swdDistrict = stats.get(`swd|${fy}|District|`);
  const swdSchools = allSchools.reduce<number | undefined>((t, sch) => { const v = stats.get(`swd|${fy}|${sch}|`); return v === undefined ? t : (t ?? 0) + v; }, undefined);
  if (swdDistrict && total) {
    out.k!.push({ label: `Students with disabilities, ${tag}`, value: swdDistrict.toLocaleString("en-US") });
    out.f = [...(out.f ?? []), `${swdDistrict.toLocaleString("en-US")} students were counted as students with disabilities (state school profiles, ${tag}); that count includes students placed in other districts, whose tuition is part of this budget. In the “Regular vs. special ed” view, switching to “Per student” divides special education by that count and regular education by the other enrolled students (${total.toLocaleString("en-US")} enrolled minus ${(swdSchools ?? swdDistrict).toLocaleString("en-US")} counted in the four school buildings). Both are rough: shared costs like the central office and some therapies serve both groups, and the district books don't say which students each dollar served.`];
  }
  out.w = out.w?.map((w) => w.name !== "Regular vs. special ed" || !swdDistrict || !total ? w : {
    ...w, c: w.c.map((x) => x.l === "Special education" ? { ...x, d: { s: swdDistrict, who: "students with disabilities, state count" } }
      : x.l === "Regular education" ? { ...x, d: { s: Math.max(1, total - (swdSchools ?? swdDistrict)), who: "enrolled students not counted as having a disability" } } : x),
  });
  out.w = out.w?.map((w) => w.name !== "By school or office" ? w : {
    ...w, c: w.c.map((site) => {
      const sch = SCHOOL_KEY[site.l];
      const n = sch ? stats.get(`enrollment|${fy}|${sch}|`) : undefined;
      if (!sch || !n) return site;
      const direct = (lines ?? []).filter((r) => r.location === site.l).reduce((a, r) => a + r.value, 0);
      const fte = fteOf(sch);
      const fteTotal = fte.reduce((a, [, v]) => a + v, 0);
      const k = [{ label: `Students, ${tag}`, value: n.toLocaleString("en-US") }];
      if (direct) k.push({ label: `Spent at this school per student, ${tag}`, value: money(direct / n) });
      if (fteTotal) k.push({ label: `Staff, ${tag}`, value: `${fteTotal.toFixed(1)} FTE` });
      const parts = fte.map(([key, v]) => `${key.split("|")[3]} ${v.toFixed(1)}`).filter((x) => !x.endsWith(" 0.0"));
      return { ...site, d: { s: n, f: sumKind(stats, "fte", fy, [sch]), h: sumKind(stats, "persons", fy, [sch]), who: site.l }, t: staffTable(stats, [sch], site.l), k, f: [...(site.f ?? []),
        ...(parts.length ? [`Staff paid by Southborough, ${tag} (full-time equivalents): ${parts.join("; ")}. Specialists and some staff are shared across schools.`] : []),
        "Cost per student counts only the accounts charged to this school, not district-wide costs such as special education tuition, busing or the central office."] };
    }),
  });
  return out;
}

const ROLES = ["K-5 teachers", "Grades 6-8 academic teachers", "Specialists", "Special education staff", "Administration", "Support staff"];

/** Staff by role for one school (or all four), for every year that has the staffing table. */
function staffTable(stats: SchoolStats, schools: string[], who: string): StaffTable | undefined {
  const years = [...new Set([...stats.keys()].filter((k) => k.startsWith("fte|")).map((k) => Number(k.split("|")[1])))].sort((a, b) => a - b);
  if (!years.length) return undefined;
  const pick = (kind: string, y: number, role: string) => {
    const vals = schools.map((s) => stats.get(`${kind}|${y}|${s}|${role}`));
    return vals.every((v) => v === undefined) ? null : vals.reduce<number>((a, v) => a + (v ?? 0), 0);
  };
  const enr = (y: number) => schools.length > 1 ? stats.get(`enrollment|${y}|All K-8|`) ?? null : stats.get(`enrollment|${y}|${schools[0]}|`) ?? null;
  return { who, years, rows: ROLES.map((role) => ({ role, fte: years.map((y) => pick("fte", y, role)), heads: years.map((y) => pick("persons", y, role)) })), students: years.map(enr) };
}

const sumKind = (stats: SchoolStats, kind: string, y: number, schools: string[]) => {
  let t = 0, any = false;
  for (const s of schools) for (const r of ROLES) { const v = stats.get(`${kind}|${y}|${s}|${r}`); if (v !== undefined) { t += v; any = true; } }
  return any ? t : undefined;
};

function scale(n: Node, k: number): Node {
  return {
    ...n, v: n.v * k, p: n.p === undefined ? undefined : n.p * k,
    c: n.c?.map((c) => scale(c, k)), w: n.w?.map((w) => ({ name: w.name, c: w.c.map((c) => scale(c, k)) })),
  };
}

function toLs(rows: SchoolLine[] | undefined, prev: SchoolLine[] | undefined): L[] {
  const pm = new Map((prev ?? []).map((r) => [r.account, r.value]));
  return (rows ?? []).filter((r) => r.value > 0).map((line) => ({ line, prev: prev ? pm.get(line.account) ?? 0 : undefined }));
}

/**
 * The whole drill-down: operating budget -> function -> departments, with the school budgets expanded to
 * account level wherever the district budget books were imported.
 */
export function buildTree(drill: Drill, school: Map<string, SchoolLine[]>, stats: SchoolStats = new Map()): Node {
  const y = drill.year;
  const k8 = school.get(`southborough-k8:${y}`), k8p = school.get(`southborough-k8:${y - 1}`);
  const reg = school.get(`regional:${y}`), regp = school.get(`regional:${y - 1}`);

  const fnNodes = drill.functions.map((f): Node => {
    let kids: Node[] = f.lines.map((l) => ({ l: l.label, v: l.value, p: l.prev, n: l.note }));
    if (f.slug === "education") {
      kids = kids.map((n): Node => {
        if (n.l.startsWith("Southborough public schools") && k8?.length) {
          return addK8Stats(budgetNode(n.l, toLs(k8, k8p), {
            n: "From the district's FY budget book: every account, by school and by type.",
            f: Math.abs(sum(k8.map((r) => ({ v: r.value }))) / n.v - 1) > 0.005
              ? [`The district's own budget book totals ${fmtM(sum(k8.map((r) => ({ v: r.value }))))}, which differs from the ${fmtM(n.v)} on the town's budget line because Town Meeting votes the final figure.`]
              : undefined,
          }), school, stats, y);
        }
        if (n.l.startsWith("Algonquin Regional High School") && reg?.length) {
          const regTotal = sum(reg.map((r) => ({ v: r.value })));
          const share = regTotal > 0 ? n.v / regTotal : 0;
          if (share > 0 && share < 1) {
            const node = scale(budgetNode(n.l, toLs(reg, regp)), share);
            const ay = y;
            const mine = stats.get(`enrollment|${ay}|Algonquin (Southborough students)|`), all = stats.get(`enrollment|${ay}|Algonquin (all students)|`);
            return { ...node, d: mine ? { s: mine, who: "Southborough student at Algonquin" } : undefined, v: n.v, p: n.p, n: n.n, k: mine && all ? [
              { label: `Southborough students, FY${String(ay).slice(2)}`, value: mine.toLocaleString("en-US") },
              { label: "Share of Algonquin's students", value: `${Math.round(mine / all * 100)}%` },
            ] : undefined, f: [
              `Southborough pays about ${(share * 100).toFixed(0)}% of the regional high school's ${fmtM(regTotal)} budget (its assessment ÷ the whole budget). This breakdown assumes that share applies evenly to every line, so treat it as an estimate. Northborough, state aid and other revenue cover the rest.`,
            ] };
          }
        }
        return n;
      });
      kids.sort(bySize);
    }
    const base: Node = { l: f.label, v: f.value, p: f.prev, n: f.blurb, c: kids.length ? kids : undefined, f: f.facts.length ? f.facts : undefined };
    if (f.slug === "education" && drill.schoolAll) {
      base.f = [...(base.f ?? []), `Counting the schools' share of employee benefits, borrowing and insurance (budgeted in those rows), schools cost ${fmtM(drill.schoolAll.value)}, or ${(drill.schoolAll.value / drill.total * 100).toFixed(0)}% of the budget.`];
    }
    return base;
  }).sort(bySize);

  return { l: `Operating budget, FY${String(y).slice(2)}`, v: drill.total, p: drill.prevTotal, c: fnNodes,
    n: "Everything voted at Town Meeting: town departments, schools, benefits and debt." };
}

const fmtM = (n: number) => `$${(n / 1e6).toFixed(1)}M`;
