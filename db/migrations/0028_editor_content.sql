-- What an editor adds to a topic page (docs/admin-curation-design.md, build step 4). Never written by AI. Shown on the
-- page with an "Editor" mark and, when feeds_ai, given to the topic writer as established facts ahead of the evidence.
--   summary         text written from cited sources (every dollar figure printed on a cited page)
--   note            the editor's own note or analysis (labelled as such; sources optional)
--   key_number      data {label, value, unit, as_of, is_estimate}; the figure printed on a cited page
--   timeline_event  data {date, body}; body text = what happened; one cite (meeting or document page)
-- citations: [{"doc": <document id>, "page": <n>}] or [{"meeting": <meeting id>}].
CREATE TABLE IF NOT EXISTS editor_content (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  topic_id     text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('summary', 'note', 'key_number', 'timeline_event')),
  title        text,
  body         text,
  data         jsonb NOT NULL DEFAULT '{}',
  citations    jsonb NOT NULL DEFAULT '[]',
  feeds_ai     boolean NOT NULL DEFAULT true,
  also_on      text[] NOT NULL DEFAULT '{}',     -- later: 'page:schools', 'page:money'
  position     int NOT NULL DEFAULT 0,
  author       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   text,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  archived_at  timestamptz
);
CREATE INDEX IF NOT EXISTS editor_content_topic ON editor_content (town_slug, topic_id) WHERE archived_at IS NULL;
