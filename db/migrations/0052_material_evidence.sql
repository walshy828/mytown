-- Which evidence is material: what makes a topic page, story or decision path due for a rewrite
-- (docs/freshness-and-connections-design.md §5). A generated column, from what topics.sync_meeting and the imports store:
--   meeting item  a vote, a scheduled or deferred decision, a dollar figure, a decide-by date, or category
--                 must_know / money / attention. A "nice" item that was only discussed is not material.
--   passage       judged "about" the topic (a passing mention is not material)
--   admin         always
-- `decision` (the item's decision status) is part of what a re-sync compares: discussed -> voted is new evidence.
ALTER TABLE topic_mentions ADD COLUMN IF NOT EXISTS decision text;       -- the item's decision status
ALTER TABLE topic_mentions ADD COLUMN IF NOT EXISTS decide_by text;      -- the item's decide-by date, as written

UPDATE topic_mentions m
   SET decision = nullif(x.it->'decision'->>'status', ''), decide_by = nullif(x.it->'decision'->>'decide_by', '')
  FROM meeting_summaries s
 CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
 WHERE m.source = 'meeting_item' AND m.meeting_id = s.meeting_id AND m.ref = 'mi:' || s.meeting_id || ':' || (x.n - 1);

-- Generated, so every writer (summary sync, card sync, judged passages, editor moves) follows the same rule.
ALTER TABLE topic_mentions ADD COLUMN IF NOT EXISTS material boolean GENERATED ALWAYS AS (
  CASE source
    WHEN 'meeting_item' THEN coalesce(decision IN ('voted', 'scheduled', 'deferred'), false) OR decide_by IS NOT NULL
                             OR max_usd IS NOT NULL OR coalesce(category IN ('must_know', 'money', 'attention'), false)
    WHEN 'admin' THEN true
    ELSE relevance = 'about'
  END) STORED;

CREATE INDEX IF NOT EXISTS topic_mentions_material ON topic_mentions (town_slug, topic_id, created_at) WHERE material;

-- ai_freshness counts only material evidence from now on (same columns as 0051).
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
         count(m.id) FILTER (WHERE m.source='meeting_item' OR x.kind='dossier')::int AS n,
         count(m.id) FILTER (WHERE m.source='meeting_item')::int AS items,
         min(m.created_at) FILTER (WHERE m.source='meeting_item' OR x.kind='dossier') AS since
    FROM topic_base b
    CROSS JOIN LATERAL (VALUES ('dossier', b.dossier_at), ('story', b.story_at), ('roadmap', b.roadmap_at)) AS x(kind, written_at)
    JOIN topic_mentions m ON m.town_slug=b.town_slug AND m.topic_id=b.topic_id AND m.status='accepted' AND m.material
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
