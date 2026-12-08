import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";
import { getOpenDecisions, type ItemRow, type TopicDetail } from "./dashboard";

/**
 * Priority score for topics ("balanced"): activity is the base, a Select Board goal and big dollars add a boost.
 *
 *   activity = Σ over mentions of  where × weight × 0.5^(age in days / 30)
 *   score    = activity × (1 + 0.5·strategic + 0.5·money)
 *
 * where:    Select Board / Town Meeting ×3, other main boards (finance, capital, school committees) ×2,
 *           working boards (Planning, ZBA, ConCom, Health…) ×1.5, everything else ×1
 * weight:   from the summary item: must-know ×2, money ×1.5, getting attention ×1.2, good to know ×0.7;
 *           ×1.5 more when the item's tax impact is high, ×1.2 when medium
 * strategic: 1 if any mention is tagged with a Select Board goal, else 0
 * money:    0–1 on a log scale of the largest dollar figure ($10K → 0, $10M+ → 1)
 *
 * The score is shown as 0–100 relative to the top topic. Every input is kept so the Research view can show its working.
 */

export const HALF_LIFE_DAYS = 30;

export const BOARD_WEIGHT_NOTE = "Select Board & Town Meeting ×3 · finance, capital & school committees ×2 · Planning, ZBA, ConCom, Health & similar ×1.5 · other boards ×1";

export function boardWeight(board: string, priority: number) {
  if (/^(select board|town meeting)/i.test(board)) return 3;
  if (priority <= 1) return 2;
  if (priority === 2) return 1.5;
  return 1;
}

const CATEGORY_WEIGHT: Record<string, number> = { must_know: 2, money: 1.5, attention: 1.2, nice: 0.7 };
const TAX_WEIGHT: Record<string, number> = { high: 1.5, medium: 1.2 };

export type Heat = "hot" | "warm" | "steady" | "quiet";
export const HEAT_LABEL: Record<Heat, string> = { hot: "Hot", warm: "Warm", steady: "Steady", quiet: "Quiet" };

export type TopicScore = {
  topic_id: string;
  title: string;
  status: string;
  data: TopicDetail["data"];
  rank: number;
  score: number;          // 0–100, relative to the top topic
  raw: number;
  activity: number;
  strategic: boolean;
  money: number;          // 0–1
  biggest_usd: number | null;
  goal_ids: string[];
  mentions: number;
  mentions_30d: number;
  mentions_prev_30d: number;
  meetings: number;
  bodies: { name: string; n: number; weight: number }[];
  top_body: string | null;
  first_date: string | null;
  last_date: string | null;
  weekly: number[];       // mentions per week, oldest first, last 16 weeks
  heat: Heat;
  trend: "rising" | "falling" | "flat" | "new";
  tax_level: "high" | "medium" | null;
};

type MentionRow = {
  topic_id: string; meeting_date: string; board: string; priority: number; meeting_id: number;
  category: string; tax_level: string | null; goal_ids: string[]; max_amount: number | null;
};

const DAY = 86_400_000;
const today = () => new Date(new Date().toISOString().slice(0, 10) + "T12:00:00").getTime();
const age = (d: string) => Math.max(0, (today() - new Date(d + "T12:00:00").getTime()) / DAY);

function moneyFactor(usd: number | null) {
  if (!usd || usd < 10_000) return 0;
  return Math.min(1, (Math.log10(usd) - 4) / 3);
}

