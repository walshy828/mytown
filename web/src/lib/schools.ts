import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { q, TOWN } from "./db";

/**
 * The Schools page. Two kinds of data:
 * - tables from the database: town budget by function, school budget lines, enrollment and staff (district budget
 *   books), and the state's district reports (per-pupil spending, teachers, salaries, MCAS, accountability; kinds 'dese_*');
 * - the planning layer in web/content/schools/schools.json, built from towns/<slug>/schools.yaml by
 *   `python -m towndigest.schools` (what the School Committee's packets say, every entry cited).
 */

export type Cite = { doc?: number; page?: number; meeting?: number; url?: string; label?: string; date?: string };

// The JSON's shape is checked by the worker step; these types cover what the page reads.
export type SchoolsPlan = {
  as_of: string; source_note: string;
  district: { name: string; union: string; mission: string; vision: string[]; vision_cite?: Cite;
    leaders: { name: string; role: string; note?: string }[]; leaders_cite?: Cite };
  schools: { id: string; name: string; short: string; grades: string; principal?: string; note?: string; regional?: boolean }[];
  principals_cite?: Cite;
  class_sizes: { as_of: string; cite: Cite; targets: { grades: string; range: string }[];
    schools: { school: string; pupils: number; teachers: number; ratio: number; preschool?: number; grades: { g: string; n: number; t: number }[] }[];
    total_k8: number; projection_fy28: { k8: number; preschool: number; source: string }; projection_note: string; projection_cite?: Cite };
  current_year: {
    fiscal_year: number; appropriated: number; appropriated_cite?: Cite;
    spending: { as_of: string; ending_balance: number; ending_balance_pct: number; text: string; cite: Cite };
    grants: { total: number; text: string; cite: Cite };
    revolving: { as_of: string; cite: Cite; note: string; funds: { name: string; balance: number; projected: number }[] };
    projects: { as_of: string; cite: Cite; items: { name: string; allocated: number; spent: number; committed: number; status: "done" | "active"; text: string; text_cite?: Cite }[] };
  };
  next_year: {
    fiscal_year: number; recommended: number; increase: number; increase_pct: number; cite: Cite;
    history: { fy: number; label: string; amount: number; increase: number; pct: number; added: string }[]; history_cite?: Cite;
    stages: { stage: string; month: string; amount: number | null; increase?: number; pct?: number; cite?: Cite }[]; stages_cite?: Cite;
    proposal?: Proposal;
    sped_tuition?: { years: { fy: number; label: string; amount: number }[]; years_cite?: Cite; note: string; outlook?: string; outlook_cite?: Cite };
    one_percent: number; one_percent_cite?: Cite;
    drivers: { text: string; cite: Cite; lines: { name: string; fy27: number; fy28: number; pct: number }[]; lines_cite?: Cite; other: string; other_cite?: Cite };
    offsets: { total: number; cite: Cite; items: { name: string; amount: number; one_time: boolean }[] };
    staffing: { cut_fy28: number; level_funded_positions: number; level_funded_cut: number; level_funded_text: string; level_funded_cite?: Cite;
      prior_cuts: { fy: number; fte: number; roles: string }[]; prior_cite?: Cite };
  };
  priorities: { cite: Cite; groups: { name: string; items: string[] }[]; plan_note: string; plan_cite?: Cite };
  long_term: {
    capital_plan: { title: string; total: number; cite: Cite; by_year: Record<string, number>;
      by_school: { school: string; total: number; text: string }[]; fy28_requests: number; fy28_text: string; fy28_cite?: Cite };
    neary: { title: string; text: string; options: { name: string; amount: number; note?: string }[]; cite: Cite; soi_cite?: Cite };
    regional: { text: string; cite: Cite; capital_cite?: Cite };
  };
  opportunities: { text: string; cite: Cite }[];
  risks: { text: string; cite: Cite }[];
  calendar: { cite: Cite; events: { date: string; what: string; body?: string; cite?: Cite }[] };
  decision_path: { who: string; what: string }[];
};

