import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { getParcel } from "@/lib/assets";

/** The town golf course, built by `python -m towndigest.golf` from towns/<slug>/golf.yaml. */
export type Cite = { href: string; label: string };
type Cited = { cite: Cite; also?: Cite };
export type Labeled = Cited & { label: string; text: string };
export type Dated = Cited & { when: string; text: string; /** On the short timeline; the rest wait in the fold. */ key?: boolean };
export type Season = Cited & { year: number; rounds: number; gross: number | null; share_printed: number | null };
export type TeeName = "blue" | "white" | "gold";
type Hole = { n: number; par: number; /** 1 is the hardest. */ rank: number; yards: Record<TeeName, number>; water?: string; /** Tee, bend, green. */ line: Pt[]; notes: { text: string; cite?: Cite }[] };
/** A hole in the photo's pixels, with the point halfway along it for its number. */
export type CourseHole = Hole & { mid: Pt };
export type Hazard = { kind: "bunker" | "tree"; holes: number[]; at: Pt };
/** Where money put into the course came from. */
export type PaidFrom = "exclusion" | "cpa" | "borrowing" | "fund";
type Pt = [number, number];
export type GolfData = {
  town: string; as_of: string; topic: string; board: string; name: string; former_name: string; address: string; holes: number;
  land: Cited & { acres: number; note: string };
  aerial: { taken: string; /** west, south, east, north */ bounds: [number, number, number, number]; credit: string; cite: Cite; parcel: string; labels: { text: string; at: Pt }[];
    /** Traced on the photo; hole 0 is the practice green. A bunker or tree can be in play on two holes. */
    greens: { hole: number; shape: Pt[] }[]; fairways: { hole: number; shape: Pt[] }[]; bunkers: { holes: number[]; at: Pt }[]; trees: { holes: number[]; at: Pt }[] };
  scorecard: { source: string; holes: Hole[] };
  use: Labeled[];
  history: Dated[];
  ownership: Labeled[];
  money_in_the_course: (Cited & { year: number; what: string; amount: string; usd: number; source: PaidFrom; paid_by: string; status: "paying" | "paid" | "approved" })[];
  debt: Cited & { note: string; issues: (Cited & { name: string; principal: string; interest: string })[] };
  operator: {
    company: string; contract_name: string; years: { from: number; to: number; extensions: number; used: number };
    pays: (Cited & { what: string; who: "company" | "town" })[]; terms: Labeled[];
  };
  seasons: Season[];
  deal: { threshold: number; low_rate: number; high_rate: number };
  fee: Cited & { round: number; note: string; debate: (Cited & { who: string; text: string })[] };
  fund: { intro: string; now: Cited & { as_of: string; received: number; balance: number; set_aside: { label: string; usd: number }[] }; entries: Dated[] };
  irrigation: Cited & { summary: string; total: number; article: { meeting: string; num: number }; funding: (Cited & { label: string; usd: number })[]; steps: Labeled[] };
  building: Dated[];
  concerns: (Cited & { text: string })[];
  conflicts: (Cited & { text: string })[];
  missing: { what: string; why: string; get: string }[];
};

const FILE = path.join(process.cwd(), "content", "golf", "golf.json");

export const getGolf = cache((): GolfData | null => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
});

/** The town's share of a season's gross under the revenue split: low rate up to the threshold, high rate above it. */
export const townShare = (gross: number, d: GolfData["deal"]) =>
  Math.round(Math.min(gross, d.threshold) * d.low_rate + Math.max(0, gross - d.threshold) * d.high_rate);

const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** The point halfway along a line. */
function halfway(l: Pt[]): Pt {
  const len = l.slice(1).map((p, i) => Math.hypot(p[0] - l[i][0], p[1] - l[i][1]));
  let left = len.reduce((a, b) => a + b, 0) / 2, i = 0;
  while (i < len.length - 1 && left > len[i]) left -= len[i++];
  const t = left / len[i];
  return [Math.round(l[i][0] + (l[i + 1][0] - l[i][0]) * t), Math.round(l[i][1] + (l[i + 1][1] - l[i][1]) * t)];
}

/** The parcel, labels and holes in the photo's pixels. The photo is cut to `bounds`. */
export function aerialMarks(a: GolfData["aerial"], holes: Hole[], { width, height }: { width: number; height: number }) {
  const [west, south, east, north] = a.bounds, top = mercator(north), tall = top - mercator(south);
  const at = ([lon, lat]: Pt): Pt => [Math.round(((lon - west) / (east - west)) * width), Math.round(((top - mercator(lat)) / tall) * height)];
  return {
    outline: (getParcel(a.parcel)?.rings ?? []).map((r) => `M${r.map((p) => at(p).join(",")).join(" ")}Z`).join(""),
    labels: a.labels.map((l) => { const [x, y] = at(l.at); return { text: l.text, x, y }; }),
    holes: holes.map((h): CourseHole => { const line = h.line.map(at); return { ...h, line, mid: halfway(line) }; }),
    hazards: [...a.bunkers.map((b): Hazard => ({ kind: "bunker", holes: b.holes, at: at(b.at) })), ...a.trees.map((t): Hazard => ({ kind: "tree", holes: t.holes, at: at(t.at) }))],
  };
}
