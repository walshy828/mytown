import "server-only";
import { q, TOWN } from "./db";

export type DemoPoint = { year: number; value: number; unit: string };

/** Census figures by metric (calendar years). If the 5-year survey and the 10-year census both have a year, the survey wins so trend lines stay on one basis. */
export async function getDemographics(): Promise<Map<string, DemoPoint[]>> {
  const rows = await q<{ year: number; metric: string; value: string; unit: string }>(
    `SELECT DISTINCT ON (metric, year) year, metric, value::text, unit FROM demographics WHERE town_slug=$1
      ORDER BY metric, year, (source = 'census_acs5') DESC`,
    [TOWN],
  ).catch(() => []); // table not migrated yet
  const by = new Map<string, DemoPoint[]>();
  for (const r of rows) by.set(r.metric, [...(by.get(r.metric) ?? []), { year: r.year, value: Number(r.value), unit: r.unit }]);
  return by;
}

/** value / base for the years both have, as a percentage. */
export function share(part: DemoPoint[] | undefined, whole: DemoPoint[] | undefined): DemoPoint[] {
  if (!part || !whole) return [];
  const w = new Map(whole.map((p) => [p.year, p.value]));
  return part.flatMap((p) => (w.get(p.year) ? [{ year: p.year, value: (100 * p.value) / w.get(p.year)!, unit: "pct" }] : []));
}

export const at = (pts: DemoPoint[] | undefined, year?: number) => (year ? pts?.find((p) => p.year === year) : pts?.at(-1));

/** Total enrollment (PK-12 as the district reports it) by district and school year, from the state's enrollment-by-grade report. */
export async function getDistrictEnrollment(): Promise<Map<string, DemoPoint[]>> {
  const rows = await q<{ fiscal_year: number; school: string; value: string }>(
    `SELECT fiscal_year, school, value::text FROM school_stats WHERE town_slug=$1 AND kind='enrollment_grade' AND category='Total' ORDER BY school, fiscal_year`,
    [TOWN],
  ).catch(() => []);
  const by = new Map<string, DemoPoint[]>();
  for (const r of rows) by.set(r.school, [...(by.get(r.school) ?? []), { year: r.fiscal_year, value: Number(r.value), unit: "count" }]);
  return by;
}

export type PeerRow = { municipality: string; value: number | null };

/** For one metric, the town and each peer in the town's latest year. Peers come from all-municipality Databank exports. */
export async function getPeerRows(metric: string, home: string): Promise<{ year: number; rows: PeerRow[] } | null> {
  const rows = await q<{ municipality: string; fiscal_year: number; value: string }>(
    `SELECT municipality, fiscal_year, value::text FROM muni_metrics WHERE metric=$1`, [metric],
  ).catch(() => []);
  if (!rows.length) return null;
  const year = Math.max(...rows.map((r) => r.fiscal_year));
  return { year, rows: rows.filter((r) => r.fiscal_year === year).map((r) => ({ municipality: r.municipality, value: Number(r.value) })) };
}

/** One metric across the peer towns: municipality -> points by year (calendar or fiscal, as stored). */
export async function getPeerSeries(metric: string): Promise<Map<string, DemoPoint[]>> {
  const rows = await q<{ municipality: string; fiscal_year: number; value: string; unit: string }>(
    `SELECT municipality, fiscal_year, value::text, unit FROM muni_metrics WHERE metric=$1 ORDER BY municipality, fiscal_year`, [metric],
  ).catch(() => []);
  const by = new Map<string, DemoPoint[]>();
  for (const r of rows) by.set(r.municipality, [...(by.get(r.municipality) ?? []), { year: r.fiscal_year, value: Number(r.value), unit: r.unit }]);
  return by;
}