/** Algonquin Regional High School (schools.yaml `algonquin`): both towns' numbers side by side; nb = Northborough, sb = Southborough. */
export type Algonquin = {
  as_of: string; source_note: string; name: string; address: string; principal: string; about: string;
  enrollment: { as_of: string; cite: Cite; grades: string[]; nb: number[]; sb: number[]; other: number; nb_total: number; sb_total: number;
    total: number; note: string; june_projection: { nb: number; sb: number; total: number; cite: Cite } };
  share_history_cite: Cite; share_history: { fy: number; nb: number; sb: number }[];
  grade9_cite: Cite; grade9: { year: string; nb_expected: number; nb: number; sb_expected: number; sb: number }[]; grade9_text: string;
  total_projection_cite: Cite; total_history: [number, number][]; total_projected: [number, number][]; total_note: string;
  k12_cite: Cite; k12_sb: { now: number; in_10_years: number }; k12_nb: { now: number; in_10_years: number }; k12_text: string;
  assessments_cite: Cite; assessment_note: string;
  assessments: { fy: number; nb_pct: number; sb_pct: number; nb_assessment: number; sb_assessment: number; e_d: number }[];
  capital_assessment: { fy: number; nb_pct: number; sb_pct: number; total: number; nb: number; sb: number; cite: Cite };
  fy27_assessment: { sb: number; text: string; cite: Cite };
  budget_history: { fy: number; amount: number; pct: number; proposed?: boolean }[]; budget_history_cite: Cite;
  fy28: { amount: number; increase: number; pct: number; stage: string; cite: Cite; drivers_cite: Cite;
    drivers: { name: string; fy27: number; fy28: number; pct: number }[]; offset: { amount: number; text: string; cite: Cite } };
  assessment_outlook: string; calendar_cite: Cite;
  this_year: { as_of: string; cite: Cite; budget: number; spent: number; committed: number; left: number; left_pct: number;
    regular: { budget: number; left: number; left_pct: number }; sped: { budget: number; left: number; left_pct: number }; sped_text: string;
    memo_cite: Cite; memo: string; revenue_cite: Cite; revenue: string; grants_cite: Cite; grants: { total: number; text: string; cite: Cite } };
  results: { cite: Cite;
    mcas: { years: number[]; ela: { arhs: number[]; state: number[] }; math: { arhs: number[]; state: number[] }; science: { arhs: number[]; state: number[] } }; mcas_text: string;
    sat: { testers: number; arhs: number; ma: number; us: number; text: string; cite: Cite };
    ap: { cite: Cite; years: number[]; students: number[]; exams: number[]; pct_3plus: number[] };
    class_sizes: { cite: Cite; years: number[]; enrollment: number[]; average: number[]; text: string; text_cite: Cite; meeting_cite: Cite } };
  strategy: { cite: Cite; long_standing: string[]; fy28: { name: string; text: string; cite?: Cite }[] };
  initiatives: { name: string; status: "done" | "underway" | "planned"; text: string; cite: Cite }[];
  capital: { cite: Cite; total: number; fy28: number; years: Record<string, number>; items: { name: string; amount: number; text?: string }[];
    long_term: { name: string; amount: number; text?: string }[]; long_term_note: string; sb_share_text: string };
  gaps: string[];
};

/** The one-page view of next year's school budget proposal (schools.yaml next_year.proposal). */
export type Proposal = {
  title: string; presented_by: string; presented: string; presented_cite?: Cite; topic?: string;
  summary: string; summary_cite?: Cite; protects?: string; protects_cite?: Cite;
  adds: string[]; adds_cite?: Cite; gives_up: string[]; gives_up_cite?: Cite; drivers: string[]; drivers_cite?: Cite;
  committee_vote?: { date: string; result: string; text: string; cite?: Cite };
  discussion?: { topic: string; time?: string; asked: string; answer: string; cite?: Cite }[];
};

