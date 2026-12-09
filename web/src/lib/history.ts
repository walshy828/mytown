import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";

/**
 * Department histories, written by `python -m towndigest.history --build` from every carded annual town report:
 * each year's account, whether later reports say the department did what it said it would, and the numbers it
 * reports year after year (see worker/towndigest/history.py).
 */
export type PromiseStatus = "done" | "in_progress" | "repeated" | "changed" | "no_word";
export type PromiseRow = {
  id: string; year: number; years: number[]; what: string; kind: string; by_when: string | null; page: number | null;
  status: PromiseStatus; note: string; evidence: { year: number; text: string }[];
};
export type Series = { label: string; unit: string; higher_is: "good" | "bad" | "neutral"; points: { year: number; value: number; as_printed: string }[] };
export type YearEntry = {
  year: number; doc: number; url: string; name: string; summary: string; pages: number[];
  staff: { name: string; role: string }[]; accomplishments: string[]; challenges: string[];
};
export type BodyHistory = { body: string; years: number[]; timeline: YearEntry[]; promises: PromiseRow[] | null; series: Series[] };
type HistoryFile = { source: string; aliases: Record<string, string>; bodies: Record<string, BodyHistory> };

const FILE = path.join(process.cwd(), "content", "government", "history.json");

const load = cache((): HistoryFile | null => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
});

/** The history id for a department id as one report's reader named it ("dpw" → "public-works"). */
export function historyId(body: string): string | null {
  const f = load();
  if (!f) return null;
  const id = f.aliases[body] ?? body;
  return f.bodies[id] ? id : null;
}

export const getBodyHistory = cache((id: string): BodyHistory | null => load()?.bodies[id] ?? null);

export const getAllHistories = cache((): BodyHistory[] => Object.values(load()?.bodies ?? {}));

export const STATUS_LABEL: Record<PromiseStatus, string> = {
  done: "Done", in_progress: "Under way", repeated: "Promised again", changed: "Dropped or changed", no_word: "Not mentioned again",
};

/** Tally of promise outcomes for one department (or all). */
export function tally(rows: PromiseRow[]) {
  const t: Record<PromiseStatus, number> = { done: 0, in_progress: 0, repeated: 0, changed: 0, no_word: 0 };
  for (const r of rows) t[r.status]++;
  return t;
}

/** The department's name as its latest report gives it, without "(continued)". */
export const displayName = (h: BodyHistory) =>
  (h.timeline.at(-1)?.name ?? h.body).replace(/\s*\((continued|cont\.?|[^)]*report)\)\s*$/i, "").replace(/\s*Report$/i, "")
    .replace(/^Senior Center\/Council on Aging$/i, "Council on Aging (Senior Center)");
