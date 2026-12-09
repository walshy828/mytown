-- Reader interest (docs/enrichment-design.md §4.3): unique daily readers per topic page, privacy-first.
-- A reader is a random first-party cookie id, hashed with a salt that changes every day, so the same person can't be
-- followed from one day to the next. No IP addresses, user agents or user ids are stored. Hashes are deleted after
-- 2 days; only the daily counts stay.
CREATE TABLE IF NOT EXISTS view_salts (
  day   date PRIMARY KEY,
  salt  text NOT NULL
);

CREATE TABLE IF NOT EXISTS topic_view_hits (
  town_slug  text NOT NULL,
  day        date NOT NULL,
  topic_id   text NOT NULL,
  viewer     text NOT NULL,            -- sha256(day salt, cookie id, topic id)
  PRIMARY KEY (town_slug, day, topic_id, viewer)
);

CREATE TABLE IF NOT EXISTS topic_views_daily (
  town_slug  text NOT NULL,
  topic_id   text NOT NULL,
  day        date NOT NULL,
  uniques    int NOT NULL DEFAULT 0,
  PRIMARY KEY (town_slug, topic_id, day),
  FOREIGN KEY (town_slug, topic_id) REFERENCES topics (town_slug, topic_id) ON DELETE CASCADE ON UPDATE CASCADE
);