/** The address of the budget proposal page for a fiscal year ("fy28"). */
export const proposalHref = (fy: number) => `/schools/budget/fy${String(fy).slice(2)}`;

/** Pages built from the schools plan that belong with a topic (shown on the topic page). */
export function schoolPagesForTopic(topicId: string): { href: string; label: string; note: string }[] {
  const ny = getSchoolsPlan()?.next_year;
  if (!ny?.proposal || ny.proposal.topic !== topicId) return [];
  return [{ href: proposalHref(ny.fiscal_year), label: `The FY${String(ny.fiscal_year).slice(2)} school budget on one page`,
    note: "What the Superintendent proposes, what it adds and gives up, the drivers, the risks and the dates ahead." }];
}

const FILE = path.join(process.cwd(), "content", "schools", "schools.json");

export const getAlgonquin = cache((): Algonquin | null => {
  try { return (JSON.parse(fs.readFileSync(FILE, "utf8")) as { algonquin?: Algonquin }).algonquin ?? null; } catch { return null; }
});

export const getSchoolsPlan = cache((): SchoolsPlan | null => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
});

// ---------------- town budget: how big a share is education ----------------

export type YearValue = { fy: number; value: number; proposed?: boolean };

/**
 * Fiscal metrics the page needs, by name, one point per year (the Databank wins over the town documents, and a voted
 * figure over a proposed one). A year known only from the proposed budget is kept and flagged `proposed`.
 */
export async function getSchoolFiscal(): Promise<Map<string, YearValue[]>> {
  const names = [
    "budget-by-function:education", "budget-by-function:grand-total",
    "budget-recap:total-school", "budget-recap:total-expenditures",
    "budget-line:education:southborough-schools", "budget-line:education:algonquin",
    "budget-line:education:algonquin-exempt-debt", "budget-line:education:assabet",
    "budget-recap:school-employee-benefits", "budget-recap:school-debt-and-interest",
  ];
  const rows = await q<{ metric: string; fiscal_year: number; value: string; proposed: boolean }>(
    `SELECT DISTINCT ON (metric, fiscal_year) metric, fiscal_year, value::text, source = 'town_budget_proposed' AS proposed
       FROM fiscal_metrics WHERE town_slug=$1 AND metric = ANY($2)
      ORDER BY metric, fiscal_year, (source = 'town_budget_proposed'), (source LIKE 'dls_databank:%') DESC, source`,
    [TOWN, names],
  ).catch(() => []);
  const by = new Map<string, YearValue[]>();
  for (const r of rows) by.set(r.metric, [...(by.get(r.metric) ?? []), { fy: r.fiscal_year, value: Number(r.value), ...(r.proposed ? { proposed: true } : {}) }]);
  for (const v of by.values()) v.sort((a, b) => a.fy - b.fy);
  return by;
}

// ---------------- per school: spending charged to each building ----------------

/** K-8 budget dollars charged to each school building, by fiscal year (approved budget, else the book's budget). */
export async function getSchoolSiteSpend(): Promise<Map<number, Map<string, number>>> {
  const rows = await q<{ fiscal_year: number; location: string; value: string }>(
    `WITH pick AS (
       SELECT fiscal_year, (array_agg(basis ORDER BY CASE basis WHEN 'approved' THEN 0 WHEN 'budget' THEN 1 ELSE 2 END))[1] AS basis
         FROM budget_lines WHERE town_slug=$1 AND entity='southborough-k8' GROUP BY fiscal_year),
     one AS (
       SELECT DISTINCT ON (l.fiscal_year, l.account) l.fiscal_year, l.location, l.value
         FROM budget_lines l JOIN pick p ON p.fiscal_year=l.fiscal_year AND p.basis=l.basis
        WHERE l.town_slug=$1 AND l.entity='southborough-k8'
        ORDER BY l.fiscal_year, l.account, l.doc_url DESC)
     SELECT fiscal_year, coalesce(location, 'District-wide') AS location, sum(value)::text AS value FROM one GROUP BY 1, 2`,
    [TOWN],
  ).catch(() => []);
  const by = new Map<number, Map<string, number>>();
  for (const r of rows) {
    const m = by.get(r.fiscal_year) ?? new Map<string, number>();
    m.set(r.location, Number(r.value));
    by.set(r.fiscal_year, m);
  }
  return by;
}

