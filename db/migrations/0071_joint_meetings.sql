-- Two boards that sat together post two meetings, but the town posts one video, so the summary lands on one of them
-- and the other looked like it had nothing to show (the Elementary School Building Committee, 2026-12-17, whose
-- meeting the School Committee attended). One row per meeting with no summary or video of its own whose session is
-- summarized under another board's meeting that day: that meeting's title or its video's title names this board.
-- An agenda that only mentions a joint item is not enough, since the rest of that meeting was the other board's own.
CREATE OR REPLACE VIEW joint_meetings AS
SELECT DISTINCT ON (a.id) a.town_slug, a.id AS meeting_id, ba.slug AS board, c.id AS held_with, bc.slug AS held_with_board
  FROM meetings a
  JOIN boards ba ON ba.id = a.board_id
  JOIN meetings c ON c.town_slug = a.town_slug AND c.meeting_date = a.meeting_date AND c.board_id <> a.board_id AND c.status <> 'canceled'
  JOIN boards bc ON bc.id = c.board_id
  JOIN meeting_summaries s ON s.meeting_id = c.id
 WHERE a.status <> 'canceled'
   AND NOT EXISTS (SELECT 1 FROM meeting_summaries x WHERE x.meeting_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = a.id AND d.kind = 'transcript')
   AND EXISTS (
     SELECT 1 FROM unnest(ba.name || coalesce(ba.aliases, '{}')) n
      WHERE n LIKE '% %' AND length(n) >= 8
        -- "Regional School Committee" also contains "School Committee": a name inside the other board's own name says nothing.
        AND NOT EXISTS (SELECT 1 FROM unnest(bc.name || coalesce(bc.aliases, '{}')) o WHERE position(lower(n) IN lower(o)) > 0)
        AND (position(lower(n) IN lower(coalesce(c.title, ''))) > 0
             OR EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = c.id AND d.kind = 'transcript'
                           AND position(lower(n) IN lower(coalesce(d.title, ''))) > 0)))
 ORDER BY a.id, c.id;
