import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { q, TOWN } from "@/lib/db";
import { type CallRow, cornerKey, dayOf, type MapData, type PoliceData } from "@/lib/police-shared";

export type YearFigures = {
  year: number; doc: number; page: number; trafficPage: number;
  dispatch: number | null; arrests: number | null; applications: number | null; incidents: number | null;
  crashes: number | null; citations: number | null; radar: number | null;
};

const content = <T,>(name: string): T => JSON.parse(readFileSync(join(process.cwd(), "content", "police", name), "utf8")) as T;

export const getAnnualFigures = () => content<{ note: string; years: YearFigures[] }>("annual.json");

type Streets = { source: string; boundary: MapData["boundary"]; streets: MapData["streets"] };

/** Where two streets meet: the closest pair of their points, if they come within about 80 m. */
function corner(a: [number, number][][], b: [number, number][][]): [number, number] | null {
  let best = Infinity;
  let at: [number, number] | null = null;
  const bs = b.flat();
  for (const p of a.flat()) {
    for (const r of bs) {
      const d = Math.hypot((p[0] - r[0]) * 82_000, (p[1] - r[1]) * 111_000);
      if (d < best) { best = d; at = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2]; }
    }
  }
  return best <= 80 ? at : null;
}

export async function getPolice(): Promise<{ data: PoliceData; map: MapData; files: { title: string; url: string; first: string; last: string }[] } | null> {
  const rows = await q<{ day: string; hour: number; minute: number; call_number: string; reason: string; item_id: number; page: number; category: string; outcome: string; street: string | null; cross_street: string | null; arrests: number; charges: string[] }>(
    `SELECT to_char(occurred_at, 'YYYY-MM-DD') AS day, extract(hour FROM occurred_at)::int AS hour, extract(minute FROM occurred_at)::int AS minute,
            call_number, reason, item_id, page, category, outcome,
            street, cross_street, arrests, charges
       FROM police_calls WHERE town_slug = $1 ORDER BY occurred_at`, [TOWN]);
  if (!rows.length) return null;
  const files = await q<{ item_id: number; title: string; url: string; first: string; last: string }>(
    `SELECT item_id, title, url, to_char(first_day, 'YYYY-MM-DD') AS first, to_char(last_day, 'YYYY-MM-DD') AS last
       FROM police_log_files WHERE town_slug = $1 ORDER BY first_day DESC, last_day DESC`, [TOWN]);

  const index = () => {
    const list: string[] = [], at = new Map<string, number>();
    return { list, of: (v: string) => at.get(v) ?? (at.set(v, list.length), list.push(v) - 1) };
  };
  const categories = index(), outcomes = index(), charges = index(), streets = index(), reasons = index();
  const fileAt = new Map(files.map((f, i) => [f.item_id, i]));
  const start = rows[0].day;
  const covered = new Set<number>();
  const calls: CallRow[] = [];
  for (const r of rows) {
    const day = dayOf(start, r.day), cat = categories.of(r.category);
    covered.add(day);
    calls.push([day, r.hour, cat, outcomes.of(r.outcome), r.street ? streets.of(r.street) : -1,
      r.cross_street ? streets.of(r.cross_street) : -1, r.arrests,
      r.minute, r.call_number, reasons.of(r.reason), fileAt.get(r.item_id) ?? -1, r.page, r.charges.map((c) => charges.of(c))]);
  }

  const geo = content<Streets>("streets.json");
  const corners: MapData["corners"] = {};
  for (const c of calls) {
    const [, , , , s, x] = c;
    const key = cornerKey(s, x);
    if (s < 0 || x < 0 || key in corners) continue;
    const a = geo.streets[streets.list[s]], b = geo.streets[streets.list[x]];
    const p = a && b ? corner(a.lines, b.lines) : null;
    if (p) corners[key] = p;
  }

  return {
    data: { start, days: dayOf(start, rows.at(-1)!.day) + 1, covered: [...covered], categories: categories.list,
      outcomes: outcomes.list, charges: charges.list, streets: streets.list, calls, reasons: reasons.list, files: files.map((f) => f.url) },
    map: { boundary: geo.boundary, streets: geo.streets, corners, source: geo.source },
    files,
  };
}