// ---------------- state comparisons ----------------

export const PEERS = ["Southborough", "Northborough", "Westborough", "Hopkinton", "Sudbury", "Wayland", "Ashland"];
export const STATE = "State Total";

export type DistrictRow = { district: string; value: number };
export type DeseSeries = Map<number, DistrictRow[]>;   // year -> every district's value

/** One state report across every district and year: `dese_<kind>`, optionally one category (MCAS subject). */
export async function getDese(kind: string, category = ""): Promise<DeseSeries> {
  const rows = await q<{ fiscal_year: number; school: string; value: string }>(
    `SELECT fiscal_year, school, value::text FROM school_stats
      WHERE town_slug=$1 AND kind=$2 AND category=$3`,
    [TOWN, `dese_${kind}`, category],
  ).catch(() => []);
  const by: DeseSeries = new Map();
  for (const r of rows) by.set(r.fiscal_year, [...(by.get(r.fiscal_year) ?? []), { district: r.school, value: Number(r.value) }]);
  return by;
}

export type Rank = { year: number; rank: number; of: number; value: number; state?: number };

/**
 * Where a district ranks among all districts that year (1 = highest value). `minSize` drops tiny districts
 * (fewer pupils or test-takers than that, from `sizes`), which otherwise crowd the top and bottom of a ranking.
 */
export function rankOf(series: DeseSeries, district: string, year?: number, sizes?: DeseSeries, minSize = 0): Rank | null {
  const y = year ?? Math.max(...series.keys());
  const rows = series.get(y);
  if (!rows) return null;
  const size = new Map((sizes?.get(y) ?? []).map((r) => [r.district, r.value]));
  const pool = rows.filter((r) => r.district !== STATE && (!sizes || (size.get(r.district) ?? 0) >= minSize || r.district === district));
  const me = pool.find((r) => r.district === district);
  if (!me) return null;
  return { year: y, rank: 1 + pool.filter((r) => r.value > me.value).length, of: pool.length, value: me.value,
    state: rows.find((r) => r.district === STATE)?.value };
}

export const valueFor = (series: DeseSeries, district: string, year: number) => series.get(year)?.find((r) => r.district === district)?.value;
export const yearsOf = (series: DeseSeries) => [...series.keys()].sort((a, b) => a - b);

/** The state's accountability classification for a district, newest year first. */
export async function getAccountability(districts: string[]) {
  return q<{ fiscal_year: number; school: string; category: string; value: string }>(
    `SELECT fiscal_year, school, category, value::text FROM school_stats
      WHERE town_slug=$1 AND kind='dese_accountability' AND school = ANY($2) ORDER BY fiscal_year DESC`,
    [TOWN, districts],
  ).then((rows) => rows.map((r) => {
    const [classification, reason] = r.category.split(" | ");
    return { year: r.fiscal_year, district: r.school, classification, reason, progress: Number(r.value) };
  })).catch(() => []);
}

// ---------------- people ----------------

export type RosterPerson = { board: string; name: string; role: string | null; term_end: string | null; vacant: boolean };

/** School-related boards from the Town Clerk's latest roster (School Committee, Regional, building committee). */
export async function getSchoolRosters(): Promise<RosterPerson[]> {
  return q<RosterPerson>(
    `SELECT board_name AS board, trim(concat_ws(' ', first_name, last_name)) AS name, coalesce(role, title) AS role,
            to_char(term_end,'YYYY-MM-DD') AS term_end, vacant
       FROM roster_entries
      WHERE snapshot_id = (SELECT id FROM roster_snapshots WHERE town_slug=$1 ORDER BY id DESC LIMIT 1)
        AND (board_name ILIKE '%school%')
      ORDER BY board_name, (role ILIKE 'chair%') DESC, (role IS NOT NULL) DESC, last_name`,
    [TOWN],
  ).catch(() => []);
}

