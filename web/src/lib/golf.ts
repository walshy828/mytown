import fs from "node:fs";
import path from "node:path";
import { cache } from "react";

/** The town golf course, built by `python -m towndigest.golf` from towns/<slug>/golf.yaml. */
export type Cite = { href: string; label: string };
type Cited = { cite: Cite; also?: Cite };
export type Season = Cited & { year: number; rounds: number; gross: number | null; share_printed: number | null };
export type GolfData = {
  town: string; as_of: string; topic: string; board: string; name: string; former_name: string;
  facts: (Cited & { label: string; value: string; note: string })[];
  history: (Cited & { when: string; text: string })[];
  ownership: (Cited & { label: string; text: string })[];
  money_in_the_course: (Cited & { year: number; what: string; amount: string; paid_by: string; status: "paying" | "paid" | "approved" })[];
  debt: Cited & { note: string; issues: (Cited & { name: string; principal: string; interest: string })[] };
  operator: { company: string; contract_name: string; terms: (Cited & { label: string; text: string })[] };
  seasons: Season[];
  deal: { threshold: number; low_rate: number; high_rate: number };
  fee: Cited & { round: number; note: string; debate: (Cited & { who: string; text: string })[] };
  fund: { intro: string; entries: (Cited & { when: string; text: string })[] };
  irrigation: Cited & { summary: string; steps: (Cited & { label: string; text: string })[] };
  building: (Cited & { when: string; text: string })[];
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
