-- Routine business, sleeping topics and the nightly filing check (docs/topic-promotion-design.md).
--
-- routine_board: a place to file a board's routine items (licenses, minutes, donations), not a topic. Always hidden;
--   /topics/<id> goes to that board's page. The model is still offered the id.
-- broad: a real topic wide enough to swallow separate matters (the capital plan); the filing check reads its new items.
-- closed_on: the day an editor closed it, so a later meeting item can suggest reopening it.
ALTER TABLE topics ADD COLUMN IF NOT EXISTS routine_board text;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS broad boolean NOT NULL DEFAULT false;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS closed_on date;
UPDATE topics SET closed_on = current_date WHERE status = 'closed' AND closed_on IS NULL;

-- When a topic last met and whether it sleeps. The one definition: rank.py, the rewrite gates and the site read it here.
-- Asleep: no meeting item in 90 days, no dated step in the next 60, not on a coming agenda, not featured or boosted, and
-- no sub-project that is awake. Nothing is stored, so the next meeting item wakes it.
CREATE OR REPLACE VIEW topic_rest AS
WITH met AS (
  SELECT town_slug, topic_id, max(event_date) FILTER (WHERE event_date <= current_date) AS last_meeting,
         coalesce(bool_or(left(decide_by, 10) BETWEEN current_date::text AND (current_date + 60)::text), false) AS due
    FROM topic_mentions WHERE source = 'meeting_item' AND status = 'accepted' GROUP BY town_slug, topic_id
), base AS (
  SELECT t.town_slug, t.topic_id, t.parent_topic_id, m.last_meeting,
         t.status <> 'closed' AND NOT t.hidden AS live,
         coalesce(m.last_meeting <= current_date - 90, true) AND NOT coalesce(m.due, false)
           AND NOT coalesce(left(t.data->'next_deadline'->>'date', 10) BETWEEN current_date::text AND (current_date + 60)::text, false)
           AND NOT t.featured AND NOT (t.boost > 0 AND coalesce(t.boost_until >= current_date, true))
           AND NOT EXISTS (SELECT 1 FROM agenda_links a JOIN meetings g ON g.id = a.meeting_id
                            WHERE a.town_slug = t.town_slug AND a.topic_id = t.topic_id
                              AND g.meeting_date >= current_date AND g.status <> 'canceled') AS quiet
    FROM topics t LEFT JOIN met m ON m.town_slug = t.town_slug AND m.topic_id = t.topic_id
)
SELECT b.town_slug, b.topic_id, b.last_meeting,
       b.live AND b.quiet AND NOT EXISTS (SELECT 1 FROM base c WHERE c.town_slug = b.town_slug AND c.parent_topic_id = b.topic_id
                                             AND c.live AND NOT c.quiet) AS asleep
  FROM base b;

-- What the filing check said about one meeting item in a routine or broad topic (worker/towndigest/filing.py). Keyed by
-- the item's title, since item numbers move when a meeting is summarized again.
CREATE TABLE IF NOT EXISTS filing_checks (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  meeting_id  integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  title       text NOT NULL,
  from_topic  text NOT NULL,
  verdict     text NOT NULL CHECK (verdict IN ('stay', 'topic', 'matter')),
  to_id       text,                                  -- the topic it belongs to, or the id of a separate matter
  to_name     text,
  confidence  text CHECK (confidence IN ('high', 'medium', 'low')),
  reason      text,
  model       text,
  dismissed   boolean NOT NULL DEFAULT false,        -- an editor said it stays where it is
  checked_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, meeting_id, title, from_topic)
);

-- Changes to existing topics that wait for an editor, beside the queue of new ones (topic_proposals).
CREATE TABLE IF NOT EXISTS topic_suggestions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('move', 'close', 'reopen', 'terms')),
  topic_id    text NOT NULL,
  payload     jsonb NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'dismissed')),
  decided_by  text,
  decided_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS topic_suggestions_one_open ON topic_suggestions (town_slug, kind, topic_id) WHERE status = 'pending';

-- A sleeping topic's page isn't behind: it is rewritten when it wakes (the rest is migration 0052 unchanged).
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
     AND NOT EXISTS (SELECT 1 FROM topic_rest z WHERE z.town_slug=t.town_slug AND z.topic_id=t.topic_id AND z.asleep)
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
