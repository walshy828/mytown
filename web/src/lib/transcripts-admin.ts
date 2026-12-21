import "server-only";
import { q, TOWN } from "@/lib/db";

/** Reading side of Admin → Transcripts (worker/towndigest/transcript_review.py). Files live in the worker's data folder. */

export type OutputRow = {
  file: string; error?: string; meeting_id?: number; video_id?: string; board?: string | null; date?: string | null;
  duration_s?: number | null; speakers?: number; named?: number; unnamed_s?: number; state?: "new" | "imported" | "newer";
  modified?: number;
};
export type ReviewSpeaker = {
  id: string; seconds: number; turns: number; first_s: number; name: string | null; role: string | null;
  role_kind: string | null;
  hints: {
    status?: string; note?: string | null; conflict?: string | null;
    voice?: { name: string; score: number }[]; ai?: { name?: string; confidence?: string; quote?: string; role?: string; role_kind?: string } | null;
    clips?: { at: string; secs: number; why: string; before?: string; turn?: string }[];
  } | null;
};
export type Review = {
  file: string; meeting_id: number; video_id: string; board: string | null; date: string | null; duration_s: number | null;
  diarized: boolean; state: "new" | "imported" | "newer"; names_file: string; speakers: ReviewSpeaker[];
  turns: [string, number, number, string][];
  /** Who usually sits at this board's table (empty for Town Meeting, where `town_meeting` is true). */
  town_meeting?: boolean;
  people?: Person[];
};
export type Person = { name: string; role: string | null; group: "member" | "staff"; sources: string[]; absent?: boolean };

async function worker<T>(path: string, params: Record<string, string>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const base = process.env.WORKER_URL ?? "http://localhost:8077";
  try {
    const res = await fetch(`${base}${path}?${new URLSearchParams({ town: TOWN, ...params })}`, {
      cache: "no-store", headers: { "x-api-token": process.env.WORKER_API_TOKEN ?? "" },
    });
    const body = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, data: body as T } : { ok: false, error: body.error ?? `Worker returned HTTP ${res.status}` };
  } catch {
    return { ok: false, error: "Couldn't reach the worker. Is `towndigest serve` running?" };
  }
}

export const getOutputs = () => worker<{ outputs: OutputRow[] }>("/transcribe/outputs", {});
export const getReview = (file: string) => worker<Review>("/transcribe/output", { file });

export type FlagRow = {
  meeting_id: number; date: string; board: string; flagged_by: string; note: string | null; flagged_at: string;
  video_id: string | null; hours: number | null;
};

/** Meetings in the queue for the Mac tool: flagged on the meeting page, not imported yet. */
export async function getFlagged(): Promise<FlagRow[]> {
  return q<FlagRow>(
    `SELECT f.meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, f.flagged_by, f.note,
            f.flagged_at::text AS flagged_at,
            (SELECT d.meta->>'video_id' FROM documents d WHERE d.meeting_id=m.id AND d.kind='transcript'
                AND d.source_id<>'enhanced-transcript' AND d.meta ? 'video_id' ORDER BY d.id LIMIT 1) AS video_id,
            (SELECT (d.meta->>'duration_s')::float / 3600 FROM documents d WHERE d.meeting_id=m.id AND d.kind='transcript'
                AND d.source_id<>'enhanced-transcript' AND d.meta ? 'duration_s' ORDER BY d.id LIMIT 1) AS hours
       FROM transcription_flags f JOIN meetings m ON m.id=f.meeting_id JOIN boards b ON b.id=m.board_id
      WHERE f.town_slug=$1 AND f.done_at IS NULL ORDER BY m.meeting_date`, [TOWN]);
}

export async function isFlagged(meetingId: number): Promise<boolean> {
  const r = await q<{ n: number }>("SELECT 1 AS n FROM transcription_flags WHERE meeting_id=$1 AND done_at IS NULL", [meetingId]);
  return r.length > 0;
}

/** Where a meeting stands for an enhanced transcript. `none` = no video captions to improve on. */
export type EnhanceState = "enhanced" | "flagged" | "captions" | "none";

/** For the /meetings list (editors only): the enhanced-transcript state of each meeting id. */
export async function getEnhanceStates(ids: number[]): Promise<Map<number, EnhanceState>> {
  const out = new Map<number, EnhanceState>();
  if (!ids.length) return out;
  const rows = await q<{ id: number; whisper: boolean; captions: boolean; flagged: boolean }>(
    `SELECT m.id,
            EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind='transcript'
                      AND d.meta->>'caption_kind'='whisper') AS whisper,
            EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind='transcript'
                      AND d.meta ? 'video_id' AND coalesce(d.meta->>'caption_kind','')<>'whisper') AS captions,
            EXISTS (SELECT 1 FROM transcription_flags f WHERE f.meeting_id=m.id AND f.done_at IS NULL) AS flagged
       FROM meetings m WHERE m.id = ANY($1::int[])`, [ids]);
  for (const r of rows) {
    out.set(r.id, r.whisper ? "enhanced" : r.flagged ? "flagged" : r.captions ? "captions" : "none");
  }
  return out;
}
