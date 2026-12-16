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
      jump: { headline: string; parts: { label: string; printed: string }[] };
    };
    bond_plan: { cite: Cite; total: number; note?: string; note_cite?: Cite; years: { fy: number; amount: number; projects: string[] }[] };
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

/** "Brush Fire Truck S- 24 ($0.6M)" → name "Brush Fire Truck S-24", amount "$0.6M", extra "". Display only. */
export function splitProject(p: string): { name: string; amount: string | null; extra: string | null } {
  const m = p.match(/^(.*?)\s*\((\$[\d.]+M)(?:\s*(each))?(?:,\s*(.*))?\)\s*$/);
  const tidy = (s: string) => s.replace(/(\w)-\s+(\d)/g, "$1-$2").replace(/\s+–\s+/g, ", ").trim();
  if (!m) return { name: tidy(p), amount: null, extra: null };
  return { name: tidy(m[1]), amount: m[2] + (m[3] ? " each" : ""), extra: m[4] ?? null };
}
