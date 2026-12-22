import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";
import { pickHeadline, type Headline } from "./headline-number";
import { getOpenDecisions, type ItemRow, type TopicDetail } from "./dashboard";

/**
 * Priority score for topics ("balanced"): activity is the base, a Select Board goal and big dollars add a boost.
 *
 *   activity = Σ over mentions of  where × weight × 0.5^(age in days / 30)
 *   score    = activity × (1 + 0.5·strategic + 0.5·money)   (money from the headline figure, not the biggest)
 *
 * where:    Select Board / Town Meeting ×3, other main boards (finance, capital, school committees) ×2,
 *           working boards (Planning, ZBA, ConCom, Health…) ×1.5, everything else ×1
 * weight:   from the summary item: must-know ×2, money ×1.5, getting attention ×1.2, good to know ×0.7;
 *           ×1.5 more when the item's tax impact is high, ×1.2 when medium
 * strategic: 1 if any mention is tagged with a Select Board goal, else 0
 * money:    0–1 on a log scale of the largest dollar figure ($10K → 0, $10M+ → 1)
 *
 * Evidence comes from topic_mentions: meeting items count in full; document cards (×0.5) and search matches
 * (×0.5, or ×0.2 for a passing mention) count less, since a report repeats what meetings already covered.
 *
 * The score is 0–100 relative to the top topic. An admin boost then adds points (disclosed on the page, and it
 * expires), and a featured topic is always in the top five. Every input is kept so the Research view can show its working.
 *
 * Reader interest adds up to 10 points once a topic has at least 25 unique readers in 14 days:
 *   interest = min(10, 10 × log2(1 + readers / median readers) / 3)      (median over topics with any readers)
 * Small on purpose: interest nudges, evidence decides. worker/towndigest/rank.py is the Python copy of all this.
 */

export const INTEREST_MIN_READERS = 25;
export const INTEREST_MAX = 10;

export function interestPoints(readers: number, median: number) {
  if (readers < INTEREST_MIN_READERS || median <= 0) return 0;
  return Math.min(INTEREST_MAX, Math.round((10 * Math.log2(1 + readers / median)) / 3));
}

export const HALF_LIFE_DAYS = 30;
export const TOP_N = 5;   // The Southborough Five

export const BOARD_WEIGHT_NOTE = "Select Board & Town Meeting ×3 · finance, capital & school committees ×2 · Planning, ZBA, ConCom, Health & similar ×1.5 · other boards ×1";

export function boardWeight(board: string, priority: number) {
  if (/^(select[ -]board|town[ -]meeting)/i.test(board)) return 3;
  if (priority <= 1) return 2;
  if (priority === 2) return 1.5;
  return 1;
}

const CATEGORY_WEIGHT: Record<string, number> = { must_know: 2, money: 1.5, attention: 1.2, nice: 0.7 };
const SOURCE_WEIGHT: Record<string, number> = { meeting_item: 1, card: 0.5, sweep: 0.5, admin: 1 };
export const BOOST_LABEL: Record<number, string> = { 10: "Nudge", 20: "Raise", 35: "Priority" };
const TAX_WEIGHT: Record<string, number> = { high: 1.5, medium: 1.2 };

export type Heat = "hot" | "warm" | "steady" | "quiet";
export const HEAT_LABEL: Record<Heat, string> = { hot: "Hot", warm: "Warm", steady: "Steady", quiet: "Quiet" };

