/**
 * A topic's headline dollar figure: the number that matters now, not the biggest one (ROADMAP §19).
 * Keep in step with worker/towndigest/headline_number.py (same order, same label reading).
 *   1. the topic's own whole figure before a part of it (`scope`; without one, a total is whole, and so is a budget
 *      request or cost at least half the largest total). `related` money (another topic's, or not the town's) never leads;
 *   2. latest fiscal year (`FY28` in the label, else the year of as_of);
 *   3. whole: furthest stage (approved > recommended > proposed > unknown), total > cost > request > revenue, latest
 *      as_of, larger value. Parts: spending before income, then the larger value.
 * Figures over MAX_AGE_DAYS old are used only when the topic has nothing newer, and never past STALE_AGE_DAYS.
 * `also` is a second figure only when it adds something: income beside spending, or the approved figure of an
 * earlier year while the lead is still only proposed or recommended.
 */
import type { NumberSource } from "./source";

// Same key as curation.figureKey (that file is server-only and queries the database; this one stays pure).
const figureKey = (unit: string, v: number) => { const r = Math.round(v * 100) / 100; return `${unit}:${Number.isInteger(r) ? r : r.toFixed(2).replace(/0$/, "")}`; };

export type Stage = "approved" | "recommended" | "proposed" | "unknown";
export type KeyNum = {
  label: string; value: number; unit: string; as_of: string | null; is_estimate: boolean; source?: NumberSource | null;
  role?: string | null; stage?: Stage | null; scope?: "whole" | "part" | "related" | null;
};
export type Headline = KeyNum & { stage: Stage };

const STAGE_RANK: Record<Stage, number> = { approved: 4, recommended: 3, proposed: 2, unknown: 1 };
const ROLE_RANK: Record<string, number> = { total: 4, cost: 3, request: 2, revenue: 1 };
const SPENDING = new Set(["total", "cost", "request"]);
const MAX_AGE_DAYS = 400, STALE_AGE_DAYS = 800;

const STRONG_APPROVED = /\b(approved|voted|appropriat\w*|adopted|authorized|passed)\b/i;
const RECOMMENDED = /\brecommend\w*/i;
const PROPOSED = /\b(propos\w*|draft|projected|option|request\w*|asked|estimate\w*|first|about)\b/i;
const WEAK_APPROVED = /\b(allocation|awarded|contract|signed|set by|town meeting)\b/i;
// Parts and changes are not the topic's number: "increase over FY27", "drop in new growth", "10-year average".
const PART = /\b(increase|decrease|drop|reduction|change|difference|average|annual increase|growth)\b|\bover FY/i;
// A price per unit or per month, and (for spending) per year, is not a total either. Yearly income is: that is how taxes come in.
const RATE = /\b(?:per (?:\S+ ){0,2}|a |each )(gallon|student|household|home|person|hour|day|month|ton|unit)\b|\bmonthly\b/i;
const YEARLY = /\b(per year|yearly)\b/i;
const BUDGET = /\bbudget\b/i;
const FY = /\bFY\s?'?(\d{2,4})\b/i;

export function stageOf(k: KeyNum): Stage {
  if (k.stage && k.stage in STAGE_RANK) return k.stage;
  const l = k.label ?? "";
  if (STRONG_APPROVED.test(l)) return "approved";
  if (RECOMMENDED.test(l)) return "recommended";
  if (PROPOSED.test(l) || k.role === "request") return "proposed";
  if (WEAK_APPROVED.test(l)) return "approved";
  return "unknown";
}

export function fiscalYear(k: KeyNum): number {
  const m = FY.exec(k.label ?? "");
  if (m) { const y = Number(m[1]); return y < 100 ? y + 2000 : y; }
  if (k.as_of && /^\d{4}-\d{2}/.test(k.as_of)) {
    const y = Number(k.as_of.slice(0, 4)), mo = Number(k.as_of.slice(5, 7));
    return mo >= 7 ? y + 1 : y;   // July-June fiscal year, named for the year it ends
  }
  return 0;
}

