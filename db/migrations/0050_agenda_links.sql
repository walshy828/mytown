-- Agenda lines linked to topics by rule, before any AI has read the agenda (worker/towndigest/agenda_links.py;
-- docs/freshness-and-connections-design.md §8.1-8.2). Shown as "on the agenda" until the meeting's preview or summary
-- says it better. via: 'learned' = the same agenda wording was tied to this topic by an earlier preview of this board;
-- 'terms' = the line names one of the topic's search terms. Rebuilt for each meeting when its agenda changes.
CREATE TABLE IF NOT EXISTS agenda_links (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  meeting_id   integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  document_id  bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  line_no      integer NOT NULL,
  line         text NOT NULL,
  topic_id     text NOT NULL,
  via          text NOT NULL CHECK (via IN ('learned', 'terms')),
  term         text,
  agenda_hash  text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meeting_id, line_no, topic_id)
);
CREATE INDEX IF NOT EXISTS agenda_links_topic ON agenda_links (town_slug, topic_id);
