-- Links the record states outright, found by rules (worker/towndigest/links.py; docs/freshness-and-connections-design.md
-- §8.3-8.6). Rebuilt nightly (enrich step `links`), no AI.
--   referral  a meeting item at one board whose decision goes to another body ("decided_by_body", "refer to the ...")
--             key = the receiving body: a board file slug, or 'town-meeting'
--   address   a street address in an item or an upcoming agenda line          key = '0 Southville Road'
--   article   a warrant article in an item, tied to the Town Meeting it is for  key = '<tm_key>:<num>'
--   case      a permit, case or file number                                    key = 'ZBA-2025-04', 'DEP 303-1234'
-- from: the meeting item (meeting_id + item_idx) or agenda line (meeting_id + line_no); board_slug = its board file.
-- topic_id: the topic the key belongs to when a rule says so (an address in a topic's search terms).
CREATE TABLE IF NOT EXISTS entity_links (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('referral', 'address', 'article', 'case')),
  key         text NOT NULL,
  label       text NOT NULL,
  meeting_id  integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  item_idx    integer,
  line_no     integer,
  board_slug  text,
  topic_id    text,
  event_date  date,
  quote       text
);
CREATE INDEX IF NOT EXISTS entity_links_key ON entity_links (town_slug, kind, key);
CREATE INDEX IF NOT EXISTS entity_links_meeting ON entity_links (meeting_id);

-- One graph for every page and the MCP: what links to what, how it was found, and how sure.
--   from/to kinds: topic, meeting, board, document, address, article, case
--   via: summary (AI item tag), card / sweep (AI-read documents), agenda (rule), schedule (meetings table),
--        referral / address / article / case (rules above)
--   found: ai | rule | human
CREATE OR REPLACE VIEW links AS
SELECT tm.town_slug, 'topic' AS from_kind, tm.topic_id AS from_id,
       CASE WHEN tm.source = 'meeting_item' THEN 'meeting' ELSE 'document' END AS to_kind,
       coalesce(tm.meeting_id::text, tm.document_id::text) AS to_id,
       tm.source AS via, tm.meeting_id,
       CASE WHEN tm.source = 'meeting_item' THEN split_part(tm.ref, ':', 3)::int END AS item_idx,
       tm.document_id, tm.page, tm.event_date AS date,
       CASE WHEN tm.found_by = 'human' THEN 'human' ELSE 'ai' END AS found, tm.title AS label
  FROM topic_mentions tm WHERE tm.status = 'accepted'
UNION ALL
SELECT al.town_slug, 'topic', al.topic_id, 'meeting', al.meeting_id::text, 'agenda', al.meeting_id, NULL, al.document_id,
       NULL, m.meeting_date, 'rule', al.line
  FROM agenda_links al JOIN meetings m ON m.id = al.meeting_id
UNION ALL
SELECT m.town_slug, 'board', b.slug, 'meeting', m.id::text, 'schedule', m.id, NULL, NULL, NULL, m.meeting_date, 'rule',
       b.name
  FROM meetings m JOIN boards b ON b.id = m.board_id WHERE m.status <> 'canceled'
UNION ALL
SELECT e.town_slug, CASE WHEN e.kind = 'referral' THEN 'board' ELSE 'meeting' END,
       CASE WHEN e.kind = 'referral' THEN e.board_slug ELSE e.meeting_id::text END,
       CASE WHEN e.kind = 'referral' THEN 'board' ELSE e.kind END, e.key, e.kind, e.meeting_id, e.item_idx, NULL, NULL,
       e.event_date, 'rule', e.label
  FROM entity_links e
UNION ALL
SELECT e.town_slug, 'topic', e.topic_id, e.kind, e.key, e.kind, e.meeting_id, e.item_idx, NULL, NULL, e.event_date, 'rule',
       e.label
  FROM entity_links e WHERE e.topic_id IS NOT NULL;