export type TopicScore = {
  topic_id: string;
  title: string;
  status: string;
  data: TopicDetail["data"];
  rank: number;
  score: number;          // 0–100: base score + admin boost, capped at 100
  base_score: number;     // 0–100, relative to the top topic, from the evidence alone
  boost: number;          // admin points in effect (0 when none or expired)
  boost_reason: string | null;
  boost_until: string | null;
  interest: number;       // reader-interest points (0–10)
  readers_14d: number;    // unique readers of the topic page in the last 14 days
  featured: boolean;
  origin: "discovered" | "admin";
  brief: string | null;   // admin description, shown until the topic has a written summary
  raw: number;
  activity: number;
  strategic: boolean;
  money: number;          // 0–1
  biggest_usd: number | null;
  /** The figure `money` weighs: the headline when it is a whole budget or project cost, else the biggest. */
  money_usd: number | null;
  /** The number that matters now (headline-number.ts); `money` weighs this, not the biggest figure. */
  headline: Headline | null;
  headline_also: Headline | null;   // a second, clearly labeled figure when it adds something
  goal_ids: string[];
  mentions: number;
  documents: number;      // documents with evidence (cards, search matches)
  mentions_30d: number;
  mentions_prev_30d: number;
  meetings: number;
  bodies: { name: string; n: number; weight: number }[];
  top_body: string | null;
  first_date: string | null;
  last_date: string | null;
  weekly: number[];       // mentions per week, oldest first, last 16 weeks
  /** Rank at each of the last TRAIL_WEEKS weeks, oldest first, today last (null: nothing on record yet). See `trailOf`. */
  trail: (number | null)[];
  /** Places moved in the ranking since a week ago (+ = up); null when it wasn't on record then. */
  moved: number | null;
  /** This week's new evidence: meeting items by board, most first, and pages found in documents. */
  week: { boards: { name: string; n: number }[]; documents: number };
  boards_30d: number;     // boards that took it up in the last 30 days
  heat: Heat;
  trend: "rising" | "falling" | "flat" | "new";
  tax_level: "high" | "medium" | null;
  area_id: string | null;        // home area (topic_areas)
  also_area_ids: string[];       // other areas it is listed under
  parent_topic_id: string | null;
};

type MentionRow = {
  topic_id: string; source: string; relevance: string; meeting_date: string; board: string; priority: number;
  meeting_id: number | null; document_id: number | null; doc_title: string | null; doc_url: string | null; page: number | null; ref: string;
  category: string; tax_level: string | null; goal_ids: string[]; max_amount: number | null; title: string | null;
};

type TopicRow = {
  topic_id: string; title: string; status: string; data: TopicDetail["data"]; first_seen: string | null;
  origin: "discovered" | "admin"; brief: string | null; boost: number; boost_reason: string | null; boost_until: string | null; featured: boolean; usd_ignore: string[];
  area_id: string | null; also_area_ids: string[]; parent_topic_id: string | null;
};

/** Names where a mention's dollar figure comes from, so an editor can set it aside (topics.usd_ignore). */
export const usdKey = (m: { document_id: number | null; meeting_id: number | null }) =>
  m.document_id ? `document:${m.document_id}` : m.meeting_id ? `meeting:${m.meeting_id}` : "";

/** A topic's "biggest dollar figure" only counts evidence from the last ~13 months: older annual reports carry
 *  whole-section totals from years ago that say nothing about what is at stake now. Keep in step with worker rank.py. */
export const FIGURE_MAX_AGE_DAYS = 400;

/** How far back the rank trail goes. */
export const TRAIL_WEEKS = 12;

const DAY = 86_400_000;
const today = () => new Date(new Date().toISOString().slice(0, 10) + "T12:00:00").getTime();
const age = (d: string) => Math.max(0, (today() - new Date(d + "T12:00:00").getTime()) / DAY);

/** 0-1 on a log scale: $10,000 is 0, $10 million and up is 1. */
export function moneyFactor(usd: number | null) {
  if (!usd || usd < 10_000) return 0;
  return Math.min(1, (Math.log10(usd) - 4) / 3);
}

