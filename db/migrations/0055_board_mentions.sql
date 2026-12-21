-- When one board's meeting names another (docs/board-mentions-design.md). Step 1: found by rules each night
-- (worker/towndigest/board_mentions.py, run by the enrich step `links`); later steps add agent and human rows.
--   board_slug  the body named (board file slug)       from_board  the board whose meeting named it
--   source      summary (a meeting-summary item) | agenda (a line of an upcoming posted agenda)
--   kind        handed | waiting | review | question | concern | info | member | mention
--   sentence    the item's sentences (or the agenda line) that name the board
--   start_s     the item's first transcript time, in seconds
--   gist, quote, quote_s  written by Pass M (step 2): one line about the named board, a verbatim quote and its time
CREATE TABLE IF NOT EXISTS board_mentions (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  board_slug  text NOT NULL,
  from_board  text NOT NULL,
  meeting_id  integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  item_idx    integer,
  line_no     integer,
  source      text NOT NULL CHECK (source IN ('summary', 'agenda')),
  kind        text NOT NULL CHECK (kind IN ('handed', 'waiting', 'review', 'question', 'concern', 'info', 'member', 'mention')),
  sentence    text NOT NULL,
  topic_id    text,
  event_date  date,
  start_s     integer,
  by          text NOT NULL DEFAULT 'rule' CHECK (by IN ('rule', 'agent', 'human')),
  gist        text,
  quote       text,
  quote_s     integer,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_mentions_board ON board_mentions (town_slug, board_slug, event_date DESC);
CREATE INDEX IF NOT EXISTS board_mentions_meeting ON board_mentions (meeting_id);
