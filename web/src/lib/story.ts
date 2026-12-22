/**
 * The topic story (Pass S, worker/towndigest/ai/story.py): topics.data.story, written forwards from the topic's meeting
 * items and their discussion notes. Types and the few rules the page needs to draw it. Design: docs/topic-story-design.md.
 */
import type { ItemRow } from "@/lib/dashboard";
import type { StatusKind } from "@/lib/visual";

export type Consensus = "unanimous" | "broad" | "split" | "unclear";
export type StoryLatest = { date: string; body: string; text: string; items: string[] };
export type StoryDriver = { what: string; effect: string; items: string[] };
export type StoryPoint = { option: string; side: "for" | "against"; point: string; who: string; items: string[] };
export type StoryIssue = {
  question: string; status: "open" | "settled"; decided_by: string[]; options: string[]; points: StoryPoint[];
  agreement: string | null; consensus: Consensus; consensus_note: string; still_open: string[]; items: string[];
};
export type StanceKind = "submitted" | "recommended" | "approved" | "preferred" | "opposed" | "reviewing" | "expects" | "deferred" | "no_position";
export type StoryStance = { proposal: string; body: string; stance: StanceKind; vote: string | null; date: string; item: string };
export type StoryShift = { issue: number | null; who: string; date: string; from: string; to: string; because: string; items: string[] };
export type StoryChapter = { title: string; start: string; end: string; text: string; milestones: string[]; items: string[]; stages: number[] };
export type Story = {
  latest: StoryLatest[]; drivers: StoryDriver[]; issues: StoryIssue[]; stances: StoryStance[]; shifts: StoryShift[];
  chapters: StoryChapter[]; by?: string; version?: string; written_at?: string;
  /** Set by the partial pass (worker/towndigest/ai/latest.py), which rewrites only `latest` between full rewrites. */
  latest_at?: string;
};

/** A story ref ('mi:<meeting>:<item>' or 'doc:<document>:<page>') → the page that shows it. */
export function refHref(ref: string | null | undefined): string | null {
  if (!ref) return null;   // its item went away when the meeting was re-summarized (worker item_refs.py)
  const [kind, a, b] = ref.split(":");
  if (kind === "mi" && a && b) return `/meetings/${a}?item=${b}#item-${b}`;
  if (kind === "doc" && a && b) return `/documents/${a}?page=${b}`;
  return null;
}

/** Each stance's status color and word (one meaning per color: done = backed by a vote, urgent = against). */
export const STANCE: Record<StanceKind, { kind: StatusKind; word: string }> = {
  approved: { kind: "done", word: "Approved" },
  recommended: { kind: "done", word: "Recommended" },
  opposed: { kind: "urgent", word: "Opposed" },
  preferred: { kind: "active", word: "Prefers" },
  expects: { kind: "attention", word: "Expects it" },
  reviewing: { kind: "active", word: "Reviewing" },
  submitted: { kind: "active", word: "Submitted" },
  deferred: { kind: "quiet", word: "Put off" },
  no_position: { kind: "quiet", word: "No position" },
};

export const CONSENSUS: Record<Consensus, { kind: StatusKind; word: string }> = {
  unanimous: { kind: "done", word: "All agreed" },
  broad: { kind: "done", word: "Broad agreement" },
  split: { kind: "attention", word: "Split" },
  unclear: { kind: "quiet", word: "Unclear" },
};

/** A topic item's ref ('mi:<meeting>:<index>'): topic pages carry the index in `ref`, other lists in `idx`. */
export const itemRef = (r: ItemRow) => r.ref ?? `mi:${r.meeting_id}:${r.idx ?? 0}`;

/** Every ref the story cites, in any section. */
export function storyRefs(story: Story): Set<string> {
  return new Set([
    ...story.latest.flatMap((x) => x.items), ...story.drivers.flatMap((x) => x.items),
    ...story.issues.flatMap((x) => [...x.items, ...x.points.flatMap((p) => p.items)]), ...story.stances.map((x) => x.item),
    ...story.shifts.flatMap((x) => x.items), ...story.chapters.flatMap((x) => x.items),
  ]);
}

/** Meeting items newer than the story's newest entry and cited nowhere in it: shown in The latest as "New" until the story is rewritten. */
export function newerThanStory(story: Story, items: ItemRow[], max = 3): ItemRow[] {
  const newest = story.latest.reduce((m, l) => (l.date > m ? l.date : m), "");
  const cited = storyRefs(story);
  return items
    .filter((r) => r.meeting_date > newest && !cited.has(itemRef(r)))
    .sort((a, b) => b.meeting_date.localeCompare(a.meeting_date) || a.priority - b.priority)
    .slice(0, max);
}
