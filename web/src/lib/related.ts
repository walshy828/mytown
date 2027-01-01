import "server-only";
import { q, TOWN } from "./db";

export type PossiblyRelated = { ref: string; meeting_id: number; idx: number; title: string; board: string; date: string };

/**
 * Meeting items whose wording matches this topic best but that are filed elsewhere (worker/towndigest/related.py, no AI, daily).
 * Shown as unchecked. The weekly filing check settles each: "stays where it is" takes it off, a move makes it part of the topic.
 */
export const getPossiblyRelated = async (topicId: string) => q<PossiblyRelated>(
  `SELECT m.ref, m.meeting_id, split_part(m.ref, ':', 3)::int AS idx, m.title, coalesce(m.board, '') AS board, to_char(m.event_date, 'YYYY-MM-DD') AS date
     FROM topic_related w
     JOIN topic_mentions m ON m.town_slug = w.town_slug AND m.meeting_id = w.meeting_id AND m.title = w.title
          AND m.source = 'meeting_item' AND m.status = 'accepted' AND m.topic_id <> w.topic_id AND m.found_by <> 'human'
    WHERE w.town_slug = $1 AND w.topic_id = $2 AND w.place = 1 AND w.score >= 0.15   -- related.SHOW_SCORE
      AND NOT EXISTS (SELECT 1 FROM filing_checks f WHERE f.town_slug = w.town_slug AND f.meeting_id = w.meeting_id AND f.title = w.title
                        AND f.from_topic = m.topic_id AND (f.dismissed OR f.to_id IS DISTINCT FROM w.topic_id))
    ORDER BY m.event_date DESC LIMIT 8`, [TOWN, topicId]);
