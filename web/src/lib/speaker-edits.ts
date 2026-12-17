import "server-only";
import { q, TOWN } from "./db";

/** Who an editor said a speaker is (worker/towndigest/speaker_edits.py, table speaker_edits). The change is already in
 * the transcript and its meta.speakers; these rows are for the editor's log and Undo. */
export type SpeakerFix = { name: string | null; role: string | null; role_kind: string | null };
export type SpeakerEdit = {
  id: number; document_id: number; speaker: string; before: SpeakerFix; after: SpeakerFix; reason: string | null;
  author: string; created_at: string;
};

export function getSpeakerEdits(meetingId: number) {
  return q<SpeakerEdit>(`SELECT id::int, document_id::int, speaker, before, after, reason, author,
      to_char(created_at,'YYYY-MM-DD') AS created_at
    FROM speaker_edits WHERE town_slug=$1 AND meeting_id=$2 AND undone_at IS NULL ORDER BY id DESC`, [TOWN, meetingId]);
}
