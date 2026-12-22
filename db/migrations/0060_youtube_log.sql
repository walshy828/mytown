-- What the worker asked YouTube for and what came back, one row per listing, video or pause (Admin → YouTube).
-- The queue itself stays in source_state (`yt:<video id>`); this is its history.
CREATE TABLE IF NOT EXISTS youtube_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  town_slug  text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  at         timestamptz NOT NULL DEFAULT now(),
  source_id  text NOT NULL,
  event      text NOT NULL,   -- listed | fetched | pending | no_captions | refused | error | paused | resumed | edited
  video_id   text,
  title      text,
  detail     text
);
CREATE INDEX IF NOT EXISTS youtube_log_recent ON youtube_log (town_slug, at DESC);