/** Every topic, ranked. Cached per request. */
export const getTopicScores = cache(async (): Promise<TopicScore[]> => {
  const [topics, mentions, events, views, pinRows] = await Promise.all([
    q<TopicRow>(
      `SELECT topic_id, title, status, data, to_char(first_seen,'YYYY-MM-DD') AS first_seen, origin, featured, brief,
              CASE WHEN boost_until IS NULL OR boost_until >= current_date THEN boost ELSE 0 END AS boost,
              boost_reason, to_char(boost_until,'YYYY-MM-DD') AS boost_until, usd_ignore, area_id, also_area_ids, parent_topic_id
         FROM topics WHERE town_slug=$1 AND NOT hidden`, [TOWN]),
    q<MentionRow>(
      `SELECT m.topic_id, m.source, m.relevance, to_char(m.event_date,'YYYY-MM-DD') AS meeting_date, coalesce(m.board,'') AS board,
              coalesce(m.board_priority, 3) AS priority, m.meeting_id, m.document_id, d.title AS doc_title, d.url AS doc_url, m.page, m.ref,
              coalesce(m.category,'nice') AS category, m.tax_level, m.goal_ids, m.max_usd AS max_amount, m.title
         FROM topic_mentions m LEFT JOIN documents d ON d.id = m.document_id
        WHERE m.town_slug=$1 AND m.status='accepted' AND m.event_date IS NOT NULL`, [TOWN]),
    q<{ topic_id: string; first: string; last: string }>(
      `SELECT topic_id, to_char(min(event_date),'YYYY-MM-DD') AS first, to_char(max(event_date),'YYYY-MM-DD') AS last
         FROM topic_events WHERE town_slug=$1 GROUP BY topic_id`, [TOWN]),
    q<{ topic_id: string; readers: number }>(
      `SELECT topic_id, sum(uniques)::int AS readers FROM topic_views_daily
        WHERE town_slug=$1 AND day > current_date - 14 GROUP BY topic_id`, [TOWN]),
    q<{ topic_id: string; target_key: string }>(
      `SELECT topic_id, target_key FROM curations WHERE town_slug=$1 AND target_kind='key_number' AND action='pin' AND revoked_at IS NULL`, [TOWN]),
  ]);
  const headPins = new Map(pinRows.map((r) => [r.topic_id, r.target_key]));
  const readers = new Map(views.map((v) => [v.topic_id, v.readers]));
  const counts = views.map((v) => v.readers).filter((n) => n > 0).sort((a, b) => a - b);
  const median = counts.length ? (counts[(counts.length - 1) >> 1] + counts[counts.length >> 1]) / 2 : 0;

  const byTopic = new Map<string, MentionRow[]>();
  for (const m of mentions) byTopic.set(m.topic_id, [...(byTopic.get(m.topic_id) ?? []), m]);
  const evBy = new Map(events.map((e) => [e.topic_id, e]));

  const rows = topics.map((t) => {
    const ms = byTopic.get(t.topic_id) ?? [];
    let activity = 0;
    const bodies = new Map<string, { n: number; weight: number }>();
    const weekly = Array(16).fill(0) as number[];
    let m30 = 0, mPrev = 0, biggest: number | null = null, tax: "high" | "medium" | null = null;
    const goals = new Set<string>();
    const past = Array(TRAIL_WEEKS + 1).fill(0) as number[];   // activity as it stood k weeks ago
    const week = new Map<string, number>(), boards30 = new Set<string>();
    let weekDocs = 0;
    for (const m of ms) {
      const a = age(m.meeting_date);
      const bw = boardWeight(m.board, m.priority);
      const sw = m.source === "sweep" && m.relevance === "mention" ? 0.2 : SOURCE_WEIGHT[m.source] ?? 0.5;
      const w = (CATEGORY_WEIGHT[m.category] ?? 0.7) * (TAX_WEIGHT[m.tax_level ?? ""] ?? 1) * sw;
      activity += bw * w * Math.pow(0.5, a / HALF_LIFE_DAYS);
      for (let k = 0; k <= TRAIL_WEEKS && k * 7 <= a; k++) past[k] += bw * w * Math.pow(0.5, (a - k * 7) / HALF_LIFE_DAYS);
      if (a < 7) { if (m.source === "meeting_item") week.set(m.board, (week.get(m.board) ?? 0) + 1); else weekDocs += 1; }
      if (a <= 30 && m.source === "meeting_item") boards30.add(m.board);
      if (m.source === "meeting_item") {
        const b = bodies.get(m.board) ?? { n: 0, weight: bw };
        b.n += 1; bodies.set(m.board, b);
      }
      const wk = Math.floor(a / 7);
      if (wk < 16) weekly[15 - wk] += 1;
      if (a <= 30) m30 += 1; else if (a <= 60) mPrev += 1;
      if (m.max_amount && a <= FIGURE_MAX_AGE_DAYS && (!biggest || m.max_amount > biggest) && !t.usd_ignore?.includes(usdKey(m))) {
        biggest = m.max_amount;
      }
      if (m.tax_level === "high") tax = "high"; else if (m.tax_level === "medium" && !tax) tax = "medium";
      m.goal_ids.forEach((g) => goals.add(g));
    }
    for (const k of t.data.key_numbers ?? [])
      if (k.unit === "usd" && k.scope !== "related" && (!biggest || k.value > biggest) && !t.usd_ignore?.includes(`key:${k.label}`)) biggest = k.value;

    // Money weight follows the headline figure when it is a whole budget or project cost (total / cost); a request or
    // income alone says too little of the stakes, so those topics keep the biggest figure. Keep in step with rank.py.
    const { headline, also } = pickHeadline(t.data.key_numbers as never, t.usd_ignore ?? [], Date.now(), headPins.get(t.topic_id) ?? null);
    const moneyUsd = headline && (headline.role === "total" || headline.role === "cost") ? headline.value : biggest;
    const money = moneyFactor(moneyUsd);
    const strategic = goals.size > 0;
    const lift = 1 + 0.5 * (strategic ? 1 : 0) + 0.5 * money;
    const raw = activity * lift;
    const dates = ms.map((m) => m.meeting_date).sort();
    const docs = new Set(ms.filter((m) => m.document_id).map((m) => m.document_id));
    const ev = evBy.get(t.topic_id);
    const first = [t.first_seen, ev?.first, dates[0]].filter(Boolean).sort()[0] ?? null;
    const last = [ev?.last, dates.at(-1)].filter(Boolean).sort().at(-1) ?? null;
    const bodyList = [...bodies.entries()].map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.weight * b.n - a.weight * a.n);
    const firstAge = first ? age(first) : 999;
    return {
      topic_id: t.topic_id, title: t.title, status: t.status, data: t.data,
      rank: 0, score: 0, base_score: 0, boost: Number(t.boost) || 0, boost_reason: t.boost_reason, boost_until: t.boost_until,
      readers_14d: readers.get(t.topic_id) ?? 0, interest: interestPoints(readers.get(t.topic_id) ?? 0, median),
      featured: t.featured, origin: t.origin, brief: t.brief,
      raw, activity, strategic, money, money_usd: moneyUsd, biggest_usd: biggest, headline, headline_also: also, goal_ids: [...goals],
      mentions: ms.length, documents: docs.size, mentions_30d: m30, mentions_prev_30d: mPrev,
      meetings: new Set(ms.filter((m) => m.meeting_id).map((m) => m.meeting_id)).size,
      bodies: bodyList, top_body: bodyList[0]?.name ?? null,
      first_date: first, last_date: last, weekly,
      past: past.map((x) => x * lift), trail: [] as (number | null)[], moved: null as number | null, boards_30d: boards30.size,
      week: { boards: [...week].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n), documents: weekDocs },
      heat: "quiet" as Heat,
      trend: (firstAge <= 30 ? "new" : m30 > mPrev * 1.25 ? "rising" : m30 < mPrev * 0.75 ? "falling" : "flat") as TopicScore["trend"],
      tax_level: tax, area_id: t.area_id, also_area_ids: t.also_area_ids ?? [], parent_topic_id: t.parent_topic_id,
    };
  });

  const max = Math.max(0, ...rows.filter((r) => r.status !== "closed").map((r) => r.raw)) || 1;
  for (const r of rows) {
    r.base_score = Math.min(100, Math.round((100 * r.raw) / max));
    r.score = Math.min(100, r.base_score + r.boost + r.interest);
    r.heat = r.score >= 50 ? "hot" : r.score >= 20 ? "warm" : r.score >= 8 ? "steady" : "quiet";
  }
  rows.sort((a, b) => (a.status === "closed" ? 1 : 0) - (b.status === "closed" ? 1 : 0) || b.score - a.score || b.raw - a.raw);
  // A featured topic is always in the top five: it takes the fifth place unless it ranks higher on its own.
  const f = rows.findIndex((r) => r.featured && r.status !== "closed");
  if (f >= TOP_N) rows.splice(TOP_N - 1, 0, ...rows.splice(f, 1));
  rows.forEach((r, i) => { r.rank = i + 1; });
  setTrails(rows);
  return rows.map(({ past: _past, ...r }) => r);
});

