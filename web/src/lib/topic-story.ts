/**
 * The topic page's story layer, worked out by rules from what is already stored (no AI): what kind of step each
 * timeline entry was, the latest few entries, and key numbers that are one figure moving over time.
 * Design: docs/topic-story-design.md §3.1.
 */
import type { ItemRow } from "@/lib/dashboard";
import type { IconName } from "@/lib/visual";
import { parseVote } from "@/lib/visual";

export type EntryKind = "vote" | "decision" | "public_hearing" | "presentation" | "discussion" | "update";

/** Strongest first: a vote outranks a presentation when one meeting did both. */
const RANK: EntryKind[] = ["vote", "decision", "public_hearing", "presentation", "discussion", "update"];

export const ENTRY_KIND: Record<EntryKind, { icon: IconName; word: string }> = {
  vote: { icon: "Vote", word: "Vote" },
  decision: { icon: "Gavel", word: "Decision" },
  public_hearing: { icon: "Megaphone", word: "Hearing" },
  presentation: { icon: "Presentation", word: "Presented" },
  discussion: { icon: "MessagesSquare", word: "Discussed" },
  update: { icon: "FileText", word: "Update" },
};

/** A milestone is a step that changed where things stand: a vote or a decision. */
export const isMilestone = (k: EntryKind | null) => k === "vote" || k === "decision";

const STOP = new Set(("the and for with that this from into would about over under than then their there were was are has have had "
  + "its it's not but also more less some each both which what when who how all any can could should will may might been being "
  + "said says say board members member town fy28 fy27 budget budgets").split(" "));

const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? []).filter((w) => !STOP.has(w)));

function overlap(a: Set<string>, b: Set<string>) {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

function kindOf(r: ItemRow): EntryKind {
  const k = r.item.kind as EntryKind;
  // A tally in the decision makes it a vote whatever the item kind says.
  if (parseVote(r.item.decision?.vote)) return "vote";
  return RANK.includes(k) ? k : "update";
}

export type EntryStep = { kind: EntryKind; vote: string | null; item: ItemRow };

/**
 * The meeting item behind a timeline entry: among the topic's items from the same meeting, the one whose title and
 * summary share the most words with the entry (ties go to the stronger kind). Null when the meeting has none.
 */
export function stepFor(entry: { meeting_id: number | null; entry: string }, items: ItemRow[]): EntryStep | null {
  if (!entry.meeting_id) return null;
  const same = items.filter((r) => r.meeting_id === entry.meeting_id);
  if (!same.length) return null;
  const w = words(entry.entry);
  let best: ItemRow | null = null, bestScore = -1;
  for (const r of same) {
    const score = overlap(w, words(`${r.item.title} ${r.item.summary} ${r.item.decision?.outcome ?? ""}`)) * 10
      + (RANK.length - RANK.indexOf(kindOf(r)));
    if (score > bestScore) { best = r; bestScore = score; }
  }
  const vote = best!.item.decision?.vote ?? null;
  return { kind: kindOf(best!), vote: parseVote(vote) ? vote : null, item: best! };
}

type Entry = { date: string; body: string | null; entry: string; meeting_id: number | null };

/**
 * "The latest": the most important steps of the last three weeks on the topic (counted from its newest entry): the
 * higher-priority boards first (Select Board before a committee), votes and decisions before talk within a tier, at most
 * `max`, newest first.
 * With fewer than `max` in that window, older entries fill in by date. `since` is the oldest date shown.
 */
export function latestEntries<E extends Entry>(timeline: E[], items: ItemRow[], max = 4): { since: string | null; entries: (E & { step: EntryStep | null })[] } {
  const all = [...timeline].sort((a, b) => b.date.localeCompare(a.date)).map((e) => ({ ...e, step: stepFor(e, items) }));
  if (!all.length) return { since: null, entries: [] };
  const start = new Date(`${all[0].date}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 21);
  const from = start.toISOString().slice(0, 10);
  const recent = all.filter((e) => e.date >= from);
  // Board tier first (the Select Board's discussion beats a committee's vote on its own line), a vote or decision next.
  const weight = (e: (typeof all)[number]) => (e.step?.item.priority ?? 5) * 10 + (isMilestone(e.step?.kind ?? null) ? 0 : 5);
  // Two entries a meeting at most, so one long session doesn't fill the box.
  const perMeeting = new Map<string, number>();
  const picked = [...recent].sort((a, b) => weight(a) - weight(b) || b.date.localeCompare(a.date)).filter((e) => {
    const k = `${e.date}|${e.meeting_id ?? e.body}`;
    perMeeting.set(k, (perMeeting.get(k) ?? 0) + 1);
    return perMeeting.get(k)! <= 2;
  }).slice(0, max);
  for (const e of all) if (picked.length < max && !picked.includes(e)) picked.push(e);
  picked.sort((a, b) => b.date.localeCompare(a.date) || weight(a) - weight(b));
  return { since: picked[picked.length - 1].date, entries: picked };
}

/** A shared one of these is enough to call two labels the same measure ("shortfall" estimated twice). */
const MEASURES = new Set(["shortfall", "gap", "deficit"]);

/** Words that make two similar labels different measures ("10-year average new growth" vs "drop in new growth"). */
const QUALIFIERS = ["average", "drop", "change", "increase", "decrease", "per", "five-year", "10-year", "ten-year", "total", "share", "low", "high"];
const qualifiers = (label: string) => QUALIFIERS.filter((q) => new RegExp(`\\b${q}\\b`, "i").test(label)).sort().join(",");

type Num = { label: string; unit: string; raw: number; as_of: string | null; role: string | null };

/**
 * Key numbers that are one figure moving over time (a shortfall estimated in September, revised in November) folded
 * into a thread: the newest leads, the older ones become its `earlier` line. Same role and unit, the same qualifiers,
 * and two shared label words or one shared measure word (shortfall, gap, deficit). Order otherwise kept.
 */
export function numberThreads<N extends Num>(numbers: N[]): (N & { earlier: N[] })[] {
  const used = new Set<number>();
  const out: (N & { earlier: N[] })[] = [];
  numbers.forEach((n, i) => {
    if (used.has(i)) return;
    const group = [n];
    used.add(i);
    numbers.forEach((m, j) => {
      if (used.has(j) || !n.role || n.role === "other" || m.role !== n.role || m.unit !== n.unit || m.raw === n.raw) return;
      const a = words(n.label), b = words(m.label);
      const measure = [...a].some((w) => MEASURES.has(w) && b.has(w));
      if ((measure || overlap(a, b) >= 2) && qualifiers(n.label) === qualifiers(m.label)) { group.push(m); used.add(j); }
    });
    group.sort((a, b) => (b.as_of ?? "").localeCompare(a.as_of ?? ""));
    out.push({ ...group[0], earlier: group.slice(1) });
  });
  return out;
}

/** Document passages grouped under their document, in the order each document first appears. */
export function byDocument<D extends { document_id: number | null; doc_title: string | null }>(docs: D[]): { document_id: number | null; title: string | null; passages: D[] }[] {
  const groups = new Map<string, { document_id: number | null; title: string | null; passages: D[] }>();
  for (const d of docs) {
    const key = d.document_id != null ? `d${d.document_id}` : `t${d.doc_title}`;
    const g = groups.get(key) ?? { document_id: d.document_id, title: d.doc_title, passages: [] };
    g.passages.push(d);
    groups.set(key, g);
  }
  return [...groups.values()];
}