// ---------------- topics and meetings ----------------

export type SchoolTopic = { topic_id: string; title: string; status: string; what_it_is: string | null; last_date: string | null };

export async function getSchoolTopics(): Promise<SchoolTopic[]> {
  return q<SchoolTopic>(
    `SELECT t.topic_id, t.title, t.status, coalesce(t.data->>'what_it_is', t.brief) AS what_it_is,
            to_char(greatest((SELECT max(event_date) FROM topic_mentions m WHERE m.town_slug=$1 AND m.topic_id=t.topic_id AND m.status='accepted'),
                             (SELECT max(event_date) FROM topic_events e WHERE e.town_slug=$1 AND e.topic_id=t.topic_id)),'YYYY-MM-DD') AS last_date
       FROM topics t
      WHERE t.town_slug=$1 AND NOT t.hidden AND t.status <> 'closed'
        AND (t.area_id='schools' OR 'schools' = ANY(t.also_area_ids))
      ORDER BY last_date DESC NULLS LAST`,
    [TOWN],
  ).catch(() => []);
}

export type SchoolMeeting = { id: number; date: string; board: string; board_slug: string; status: string; headline: string | null };

/** Recent and upcoming meetings of the school boards. */
export async function getSchoolMeetings(): Promise<SchoolMeeting[]> {
  return q<SchoolMeeting>(
    `SELECT m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, b.slug AS board_slug, m.status,
            s.summary->>'headline' AS headline
       FROM meetings m JOIN boards b ON b.id=m.board_id LEFT JOIN meeting_summaries s ON s.meeting_id=m.id
      WHERE m.town_slug=$1 AND m.status <> 'canceled'
        AND (b.slug IN ('school-committee','regional-school-committee','combined-school-committees','esbc') OR b.slug LIKE 'ssc-%' OR b.slug LIKE 'rsc-%')
        AND m.meeting_date BETWEEN current_date - 75 AND current_date + 45
      ORDER BY m.meeting_date DESC`,
    [TOWN],
  ).catch(() => []);
}

// ---------------- one school's money: people, programs, building ----------------

/**
 * Every K-8 budget line falls in one bucket, from its account code (segments: district . ? . DESE function . location
 * . ... . object . program): function 4xxx (operations and maintenance) is the building, object 51xxx (salaries) is
 * people, everything else (supplies, materials, contracted services, equipment) is programs. Program 9 marks
 * special education, shown as a part of each bucket.
 */
export type Bucket = "people" | "programs" | "building";
export const BUCKETS: { id: Bucket; label: string; means: string }[] = [
  { id: "people", label: "People", means: "Salaries for teachers, aides, specialists and the principal's office. Custodians count under Building." },
  { id: "programs", label: "Programs and materials", means: "Curriculum, books, supplies, technology, contracted services and equipment for teaching." },
  { id: "building", label: "Building", means: "Running and looking after the building: custodians, maintenance, heat, electricity, phones." },
];
const BUCKET_SQL = `CASE WHEN left(function_code,1)='4' THEN 'building'
                         WHEN split_part(account,'.',11) LIKE '51%' THEN 'people' ELSE 'programs' END`;
const SPED_SQL = `split_part(account,'.',12) = '9'`;

export type MoneyRow = { fy: number; basis: string; location: string; bucket: Bucket; sped: boolean; value: number; full: boolean };

/**
 * K-8 budget-book dollars by year, basis (actual / approved / budget), location, bucket and special education.
 * Books before FY25 print accounts without the object and program segments, and a later book reprints the same
 * account in full: accounts are matched on their first ten segments, the full form wins, and `full` says whether
 * every account in the group had one (only those can be split into buckets).
 */