/**
 * Where each topic ranked in past weeks: today's formula, run on what was on record by then, over the topics tracked
 * now. The saved daily ranks (topic_score_history) can't be compared week to week for this: the number of topics
 * tracked went from 54 to 125 in December 2026, which moves every rank without anything happening in town.
 * An editor's points and reader interest are left out, so a move always means the record changed.
 */
function setTrails(rows: { status: string; past: number[]; trail: (number | null)[]; moved: number | null }[]) {
  const open = rows.filter((r) => r.status !== "closed");
  for (let k = TRAIL_WEEKS; k >= 0; k--) {
    const order = open.filter((r) => r.past[k] > 0).sort((a, b) => b.past[k] - a.past[k]);
    const at = new Map(order.map((r, i) => [r, i + 1]));
    for (const r of open) r.trail.push(at.get(r) ?? null);
  }
  for (const r of open) {
    const now = r.trail[TRAIL_WEEKS], was = r.trail[TRAIL_WEEKS - 1];
    r.moved = now != null && was != null ? was - now : null;
  }
}

/**
 * Rank history from the daily snapshots (topic_score_history, written by the worker's enrichment run):
 * each topic's rank a week ago, and whether it is new to the Five since then.
 */
export const getRankHistory = cache(async () => {
  const rows = await q<{ topic_id: string; rank: number }>(
    `SELECT topic_id, rank FROM topic_score_history
      WHERE town_slug=$1 AND day = (SELECT max(day) FROM topic_score_history WHERE town_slug=$1 AND day <= current_date - 7)`,
    [TOWN]);
  return { weekAgo: new Map(rows.map((r) => [r.topic_id, r.rank])), known: rows.length > 0 };
});

