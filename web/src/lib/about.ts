import "server-only";
import { q, TOWN } from "./db";

export type DemoPoint = { year: number; value: number; unit: string };

/** Census figures by metric (calendar years). If the 5-year survey and the 10-year census both have a year, the census count wins. */
export async function getDemographics(): Promise<Map<string, DemoPoint[]>> {
  const rows = await q<{ year: number; metric: string; value: string; unit: string }>(
    `SELECT DISTINCT ON (metric, year) year, metric, value::text, unit FROM demographics WHERE town_slug=$1
      ORDER BY metric, year, (source = 'census_decennial') DESC`,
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
