import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";
import type { RecordRow } from "./town-record-shared";

/** All articles, newest meeting first. A board's latest recommendation and the outcome are picked as on the meeting page
 *  (lib/town-meeting.ts: later sources win; certified minutes first). */
export const getTownRecord = cache((): Promise<RecordRow[]> =>
  q<RecordRow>(
    `WITH rec AS (
       SELECT DISTINCT ON (tm_key, num, body) tm_key, num, body, position,
              CASE WHEN yes IS NOT NULL AND no IS NOT NULL THEN format('%s-%s-%s', yes, no, COALESCE(abstain,0)) END AS votes FROM tm_recommendations
        WHERE town_slug=$1 AND body IN ('select-board','advisory')
        ORDER BY tm_key, num, body,
          array_position(ARRAY['warrant','advisory_report','board_minutes','board_meeting','said_at_town_meeting','editor'], source_kind) DESC,
          as_of DESC NULLS LAST),
     o AS (
       SELECT DISTINCT ON (tm_key, num) tm_key, num, action, yes, no, threshold, doc_id, page FROM tm_outcomes WHERE town_slug=$1
        ORDER BY tm_key, num, certified DESC, array_position(ARRAY['transcript','editor','minutes'], source_kind) DESC, seq DESC)
     SELECT a.tm_key, t.title AS meeting_title, t.kind AS meeting_kind, to_char(t.meeting_date,'YYYY-MM-DD') AS meeting_date,
            (SELECT min(m.id)::int FROM meetings m JOIN boards b ON b.id=m.board_id
              WHERE b.town_slug=$1 AND b.slug='town-meeting' AND (m.meeting_date=t.meeting_date OR m.meeting_date=ANY(t.session_dates))) AS meeting_id,
            a.num, a.title, a.kind, a.amount_usd::float8 AS amount_usd, a.funding, a.petition, a.proposed_by, a.proposed_by_body, a.topic_id,
            sb.position AS select_board, sb.votes AS sb_votes, adv.position AS advisory, adv.votes AS adv_votes, o.action, o.yes, o.no,
            COALESCE(o.threshold, a.vote_required) AS threshold, c.area_id, c.bottom_line, c.what,
            a.money_by, a.recurring,
            COALESCE((SELECT json_agg(json_build_object('use', m.use, 'source', m.source, 'amount', m.amount::float8) ORDER BY m.line)
                        FROM tm_money m WHERE m.town_slug=a.town_slug AND m.tm_key=a.tm_key AND m.num=a.num), '[]') AS money,
            COALESCE(o.doc_id, a.warrant_doc_id)::int AS doc_id, CASE WHEN o.doc_id IS NULL THEN a.warrant_page ELSE o.page END AS page
       FROM tm_articles a
       JOIN town_meetings t USING (town_slug, tm_key)
       LEFT JOIN rec sb ON sb.tm_key=a.tm_key AND sb.num=a.num AND sb.body='select-board'
       LEFT JOIN rec adv ON adv.tm_key=a.tm_key AND adv.num=a.num AND adv.body='advisory'
       LEFT JOIN tm_article_cards c ON c.town_slug=a.town_slug AND c.tm_key=a.tm_key AND c.num=a.num
       LEFT JOIN o ON o.tm_key=a.tm_key AND o.num=a.num
      WHERE a.town_slug=$1
      ORDER BY t.meeting_date DESC, a.tm_key, a.num`, [TOWN]));
