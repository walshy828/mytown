-- One list of AI-written things that are behind the record (docs/freshness-and-connections-design.md §6).
-- A row per thing that is behind: what it is, when it was written, how many material changes came after it and
-- since when. Read by Admin → Pipeline ("What's behind"), the nightly alert (worker/towndigest/freshness.py) and
-- the MCP. Board profiles live in files, not here; the web and the worker add them from the board files.
--   summary  a held meeting with a transcript or minutes and no summary (last 90 days)
--   preview  a meeting in the next 14 days whose agenda or packet is newer than its preview, or has none
--   dossier  a topic page with material evidence newer than it: meeting items, or passages judged "about"
--   story    a topic story with meeting items newer than it
--   roadmap  a topic's decision path with meeting items newer than it
-- Material = what the topic gates count (ai/budget.py dossier_gate); passing mentions don't make a row.
CREATE OR REPLACE VIEW ai_freshness AS
WITH rank_now AS (
  SELECT DISTINCT ON (h.town_slug, h.topic_id) h.town_slug, h.topic_id, h.rank
    FROM topic_score_history h ORDER BY h.town_slug, h.topic_id, h.day DESC
),
topic_base AS (
  SELECT t.town_slug, t.topic_id, t.title, t.dossier_at,
         (t.data->'story'->>'written_at')::timestamptz AS story_at,
         (t.data->'roadmap'->>'written_at')::timestamptz AS roadmap_at,
         (t.data->'next_deadline'->>'date') AS next_date, r.rank
    FROM topics t LEFT JOIN rank_now r ON r.town_slug=t.town_slug AND r.topic_id=t.topic_id
   WHERE NOT t.hidden AND t.status NOT IN ('closed', 'merged')
),
behind AS (
  SELECT b.*, x.kind, x.written_at,
         count(m.id) FILTER (WHERE m.source='meeting_item' OR (x.kind='dossier' AND m.relevance='about'))::int AS n,
         count(m.id) FILTER (WHERE m.source='meeting_item')::int AS items,
         min(m.created_at) FILTER (WHERE m.source='meeting_item' OR (x.kind='dossier' AND m.relevance='about')) AS since
    FROM topic_base b
    CROSS JOIN LATERAL (VALUES ('dossier', b.dossier_at), ('story', b.story_at), ('roadmap', b.roadmap_at)) AS x(kind, written_at)
    JOIN topic_mentions m ON m.town_slug=b.town_slug AND m.topic_id=b.topic_id AND m.status='accepted'
         AND m.created_at > coalesce(x.written_at, '-infinity'::timestamptz)
   WHERE x.kind='dossier' OR x.written_at IS NOT NULL       -- a missing story or roadmap is not "behind"
   GROUP BY b.town_slug, b.topic_id, b.title, b.dossier_at, b.story_at, b.roadmap_at, b.next_date, b.rank, x.kind, x.written_at
)
SELECT town_slug, kind, topic_id AS key, title, '/topics/' || topic_id AS href, written_at, n AS behind, since,
       CASE WHEN written_at IS NULL THEN 'no page yet' ELSE
         concat_ws(', ', CASE WHEN items > 0 THEN items || ' new meeting item' || CASE WHEN items > 1 THEN 's' ELSE '' END END,
                   CASE WHEN n - items > 0 THEN (n - items) || ' new passage' || CASE WHEN n - items > 1 THEN 's' ELSE '' END END)
       END AS detail,
       rank, next_date
  FROM behind WHERE n > 0
UNION ALL
SELECT m.town_slug, 'summary', m.id::text, b.name || ', ' || to_char(m.meeting_date, 'Mon DD'), '/meetings/' || m.id,
       NULL::timestamptz, 1, max(d.fetched_at), 'held, not summarized', NULL::int, NULL::text
  FROM meetings m JOIN boards b ON b.id=m.board_id
  JOIN documents d ON d.meeting_id=m.id AND d.kind IN ('transcript', 'minutes') AND NOT (d.meta ? 'superseded_by')
 WHERE m.status='held' AND m.meeting_date >= current_date - 90
   AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)
 GROUP BY m.town_slug, m.id, b.name, m.meeting_date
UNION ALL
SELECT m.town_slug, 'preview', m.id::text, b.name || ', ' || to_char(m.meeting_date, 'Mon DD'), '/meetings/' || m.id,
       p.created_at, 1, max(d.fetched_at),
       CASE WHEN p.meeting_id IS NULL THEN 'agenda posted, no preview' ELSE 'agenda or packet changed since the preview' END,
       NULL::int, to_char(m.meeting_date, 'YYYY-MM-DD')
  FROM meetings m JOIN boards b ON b.id=m.board_id
  JOIN documents d ON d.meeting_id=m.id AND d.kind IN ('agenda', 'packet') AND coalesce(length(d.body), 0) > 40
  LEFT JOIN meeting_previews p ON p.meeting_id=m.id
 WHERE m.meeting_date BETWEEN current_date AND current_date + 14 AND m.status <> 'canceled'
 GROUP BY m.town_slug, m.id, b.name, m.meeting_date, p.meeting_id, p.created_at
HAVING p.meeting_id IS NULL OR max(d.fetched_at) > p.created_at;
