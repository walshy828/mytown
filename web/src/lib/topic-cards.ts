import "server-only";
import { type Activity, agendaStep, getTopicActivity, shiftDay } from "./activity";
import { firstSentence, nextStep } from "@/components/topic-bits";
import { type ItemRow } from "./dashboard";
import { q, TOWN } from "./db";
import { nextOf, type Step, topicPath } from "./decision-path";
import type { TopicScore } from "./priority";
import { parseVote } from "./visual";

/** One dated thing on a topic, short enough for a list row. */
export type CardStep = { date: string | null; month?: boolean; who: string | null; text: string; vote?: string | null };

/** What the topics list says about a topic: the last thing done, the next one, and how far along it is. */
export type TopicCardInfo = {
  /** `done`: a roadmap stage finished or a vote taken. `talk`: only discussed so far. */
  last: (CardStep & { kind: "done" | "talk" }) | null;
  next: (CardStep & { overdue: boolean }) | null;
  /** Only for a topic with a roadmap, whose stages are the whole round. */
  progress: { steps: Step[]; now: number } | null;
};

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Every accepted meeting item of these topics, newest first, with just the fields the cards and roadmaps read. */
async function itemsByTopic(ids: string[]) {
  const rows = await q<ItemRow & { topic_id: string }>(
    // Each meeting's summary is unpacked once (MATERIALIZED), then matched to the mentions by ref.
    `WITH items AS MATERIALIZED (
       SELECT 'mi:' || s.meeting_id || ':' || (x.n - 1) AS ref,
              jsonb_build_object('title', it->'title', 'summary', it->'summary', 'decision', it->'decision') AS item
         FROM meeting_summaries s CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
        WHERE s.town_slug=$1 AND it->'editor_removed' IS NULL)
     SELECT tm.topic_id, tm.ref, tm.meeting_id, to_char(tm.event_date,'YYYY-MM-DD') AS meeting_date, coalesce(tm.board,'') AS board,
            coalesce(tm.board_priority, 3) AS priority, i.item
       FROM topic_mentions tm JOIN items i ON i.ref = tm.ref
      WHERE tm.town_slug=$1 AND tm.topic_id = ANY($2) AND tm.source='meeting_item' AND tm.status='accepted'
      ORDER BY tm.event_date DESC, tm.board_priority`, [TOWN, ids]);
  const by = new Map<string, ItemRow[]>();
  for (const r of rows) { const l = by.get(r.topic_id); if (l) l.push(r); else by.set(r.topic_id, [r]); }
  return by;
}

export async function getTopicCards(topics: TopicScore[]): Promise<Map<string, TopicCardInfo>> {
  const ids = topics.map((t) => t.topic_id), now = today();
  const [items, activity] = await Promise.all([itemsByTopic(ids), getTopicActivity(ids, now, shiftDay(now, 21))]);
  return new Map(topics.map((t) => [t.topic_id, cardInfo(t, items.get(t.topic_id) ?? [], activity.filter((a) => a.topic_id === t.topic_id), now)]));
}

function cardInfo(t: TopicScore, items: ItemRow[], activity: Activity[], now: string): TopicCardInfo {
  const roadmap = t.data.roadmap?.stages?.length ? t.data.roadmap : null;
  const path = roadmap ? topicPath(roadmap, items, nextStep(t), false) : [];
  const at = path.findIndex((s) => !s.done);
  const doneStep = path.filter((s) => s.done).at(-1);
  // A finished step can carry no date, or the date it takes effect (a contract that ends in 2027): the meeting that
  // settled it is when it was done.
  const settled = doneStep?.date && doneStep.date <= now;
  const doneOn = settled ? doneStep.date : doneStep?.items?.filter((r) => r.meeting_date <= now).at(-1)?.meeting_date ?? null;
  // The newest vote on record; else what was last talked about.
  const voted = items.find((r) => r.item.decision?.status === "voted" && r.meeting_date <= now);
  const talk = items.find((r) => r.meeting_date <= now);
  const last: TopicCardInfo["last"] = doneStep
    ? { kind: "done", date: doneOn, month: !!settled && doneStep.month, who: doneStep.who, text: doneStep.label ?? doneStep.what }
    : voted ? { kind: "done", date: voted.meeting_date, who: voted.board, text: voted.item.title, vote: parseVote(voted.item.decision.vote) ? voted.item.decision.vote : null }
    : talk ? { kind: "talk", date: talk.meeting_date, who: talk.board, text: talk.item.title } : null;
  const step = at >= 0 ? path[at] : null;
  const written = nextOf(path) ?? nextStep(t);
  const n = written && !written.past ? written : agendaStep(activity, now);
  const next: TopicCardInfo["next"] = step
    ? { date: step.date, month: step.month, who: step.who, text: step.label ?? step.what, overdue: !!step.overdue }
    : n && !n.past ? { date: n.date, who: n.body, text: firstSentence(n.what, 110), overdue: false } : null;
  return { last, next, progress: roadmap ? { steps: path, now: at } : null };
}
