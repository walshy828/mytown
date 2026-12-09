-- Daily snapshot of every topic's priority score (step 8 of the refresh, docs/enrichment-design.md §3).
-- One row per town, day and topic; a second snapshot on the same day replaces the first.
CREATE TABLE IF NOT EXISTS topic_score_history (
  town_slug    text NOT NULL,
  day          date NOT NULL,
  topic_id     text NOT NULL,
  rank         int NOT NULL,
  score        int NOT NULL,
  base_score   int NOT NULL,
  boost        int NOT NULL DEFAULT 0,
  raw          double precision NOT NULL,
  mentions_30d int NOT NULL DEFAULT 0,
  PRIMARY KEY (town_slug, day, topic_id),
  FOREIGN KEY (town_slug, topic_id) REFERENCES topics (town_slug, topic_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS topic_score_history_topic ON topic_score_history (town_slug, topic_id, day);
