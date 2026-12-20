-- Discussion notes (Pass N, worker/towndigest/ai/discussion.py): for each meeting-summary item, what was said about it,
-- read from that item's slice of the transcript. Who argued what (for / against / concern / question), the reasons
-- given for the outcome, whether there was consensus, positions that changed out loud, public comment as counts and
-- themes (residents never named), and what was left open. Every point carries a quote checked against the slice.
-- Shown under each item on the meeting page ("The discussion"); the topic story pass reads them across meetings.
-- Design: docs/topic-story-design.md §3.2 and §3.5.
--
-- Keyed to the item's place in its summary. A re-summary can renumber items, so item_title is kept and readers use a
-- row only while it still matches the item's title. input_hash = the pass version + the cleaned slice + the item
-- title: a new or edited transcript (an enhanced one, a speaker-name fix) changes the slice, so the notes come due.
CREATE TABLE IF NOT EXISTS item_notes (
  meeting_id     int NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  item_idx       int NOT NULL,
  town_slug      text NOT NULL,
  item_title     text NOT NULL,
  transcript_doc bigint REFERENCES documents(id) ON DELETE SET NULL,
  caption_kind   text,                  -- whisper (speakers named) or auto (YouTube captions, no speakers)
  input_hash     text NOT NULL,
  notes          jsonb NOT NULL,
  source         text NOT NULL,         -- agent or api
  model          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (meeting_id, item_idx)
);
CREATE INDEX IF NOT EXISTS item_notes_town ON item_notes (town_slug, created_at DESC);
