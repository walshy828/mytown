import type { ItemRow } from "./dashboard";
import type { nextStep } from "@/components/topic-bits";

export type Step = { date: string | null; who: string | null; what: string; done: boolean; meeting_id?: number | null };

/**
 * The decision path, built from the record: votes already taken on this topic, decisions still ahead
 * (with their deciding body and date), and the topic's next deadline. Sorted by date.
 */
export function decisionPath(items: ItemRow[], next: ReturnType<typeof nextStep>, research: boolean): Step[] {
  const today = new Date().toISOString().slice(0, 10);
  const done: Step[] = [], ahead: Step[] = [];
  const seen = new Set<string>();
  // The topic's own next deadline goes first, so it wins over item-level steps on the same date.
  if (next) (next.past ? done : ahead).push({ date: next.date, who: next.body, what: next.what, done: next.past });
  if (next?.date) seen.add(`${next.date}|${next.body}`);
  for (const r of [...items].reverse()) {
    const d = r.item.decision;
    if (d.status === "voted") {
      const k = `${r.meeting_date}|${(d.outcome ?? r.item.title).toLowerCase().slice(0, 50)}`;
      if (!seen.has(k)) { seen.add(k); done.push({ date: r.meeting_date, who: r.board, what: d.outcome ?? r.item.title, done: true, meeting_id: r.meeting_id }); }
    } else if (["scheduled", "discussed"].includes(d.status) && d.next_step && (research ? true : !!d.decide_by) && (!d.decide_by || d.decide_by >= today)) {
      const who = d.decided_by_body ?? r.board;
      const k = `${d.decide_by}|${who}`;
      if (!seen.has(k)) { seen.add(k); ahead.push({ date: d.decide_by, who, what: d.next_step, done: false, meeting_id: r.meeting_id }); }
    }
  }
  const byDate = (a: Step, b: Step) => (a.date ?? "9999").localeCompare(b.date ?? "9999");
  return [...done.sort(byDate), ...ahead.sort(byDate)];
}