function isWhole(k: KeyNum, largestTotal: number): boolean {
  if (k.scope) return k.scope === "whole";
  if (k.role === "total") return true;
  return SPENDING.has(k.role ?? "") && largestTotal > 0 && k.value >= largestTotal / 2 && BUDGET.test(k.label ?? "");
}

function notWholeAmount(k: KeyNum): boolean {
  const l = k.label ?? "";
  return PART.test(l) || RATE.test(l) || (k.role !== "revenue" && YEARLY.test(l));
}

function within(k: KeyNum, todayMs: number, days: number): boolean {
  if (!k.as_of || !/^\d{4}-\d{2}-\d{2}/.test(k.as_of)) return true;
  const t = new Date(k.as_of.slice(0, 10) + "T12:00:00").getTime();
  return Number.isNaN(t) || (todayMs - t) / 86_400_000 <= days;
}

function cmp(a: KeyNum, b: KeyNum, largestTotal: number) {
  const wa = isWhole(a, largestTotal), wb = isWhole(b, largestTotal);
  if (wa !== wb) return wa ? -1 : 1;
  if (!wa) {
    return fiscalYear(b) - fiscalYear(a)
      || Number(SPENDING.has(b.role ?? "")) - Number(SPENDING.has(a.role ?? ""))
      || b.value - a.value
      || (b.as_of ?? "").localeCompare(a.as_of ?? "")
      || STAGE_RANK[stageOf(b)] - STAGE_RANK[stageOf(a)];
  }
  return fiscalYear(b) - fiscalYear(a)
    || STAGE_RANK[stageOf(b)] - STAGE_RANK[stageOf(a)]
    || (ROLE_RANK[b.role ?? ""] ?? 0) - (ROLE_RANK[a.role ?? ""] ?? 0)
    || (b.as_of ?? "").localeCompare(a.as_of ?? "")
    || b.value - a.value;
}

export function pickHeadline(keyNumbers: KeyNum[] | undefined, ignore: string[] = [], todayMs = Date.now(), pin: string | null = null): { headline: Headline | null; also: Headline | null } {
  const usable = (keyNumbers ?? []).filter((k) => k.unit === "usd" && !!k.value && !!k.role && k.role in ROLE_RANK
    && !ignore.includes(`key:${k.label}`) && k.scope !== "related" && !notWholeAmount(k));
  const recent = usable.filter((k) => within(k, todayMs, MAX_AGE_DAYS));
  const cs = recent.length ? recent : usable.filter((k) => within(k, todayMs, STALE_AGE_DAYS));
  const largestTotal = Math.max(0, ...cs.filter((k) => k.role === "total" && (!k.scope || k.scope === "whole")).map((k) => k.value));
  cs.sort((a, b) => cmp(a, b, largestTotal));
  // An editor's pin ("usd:<value>") leads whatever its role, stage or date; the rest follow as usual.
  const pinned = pin ? (keyNumbers ?? []).find((k) => k.unit === "usd" && !ignore.includes(`key:${k.label}`) && figureKey("usd", k.value) === pin) : undefined;
  if (pinned) cs.unshift(pinned);
  if (!cs.length) return { headline: null, also: null };
  const lead = cs[0], leadStage = stageOf(lead), leadSpend = SPENDING.has(lead.role!);
  const also = cs.slice(1).find((c) =>
    SPENDING.has(c.role!) !== leadSpend ||
    (leadStage !== "approved" && leadSpend && SPENDING.has(c.role!) && fiscalYear(c) < fiscalYear(lead) && stageOf(c) === "approved")) ?? null;
  const wrap = (k: KeyNum): Headline => ({ ...k, stage: stageOf(k) });
  return { headline: wrap(lead), also: also ? wrap(also) : null };
}

export const STAGE_WORD: Record<Stage, string> = { approved: "Approved", recommended: "Recommended", proposed: "Proposed", unknown: "Latest" };
