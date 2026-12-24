-- "Possibly related": meeting items whose wording points at another topic than the one they are filed under
-- (worker/towndigest/related.py, no AI, rebuilt by every daily run). Shown on the topic page as unchecked, and the weekly
-- filing check settles each one. Never evidence: nothing else reads it.
CREATE TABLE IF NOT EXISTS topic_related (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  meeting_id  integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  title       text NOT NULL,
  topic_id    text NOT NULL,
  place       smallint NOT NULL,                  -- 1 = the best match
  score       real NOT NULL,                      -- 0 to 1
  PRIMARY KEY (town_slug, meeting_id, title, topic_id)
);
CREATE INDEX IF NOT EXISTS topic_related_topic ON topic_related (town_slug, topic_id, score DESC);
