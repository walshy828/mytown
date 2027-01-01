import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";

/**
 * Capital and debt outlook and the town's accounts, hand-kept in towns/<slug>/money_plan.yaml and built by
 * `python -m towndigest.money_plan` (which checks every figure against the page it cites). The FY28 request list
 * itself is in the capital ledger (lib/capital.ts).
 */
export type Cite = { href: string; doc?: number; page?: number; meeting?: number; item?: number | null };
type Cited = { text: string; cite: Cite };

/** What was borrowed behind one step of the jump, and where it was voted. `ballot` = the May 2026 question that put it outside the levy limit. */
export type NewLoan = { id: string; what: string; amount: number; years?: number; cite: Cite; article: { meeting: string; num: number }; ballot?: number; topic?: string };
export type JumpPart = { label: string; short: string; printed: string; loan?: NewLoan };
export type RoadKind = "rebuild" | "resurface" | "seal" | "crack";
type Contract = { contractor: string; amount: number; due: string; cite: Cite };
export type RoadProgram = {
  title: string; authorized: { roads: number; sidewalks: number; cite: Cite }; peak_said: Cited & { video: string };
  /** Payments by phase on the plan of March 2026, one value per `debt_plan.years`. */
  payments: { cite: Cite; term: number; rate: number; phases: { amount: number; values: number[] }[]; sidewalks: { amount: number; values: number[] }; total: number[] };
  household: { cite: Cite; value: number; values: number[] };
  status: { as_of: string; paving: Contract; sidewalks: Contract; done: string[]; note: string; note_cite: Cite };
  plan: { cite: Cite; note: string; note_cite: Cite; years: ({ year: number; cost: number; costs: Record<RoadKind, number> } & Record<RoadKind, string[]>)[] };
};

/** Who pays a loan back: taxes (the general fund), water users, Community Preservation money, or ambulance bills. */
export type Payer = "general" | "water" | "cpa" | "ambulance";
/** One project on the ten-year bond plan. `fy` = bond year; `likely` = likely to come to a vote (docs/borrowing-design.md), not to pass. */
export type ProposedLoan = {
  id: string; /** What the money is for: a Category id. */ category: string; from: string; fy: number; name: string; amount: number; term: number; pays: Payer; likely: boolean; why: string; cite: Cite; topic?: string;
  options?: { id: string; label: string; amount: number; note: string; cite: Cite }[];
  /** State aid taken off from the start, and kinds offered with one tap (keys of `proposed.aid`). */ aid?: string; try?: string[]; aid_note?: string; aid_links?: AidLink[];
};
export type AidLink = { label: string; cite?: Cite; href?: string };
/** A kind of state aid, as a percent of a project's cost. */
export type Aid = { label: string; pct: number; note: string; links: AidLink[] };

/** A rate or share a reader can pick on /borrowing/waiting, with where it comes from: one of our records (`cite`) or an outside page (`href`). */
export type WaitPick = { id: string; pct: number; label: string; note: string; cite?: Cite; href?: string };
/** What a wait costs beside the price: a second study, repairs to the old building. `project` = only for that one. */
export type WaitExtra = { id: string; project?: string; amount: number; label: string; note: string; cite: Cite; video?: string };
/** /borrowing/waiting (docs/cost-of-waiting-design.md). */
export type Waiting = {
  start: { years: number; price: string; share: string }; projects: string[]; opens: { project: string; now: number; later: number; second_try: number };
  price: WaitPick[]; /** The state's headline rate for the town. */ base: { pct: number; cite: Cite }; share: WaitPick[]; extras: WaitExtra[];
  /** A price index by year. */ index: { href: string; values: Record<string, number> };
  state_cost: { from: number; to: number; low: number; high: number; pct: number; href: string };
  counted: { years: number[]; values: number[] }; limit: { from: number; to: number; when: string; href: string }; suburbs: { formula: number; paid: number; href: string };
};

/** What borrowing is for (money_plan.yaml `categories`), in chart color order. */
export type Category = { id: string; label: string; icon: import("./visual").IconName; loans: string[] };

export type MoneyPlan = {
  as_of: string;
  capital: {
    title: string; cite: Cite; caveat?: Cited;
    spend_trend: {
      cite: Cite; years: number[]; proposed: number[]; note?: string;
      general_fund: { capital: number[]; debt: number[]; budget: number[] };
      water_fund: { capital: number[]; debt: number[]; budget: number[] };
    };
    fy28: { cite: Cite; new_requests: number; maintenance: number; lease: number; total: number; priority_note: string; later: Cited[] };
    debt_outlook: {
      cite: Cite; years: number[]; funds: { id: string; label: string; values: number[] }[]; total: number[];
      jump: { headline: string; parts: JumpPart[] };
    };
    debt_plan: { cite: Cite; years: number[]; other_total: number[]; bonded: number[]; atm_2026: { label: string; values: number[] }; approved_unbonded: { label: string; values: number[]; since: Cited } };
    roads: RoadProgram;
    bond_plan: { cite: Cite; total: number; note?: string; note_cite?: Cite; years: { fy: number; amount: number; projects: string[] }[] };
    rates: {
      seen: { when: string; what: string; length: string; rate: number; href: string }[]; notes: { amount: string; due: string; url: string };
      sale_video: string; high_video: string; refinanced: { href: string }; rating: { href: string }; existing: { href: string };
    };
    categories: Category[]; proposed: { rate: number; rate_cite: Cite; aid: Record<string, Aid>; projects: ProposedLoan[] };
    waiting: Waiting;
  };
  accounts: {
    policy: { title: string; cite: Cite; total_target: Cited; targets: { id: string; label: string; target: string; cite: Cite }[] };
    latest: { id: string; text: string; cite: Cite }[];
  };
};

const FILE = path.join(process.cwd(), "content", "money", "plan.json");

export const getMoneyPlan = cache((): MoneyPlan | null => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
});

/** "+$1.00M" or "–$0.15M" → dollars. */
export const printedAmount = (s: string) => (/^[-–−]/.test(s) ? -1 : 1) * Number(s.match(/[\d.]+/)?.[0] ?? 0) * 1e6;

/** The first year a loan behind the jump takes its first full payment. */
export const jumpYear = (p: MoneyPlan) => p.capital.debt_outlook.years[1];

const roadWords = (s: string) => s.replace(/\bTL\b/g, "town line").replace(/\bCL\b/g, "city line").replace(/Cul-de-sac/g, "the end").replace(/\brd\b/g, "Rd");

/** "Woodland Rd (Turnpike Rd to Bay Path Ln)" → the road, and which stretch of it. */
export function splitRoad(r: string): { name: string; part: string | null } {
  const m = r.match(/^(.*?)\s*\((.*)\)$/);
  return m ? { name: m[1], part: roadWords(m[2]) } : { name: r, part: null };
}

/** "Brush Fire Truck S- 24 ($0.6M)" → name "Brush Fire Truck S-24", amount "$0.6M", extra "". Display only. */
export function splitProject(p: string): { name: string; amount: string | null; extra: string | null } {
  const m = p.match(/^(.*?)\s*\((\$[\d.]+M)(?:\s*(each))?(?:,\s*(.*))?\)\s*$/);
  const tidy = (s: string) => s.replace(/(\w)-\s+(\d)/g, "$1-$2").replace(/\s+–\s+/g, ", ").trim();
  if (!m) return { name: tidy(p), amount: null, extra: null };
  return { name: tidy(m[1]), amount: m[2] + (m[3] ? " each" : ""), extra: m[4] ?? null };
}