export const getK8Money = cache(async (): Promise<MoneyRow[]> => {
  const rows = await q<{ fiscal_year: number; basis: string; location: string; bucket: Bucket; sped: boolean; value: string; full: boolean }>(
    `WITH one AS (
       SELECT DISTINCT ON (fiscal_year, basis, array_to_string((string_to_array(account,'.'))[1:10],'.'))
              fiscal_year, basis, account, function_code, location, value,
              array_length(string_to_array(account,'.'),1) >= 12 AS whole
         FROM budget_lines WHERE town_slug=$1 AND entity='southborough-k8'
        ORDER BY fiscal_year, basis, array_to_string((string_to_array(account,'.'))[1:10],'.'),
                 (array_length(string_to_array(account,'.'),1) >= 12) DESC, doc_url DESC)
     SELECT fiscal_year, basis, coalesce(location,'District-wide (PreK-8)') AS location, ${BUCKET_SQL} AS bucket,
            ${SPED_SQL} AS sped, sum(value)::text AS value, bool_and(whole) AS full
       FROM one GROUP BY 1, 2, 3, 4, 5`,
    [TOWN],
  ).catch(() => []);
  return rows.map((r) => ({ fy: r.fiscal_year, basis: r.basis, location: r.location, bucket: r.bucket, sped: r.sped, value: Number(r.value), full: r.full }));
});

export type ReportLine = {
  account: string; description: string; page: number; function_name: string; bucket: Bucket; sped: boolean;
  gl_budget: number; ytd: number; encumbered: number; budget_balance: number;
};
export type MonthlyReport = {
  id: number; fiscal_year: number; as_of: string; document_id: number; first_page: number; last_page: number;
  gl_budget: number; budget_balance: number;
};

/** The K-8 monthly expenditure reports of the newest fiscal year that has one, oldest month first. */
export const getK8Reports = cache(async (): Promise<MonthlyReport[]> => {
  const rows = await q<{ id: number; fiscal_year: number; as_of: string; document_id: number; first_page: number; last_page: number; gl_budget: string; budget_balance: string }>(
    `SELECT id, fiscal_year, to_char(as_of,'YYYY-MM-DD') AS as_of, document_id, first_page, last_page, gl_budget::text, budget_balance::text
       FROM expenditure_reports
      WHERE town_slug=$1 AND entity='southborough-k8'
        AND fiscal_year = (SELECT max(fiscal_year) FROM expenditure_reports WHERE town_slug=$1 AND entity='southborough-k8')
      ORDER BY as_of`,
    [TOWN],
  ).catch(() => []);
  return rows.map((r) => ({ ...r, gl_budget: Number(r.gl_budget), budget_balance: Number(r.budget_balance) }));
});

/** Each month's "left after spending and commitments" for one location, across the given reports. */
export async function getLocationMonths(reportIds: number[], location: string): Promise<Map<number, number>> {
  const rows = await q<{ report_id: number; left: string }>(
    `SELECT report_id, sum(budget_balance)::text AS left FROM expenditure_lines
      WHERE report_id = ANY($1) AND location=$2 GROUP BY 1`,
    [reportIds, location],
  ).catch(() => []);
  return new Map(rows.map((r) => [r.report_id, Number(r.left)]));
}

/** One location's lines in one report, with their bucket. */
export async function getReportLines(reportId: number, location: string): Promise<ReportLine[]> {
  const rows = await q<{ account: string; description: string; page: number; function_name: string; bucket: Bucket; sped: boolean;
    gl_budget: string; ytd: string; encumbered: string; budget_balance: string }>(
    `SELECT account, description, page, function_name, ${BUCKET_SQL} AS bucket, program_code = '9' AS sped,
            gl_budget::text, ytd::text, encumbered::text, budget_balance::text
       FROM expenditure_lines WHERE report_id=$1 AND location=$2 ORDER BY gl_budget DESC`,
    [reportId, location],
  ).catch(() => []);
  return rows.map((r) => ({ ...r, gl_budget: Number(r.gl_budget), ytd: Number(r.ytd), encumbered: Number(r.encumbered), budget_balance: Number(r.budget_balance) }));
}
