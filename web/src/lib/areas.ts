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

