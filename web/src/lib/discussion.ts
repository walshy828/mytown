import "server-only";
import { q } from "./db";

/**
 * Discussion notes per meeting-summary item (Pass N, worker/towndigest/ai/discussion.py, table item_notes): who argued
 * what, the reasons given, consensus, changes said out loud, public comment themes. Design: docs/topic-story-design.md
 * §3.2 and §3.5.
 */
export type Stance = "for" | "against" | "concern" | "question" | "neutral";
export type ItemDiscussion = {
  consensus: "unanimous" | "broad" | "split" | "unclear" | "none";
  consensus_note: string;
  positions: { who: string; who_kind: string; on: string; stance: Stance; point: string; quote: string; time: string | null }[];
  reasons: { outcome: string; why: string; quote: string; time: string | null }[];
  changes: { who: string; before: string; after: string; because: string | null; quote: string; time: string | null }[];
  public: { speakers: number; themes: { stance: Stance; theme: string; quote: string; time: string | null }[] } | null;
  still_open: string[];
  /** whisper: speakers named by the enhanced transcript; auto: YouTube captions, roles worked out from what was said. */
  caption_kind: string | null;
  /** The video these notes' times belong to (a meeting can run over more than one). */
  video_id: string | null;
};

/** Notes by item index, only where the item still has the title the notes were written for (a re-summary can renumber). */
export async function getItemDiscussions(meetingId: number, titles: string[]): Promise<Record<number, ItemDiscussion>> {
  const rows = await q<{ item_idx: number; item_title: string; notes: Omit<ItemDiscussion, "caption_kind" | "video_id">; caption_kind: string | null; video_id: string | null }>(
    `SELECT n.item_idx, n.item_title, n.notes, n.caption_kind, d.meta->>'video_id' AS video_id
       FROM item_notes n LEFT JOIN documents d ON d.id = n.transcript_doc WHERE n.meeting_id = $1`, [meetingId],
  ).catch(() => []); // migration 0047 not applied yet
  const out: Record<number, ItemDiscussion> = {};
  for (const r of rows) {
    if (titles[r.item_idx] === r.item_title) out[r.item_idx] = { ...r.notes, caption_kind: r.caption_kind, video_id: r.video_id };
  }
  return out;
}
