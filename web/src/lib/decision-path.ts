import type { ItemRow } from "./dashboard";
import type { nextStep } from "@/components/topic-bits";

export type Step = {
  date: string | null; who: string | null; what: string; done: boolean; meeting_id?: number | null;
  /** Roadmap steps only: short name, the date is a month (YYYY-MM-01), anchor on the topic page, the items behind it. */
  label?: string; month?: boolean; anchor?: string; kind?: string; items?: ItemRow[];
  /** Its date has passed but no meeting record says it happened yet. */ overdue?: boolean;
};

/** topics.data.roadmap, written by the roadmap pass (worker/towndigest/ai/roadmap.py). */
export type Roadmap = {
  round: string | null; by: string; written_at?: string;
  stages: { label: string; body: string | null; date: string | null; what: string; happened: boolean; items: string[]; kind: string }[];
};

/** A step's date for people: "Dec 15" (or with the year), or "Oct 2026" when the record names only the month. */
export function stepDate(s: Pick<Step, "date" | "month">, year = false): string {
  if (!s.date) return "date not set";
  const d = new Date(s.date.slice(0, 10) + "T12:00:00");
  return s.month ? d.toLocaleDateString("en-US", { month: "short", year: "numeric" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
}

const itemRef = (r: ItemRow) => r.ref ?? (r.idx != null ? `mi:${r.meeting_id}:${r.idx}` : "");

/**
 * The topic's roadmap as steps, the same on Home's Five card and the topic page. Which stages are done and which is
 * next is worked out here, from today: a stage is done when an item says it happened (or a linked vote was taken),
 * or its date has passed and a meeting took it up; everything before a done stage is done too. Stages before the one
 * on the topic's next deadline count as done when they are undated or past. Where a topic has a roadmap, its next
 * stage is also "What happens next" (`nextOf`), so the rail and that box always agree.
 */
export function roadmapPath(roadmap: Roadmap, items: ItemRow[], next: ReturnType<typeof nextStep>,
  today = new Date().toISOString().slice(0, 10)): Step[] {
  const byRef = new Map(items.map((r) => [itemRef(r), r]));
  const stages = roadmap.stages.map((s, i) => {
    const listed = s.items.map((x) => byRef.get(x)).filter((r): r is ItemRow => !!r);
    // A meeting held after the roadmap was written: the stage's own board on the stage's own date counts as its record.
    const same = s.date && s.date.length === 10 && s.body
      ? items.filter((r) => r.meeting_date === s.date && r.board === s.body && !listed.includes(r)) : [];
    const rows = [...listed, ...same].sort((a, b) => a.meeting_date.localeCompare(b.meeting_date));
    const month = !!s.date && s.date.length === 7;
    const past = !!s.date && (month ? s.date < today.slice(0, 7) : s.date < today);
    const voted = s.kind === "vote" && rows.some((r) => r.item.decision?.status === "voted");
    // A date that passed counts only with a meeting record behind it: with none, the stage stays next ("no record yet").
    // A vote is done only when the record shows it taken; any other step also once its date passed with a record behind it.
    return { s, i, rows, month, raw: s.happened || voted || (past && rows.length > 0 && s.kind !== "vote"), past };
  });
  let cut = -1; // stages up to here are done
  stages.forEach((x) => { if (x.raw) cut = x.i; });
  // The next deadline settles stages before it that are undated or past, never one still to come.
  const pin = next && !next.past && next.date ? stages.findIndex((x) => x.s.date === next.date) : -1;
  const settled = (d: string | null) => !d || d < (d.length === 7 ? today.slice(0, 7) : today);
  while (pin > 0 && cut < pin - 1 && settled(stages[cut + 1].s.date)) cut++;
  return stages.map(({ s, i, rows, month, past }) => ({
    date: s.date ? (month ? `${s.date}-01` : s.date) : null, month, who: s.body, what: s.what, label: s.label,
    done: i <= cut, kind: s.kind, anchor: `stage-${i + 1}`, items: rows, overdue: i > cut && past,
    meeting_id: rows.length ? rows[rows.length - 1].meeting_id : null,
  }));
}

/**
 * "Last done": the newest done step with a meeting behind it. The step bar also counts an undated step before the next
 * dated one as done, but nothing on record says it happened, so it is never named as the last thing done. A step with no
 * date of its own, or one still to come (a contract that ends in 2027), is dated by the meeting that settled it.
 */
export function lastOnRecord(steps: Step[], today: string): Step | null {
  const met = (s: Step) => (s.items ?? []).filter((r) => r.meeting_date <= today).at(-1)?.meeting_date ?? null;
  // Steps read off meeting items (no roadmap) carry the meeting itself instead of a list.
  const s = steps.filter((x) => x.done && (x.items ? met(x) : x.meeting_id != null)).at(-1);
  if (!s) return null;
  return s.date && s.date <= today ? s : { ...s, date: met(s), month: false };
}

/** Items on the topic that no roadmap stage claims (older rounds, routine business), newest first. */
export function offRoadmap(roadmap: Roadmap, items: ItemRow[]): ItemRow[] {
  const used = new Set(roadmap.stages.flatMap((s) => s.items));
  return items.filter((r) => ["voted", "scheduled"].includes(r.item.decision?.status) && !used.has(itemRef(r)));
}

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

/** The path both views draw: the roadmap when the topic has one, else the steps read off its meeting items. */
export function topicPath(roadmap: Roadmap | null | undefined, items: ItemRow[], next: ReturnType<typeof nextStep>, research: boolean): Step[] {
  return roadmap?.stages?.length ? roadmapPath(roadmap, items, next) : decisionPath(items, next, research);
}

/** "What happens next" from a roadmap path: its first stage not done (null when the path is not a roadmap). */
export function nextOf(path: Step[]): { date: string | null; what: string; body: string | null; past: boolean; month?: boolean } | null {
  if (!path.some((s) => s.anchor)) return null;
  const n = path.find((s) => !s.done);
  return n ? { date: n.date, what: n.label ? `${n.label}. ${n.what}` : n.what, body: n.who, past: false, month: n.month } : null;
}