/** Ids a model made up that were merged into a topic: alias → topic. */
export const getTopicAliases = cache(async () => {
  const rows = await q<{ alias_id: string; topic_id: string }>(
    "SELECT alias_id, topic_id FROM topic_aliases WHERE town_slug=$1", [TOWN]);
  return new Map(rows.map((r) => [r.alias_id, r.topic_id]));
});

export async function getTopicScore(topicId: string) {
  return (await getTopicScores()).find((t) => t.topic_id === topicId) ?? null;
}

/** Goal titles by id (for linking topics to the Select Board's goals). */
export const getGoalTitles = cache(async () => {
  const rows = await q<{ goal_id: string; title: string; area: string }>(
    "SELECT goal_id, title, area FROM goals WHERE town_slug=$1", [TOWN]);
  return new Map(rows.map((r) => [r.goal_id, r]));
});

// ---------------- decisions ----------------


export type RankedDecision = ItemRow & {
  importance: number;                    // 0–100
  why: { strategic: boolean; topic_score: number; usd: number | null; tax: string | null; board_weight: number };
  topic_title: string | null;
};

/**
 * Upcoming decisions, ranked by importance (balanced):
 *   45% how much of a priority its topic is (the topic score)
 *   20% tied to a Select Board goal
 *   20% money at stake (largest dollar figure, or a high/medium tax impact)
 *   15% which body decides (Select Board / Town Meeting highest)
 */
export async function getRankedDecisions(days = 90): Promise<RankedDecision[]> {
  const [rows, scores, aliases] = await Promise.all([getOpenDecisions(days), getTopicScores(), getTopicAliases()]);
  const byId = new Map(scores.map((s) => [s.topic_id, s]));
  const ranked = rows.map((r) => {
    r.item.topic_id = aliases.get(r.item.topic_id) ?? r.item.topic_id;
    const t = byId.get(r.item.topic_id);
    const goalIds = r.item.goal_ids ?? [];
    const strategic = goalIds.length > 0 || !!t?.strategic;
    const usd = Math.max(0, ...r.item.amounts.map((a) => a.amount_usd)) || null;
    const tax = r.item.tax_impact.level;
    const money = Math.max(moneyFactor(usd), tax === "high" ? 1 : tax === "medium" ? 0.6 : 0);
    const decider = r.item.decision.decided_by_body ?? r.board;
    const bw = boardWeight(decider, /select board|town meeting/i.test(decider) ? 1 : r.priority);
    const importance = Math.round(100 * (0.45 * (t?.score ?? 0) / 100 + 0.2 * (strategic ? 1 : 0) + 0.2 * money + 0.15 * bw / 3));
    return { ...r, importance, topic_title: t?.title ?? null,
             why: { strategic, topic_score: t?.score ?? 0, usd, tax: tax === "high" || tax === "medium" ? tax : null, board_weight: bw } };
  });
  // The same decision often shows up in several meetings: keep the most recent mention of each topic + next step.
  const seen = new Set<string>();
  return ranked
    .sort((a, b) => b.meeting_date.localeCompare(a.meeting_date))
    .filter((r) => {
      const k = `${r.item.topic_id}|${(r.item.decision.next_step ?? r.item.title).toLowerCase().slice(0, 60)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => b.importance - a.importance || (a.item.decision.decide_by ?? "9").localeCompare(b.item.decision.decide_by ?? "9"));
}