/** Every topic, ranked. Cached per request. */
export const getTopicScores = cache(async (): Promise<TopicScore[]> => {
  const [topics, mentions, events] = await Promise.all([
    q<{ topic_id: string; title: string; status: string; data: TopicDetail["data"]; first_seen: string | null }>(
      "SELECT topic_id, title, status, data, to_char(first_seen,'YYYY-MM-DD') AS first_seen FROM topics WHERE town_slug=$1", [TOWN]),
    q<MentionRow>(
      `SELECT it->>'topic_id' AS topic_id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, b.name AS board, b.priority,
              s.meeting_id, coalesce(it->>'category','nice') AS category, it->'tax_impact'->>'level' AS tax_level,
              coalesce((SELECT array_agg(g) FROM jsonb_array_elements_text(coalesce(it->'goal_ids','[]'::jsonb)) g), '{}') AS goal_ids,
              (SELECT max((a->>'amount_usd')::numeric) FROM jsonb_array_elements(coalesce(it->'amounts','[]'::jsonb)) a)::float8 AS max_amount
         FROM meeting_summaries s
         JOIN meetings m ON m.id = s.meeting_id
         JOIN boards b ON b.id = m.board_id
         CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') it
        WHERE s.town_slug = $1 AND it->>'topic_id' IS NOT NULL`, [TOWN]),
    q<{ topic_id: string; first: string; last: string }>(
      `SELECT topic_id, to_char(min(event_date),'YYYY-MM-DD') AS first, to_char(max(event_date),'YYYY-MM-DD') AS last
         FROM topic_events WHERE town_slug=$1 GROUP BY topic_id`, [TOWN]),
  ]);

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
    for (const m of ms) {
      const a = age(m.meeting_date);
      const bw = boardWeight(m.board, m.priority);
      const w = (CATEGORY_WEIGHT[m.category] ?? 0.7) * (TAX_WEIGHT[m.tax_level ?? ""] ?? 1);
      activity += bw * w * Math.pow(0.5, a / HALF_LIFE_DAYS);
      const b = bodies.get(m.board) ?? { n: 0, weight: bw };
      b.n += 1; bodies.set(m.board, b);
      const wk = Math.floor(a / 7);
      if (wk < 16) weekly[15 - wk] += 1;
      if (a <= 30) m30 += 1; else if (a <= 60) mPrev += 1;
      if (m.max_amount && (!biggest || m.max_amount > biggest)) biggest = m.max_amount;
      if (m.tax_level === "high") tax = "high"; else if (m.tax_level === "medium" && !tax) tax = "medium";
      m.goal_ids.forEach((g) => goals.add(g));
    }
    for (const k of t.data.key_numbers ?? [])
      if (k.unit === "usd" && (!biggest || k.value > biggest)) biggest = k.value;

    const money = moneyFactor(biggest);
    const strategic = goals.size > 0;
    const raw = activity * (1 + 0.5 * (strategic ? 1 : 0) + 0.5 * money);
    const dates = ms.map((m) => m.meeting_date).sort();
    const ev = evBy.get(t.topic_id);
    const first = [t.first_seen, ev?.first, dates[0]].filter(Boolean).sort()[0] ?? null;
    const last = [ev?.last, dates.at(-1)].filter(Boolean).sort().at(-1) ?? null;
    const bodyList = [...bodies.entries()].map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.weight * b.n - a.weight * a.n);
    const firstAge = first ? age(first) : 999;
    return {
      topic_id: t.topic_id, title: t.title, status: t.status, data: t.data,
      rank: 0, score: 0, raw, activity, strategic, money, biggest_usd: biggest, goal_ids: [...goals],
      mentions: ms.length, mentions_30d: m30, mentions_prev_30d: mPrev,
      meetings: new Set(ms.map((m) => m.meeting_id)).size,
      bodies: bodyList, top_body: bodyList[0]?.name ?? null,
      first_date: first, last_date: last, weekly, heat: "quiet" as Heat,
      trend: (firstAge <= 30 ? "new" : m30 > mPrev * 1.25 ? "rising" : m30 < mPrev * 0.75 ? "falling" : "flat") as TopicScore["trend"],
      tax_level: tax,
    };
  });

  rows.sort((a, b) => (a.status === "closed" ? 1 : 0) - (b.status === "closed" ? 1 : 0) || b.raw - a.raw);
  const max = rows[0]?.raw || 1;
  rows.forEach((r, i) => {
    r.rank = i + 1;
    r.score = Math.round((100 * r.raw) / max);
    r.heat = r.score >= 50 ? "hot" : r.score >= 20 ? "warm" : r.score >= 8 ? "steady" : "quiet";
  });
  return rows;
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
  const [rows, scores] = await Promise.all([getOpenDecisions(days), getTopicScores()]);
  const byId = new Map(scores.map((s) => [s.topic_id, s]));
  const ranked = rows.map((r) => {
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
