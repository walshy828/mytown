import "server-only";
import { q, TOWN } from "./db";

/** The AI work budget (worker/towndigest/ai/budget.py): what each AI pass has waiting, its token estimate and impact
 * tier, written nightly as app_settings key `ai_budget`. Spent tokens come live from ai_usage (migration 0043). */

export const TIERS = ["high", "medium", "low", "skip"] as const;
export type Tier = (typeof TIERS)[number];
export type Bucket = { items: number; in_tokens: number; out_tokens: number; raw_tokens?: number };
export type BudgetPass = {
  id: string; label: string; model: string;
  tiers: Partial<Record<Tier, Bucket>>;
  weekly: Bucket | null;
  /** Discussion notes only: meetings left out of the tiers because they wait for an enhanced transcript. */
  on_mac?: number;
};
export type Spent = { pass: string; source: string; items: number; in_tokens: number; out_tokens: number; estimated: boolean };
export type AiBudget = {
  computed_at: string;
  passes: BudgetPass[];
  top: {
    cards: { id: number; title: string; tier: Tier; score: number; why: string[]; parts: number; in_tokens: number }[];
    cards_skip: { id: number; title: string; why: string[]; raw_tokens: number }[];
    dossiers: { topic_id: string; tier: Tier; due: boolean; rank: number; why: string[]; in_tokens: number }[];
  };
  chars_per_token: number;
};

export async function getAiBudget(): Promise<{ budget: AiBudget | null; spent: Spent[] }> {
  const [b, spent] = await Promise.all([
    q<{ value: AiBudget }>(`SELECT value FROM app_settings WHERE town_slug=$1 AND key='ai_budget'`, [TOWN]),
    q<Spent>(`SELECT pass, source, count(*)::int AS items, coalesce(sum(input_tokens),0)::float8 AS in_tokens,
                     coalesce(sum(output_tokens),0)::float8 AS out_tokens, bool_or(estimated) AS estimated
                FROM ai_usage WHERE town_slug=$1 AND created_at > now() - interval '30 days' GROUP BY 1, 2 ORDER BY 1, 2`, [TOWN])
      .catch(() => [] as Spent[]),   // migration 0043 not applied yet
  ]);
  return { budget: b[0]?.value ?? null, spent };
}

/** 1234567 → "1.2M", 45200 → "45K". */
export function fmtTokens(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(Math.round(n));
}

export const sumBucket = (bs: (Bucket | null | undefined)[]): Bucket =>
  bs.reduce<Bucket>((a, b) => b ? { items: a.items + b.items, in_tokens: a.in_tokens + b.in_tokens, out_tokens: a.out_tokens + b.out_tokens } : a,
    { items: 0, in_tokens: 0, out_tokens: 0 });
