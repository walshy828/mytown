import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";
import type { TopicScore } from "./priority";

/** A broad group of topics ("Budgets and taxes", "Schools"); see db/migrations/0018_topic_areas.sql. */
export type Area = { area_id: string; title: string; blurb: string | null; sort: number; icon: string | null; tint: string | null };

export const getAreas = cache(async (): Promise<Area[]> =>
  q<Area>("SELECT area_id, title, blurb, sort, icon, tint FROM topic_areas WHERE town_slug=$1 ORDER BY sort, title", [TOWN]));

/** Is this topic listed under the area (as its home or as an "also")? */
export const inArea = (t: Pick<TopicScore, "area_id" | "also_area_ids">, areaId: string) =>
  t.area_id === areaId || t.also_area_ids.includes(areaId);

export type AreaGroup = Area & {
  topics: TopicScore[];          // open topics listed here, ranked (sub-projects are folded under their parent)
  children: Map<string, TopicScore[]>;   // parent topic id -> its sub-projects listed here
  hottest: TopicScore | null;
};

/** Open topics grouped by area, ranked within each. A sub-project is shown under its parent when the parent is
 *  listed in the same area, otherwise on its own. Topics without an area go in a last "Other" group. */
export function groupByArea(areas: Area[], topics: TopicScore[]): AreaGroup[] {
  const open = topics.filter((t) => t.status !== "closed");
  const groups: AreaGroup[] = [...areas, ...(open.some((t) => !t.area_id) ? [{ area_id: "", title: "Other topics", blurb: null, sort: 1e6, icon: null, tint: null }] : [])]
    .map((a) => {
      const listed = open.filter((t) => (a.area_id ? inArea(t, a.area_id) : !t.area_id)).sort((x, y) => x.rank - y.rank);
      const ids = new Set(listed.map((t) => t.topic_id));
      const children = new Map<string, TopicScore[]>();
      for (const t of listed) if (t.parent_topic_id && ids.has(t.parent_topic_id))
        children.set(t.parent_topic_id, [...(children.get(t.parent_topic_id) ?? []), t]);
      const top = listed.filter((t) => !(t.parent_topic_id && ids.has(t.parent_topic_id)));
      return { ...a, topics: top, children, hottest: listed[0] ?? null };
    });
  return groups.filter((g) => g.topics.length);
}
