import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { getTownBase } from "@/lib/assets";
import type { TownBase } from "@/lib/assets-shared";
import { getTopicScores, type TopicScore } from "@/lib/priority";
import { type CardStep, getTopicCards, type TopicCardInfo } from "@/lib/topic-cards";

/**
 * Development projects: topics in the Development area whose title names a street address
 * ("0 Southville Road (60 apartments, MBTA Communities)"). They come from the project sweep
 * (worker/towndigest/projects.py) or were made by hand. Page design: docs/development-page-design.md.
 */
const ADDRESS = /\b\d{1,4}[A-Z]?(-\d{1,4})?\s+(?:[A-Z][a-z]+\.?\s+){1,3}(?:Road|Rd|Street|St|Drive|Dr|Avenue|Ave|Lane|Ln|Way|Court|Ct|Circle|Place|Highway|Terrace|Turnpike|Junction)\b/;

export const isProject = (t: Pick<TopicScore, "title" | "area_id" | "also_area_ids">) =>
  ADDRESS.test(t.title) && (t.area_id === "development" || t.also_area_ids.includes("development"));

/** The size the topic's own key numbers give (apartments, units, homes, square feet), if any. */
export function sizeOf(t: Pick<TopicScore, "data">): { n: number; what: string; homes: boolean } | null {
  const k = (t.data.key_numbers ?? []).find((n) => n.unit !== "pct" && n.unit !== "usd" && /apartments?|units?|homes|townhouses?|lots|square f/i.test(n.label));
  if (!k || typeof k.value !== "number") return null;
  const what = /square f/i.test(k.label) ? "sq ft" : /lots?/i.test(k.label) ? "lots"
    : /townhouse/i.test(k.label) ? "townhouses" : /apartment/i.test(k.label) ? "apartments" : "homes";
  return { n: k.value, what, homes: what !== "sq ft" && what !== "lots" };
}
export function projectSize(t: Pick<TopicScore, "data">): string | null {
  const s = sizeOf(t);
  return s && `${s.n.toLocaleString()} ${s.what}`;
}

/** Open projects, those with a next date first (soonest first), then by latest activity; and the topics around them. */
export async function getProjects() {
  const all = await getTopicScores();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const next = (t: TopicScore) => {
    const d = t.data.next_deadline?.date;
    return d && d >= today ? d : null;
  };
  const projects = all.filter((t) => t.status !== "closed" && isProject(t)).sort((a, b) => {
    const na = next(a), nb = next(b);
    if (na && nb) return na.localeCompare(nb);
    if (na || nb) return na ? -1 : 1;
    return (b.last_date ?? "").localeCompare(a.last_date ?? "");
  });
  const closed = all.filter((t) => t.status === "closed" && isProject(t));
  const related = all.filter((t) => t.status !== "closed" && !isProject(t) && (t.area_id === "development" || t.also_area_ids.includes("development")));
  return { projects, closed, related };
}

export type Project = {
  t: TopicScore; info?: TopicCardInfo; /** Its number in the list and on the map. */ no: number;
  /** The next step with a date still ahead, else the next step without one. */ next: TopicCardInfo["next"]; dated: boolean;
};
/** One dated step ahead on one project. */
export type Coming = CardStep & { project: Project; kind: string | null };

/** Everything the page shows, read from the same steps as the topic pages (lib/topic-cards.ts). */
export async function getDevelopment(today: string) {
  const { projects, closed, related } = await getProjects();
  const cards = await getTopicCards([...projects, ...closed, ...related]);
  // A step can be next without a date while a later one has a day: the day is what a reader can act on.
  const ahead = (t: TopicScore) => {
    const info = cards.get(t.topic_id);
    const steps = (info?.progress?.steps ?? []).filter((s) => !s.done && s.date && !s.month && s.date >= today)
      .map((s) => ({ date: s.date, who: s.who, text: s.label ?? s.what, kind: s.kind ?? null }));
    const n = info?.next;
    return steps.length || !n?.date || n.month || n.date < today ? steps : [{ ...n, kind: null }];
  };
  const list = projects.map((t) => {
    const info = cards.get(t.topic_id), steps = ahead(t).sort((a, b) => a.date!.localeCompare(b.date!));
    const next = steps[0] ? { ...steps[0], overdue: false } : info?.next ?? null;
    return { t, info, steps, next, dated: steps.length > 0 };
  }).sort((a, b) => Number(b.dated) - Number(a.dated) || (a.dated ? a.next!.date!.localeCompare(b.next!.date!) || a.t.rank - b.t.rank : 0));
  const numbered = list.map(({ steps, ...p }, i) => ({ project: { ...p, no: i + 1 } as Project, steps }));
  const coming: Coming[] = numbered.flatMap(({ project, steps }) => steps.map((s) => ({ ...s, project })))
    .sort((a, b) => a.date!.localeCompare(b.date!) || a.project.no - b.project.no);
  return { projects: numbered.map((x) => x.project), coming, closed, related, cards };
}

type Pt = [number, number];
type PlaceFile = { source: string; fetched: string; places: Record<string, { rings: Pt[][]; at: Pt | null; acres: number | null; near: string | null }> };
/** Built by `python -m towndigest.project_places` from towns/<slug>/project_places.yaml. */
const getPlaces = cache((): PlaceFile | null => {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), "content", "development", "places.json"), "utf8")) as PlaceFile; } catch { return null; }
});

/** A project on the map: its lot, the pin, and where the pin points when it had to move off its neighbor. */
export type Pin = { id: string; no: number; title: string; dated: boolean; d: string; x: number; y: number; px: number; py: number; near: string | null };
export type ProjectMapData = { base: TownBase; pins: Pin[]; missing: Project[]; source: string };
export const PIN_R = 29;

export function getProjectMap(projects: Project[]): ProjectMapData | null {
  const town = getTownBase(), file = getPlaces();
  if (!town || !file) return null;
  const pins = projects.flatMap((p): Pin[] => {
    const at = file.places[p.t.topic_id];
    if (!at) return [];
    // The middle of the biggest lot's outline.
    const ring = [...at.rings].sort((a, b) => b.length - a.length)[0]?.map(town.xy);
    const xs = ring?.map((q) => q[0]), ys = ring?.map((q) => q[1]);
    const [x, y] = xs && ys ? [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] : town.xy(at.at!);
    return [{ id: p.t.topic_id, no: p.no, title: p.t.title, dated: p.dated, near: at.near, x, y, px: x, py: y,
      d: at.rings.map((r) => `${town.line(r, 0.8, 1)}Z`).join("") }];
  });
  // Neighbors on Route 9 would cover each other: push pins apart until none touch, with a line back to the lot.
  for (let turn = 0; turn < 60; turn++) for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) {
    const a = pins[i], b = pins[j], dx = b.px - a.px, dy = b.py - a.py, far = Math.hypot(dx, dy), want = PIN_R * 2 + 6;
    if (far >= want) continue;
    const ux = far ? dx / far : 1, uy = far ? dy / far : 0, push = (want - far) / 2;
    a.px -= ux * push; a.py -= uy * push; b.px += ux * push; b.py += uy * push;
  }
  for (const p of pins) for (const k of ["x", "y", "px", "py"] as const) p[k] = Math.round(p[k]);
  return { base: town.base, pins, missing: projects.filter((p) => !pins.some((q) => q.id === p.t.topic_id)),
    source: `Lot outlines: ${file.source}, fetched ${file.fetched}. Streets ${town.source}.` };
}
