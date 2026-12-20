-- Meetings an editor flagged for an enhanced (Whisper + speakers) transcript, from the meeting page.
-- Flagged = done_at IS NULL: the queue the Mac tool works through (`transcribe --list --flagged`, `mac-transcribe
-- --list --flagged`). Importing the meeting's enhanced transcript sets done_at; clearing the flag deletes the row.
CREATE TABLE IF NOT EXISTS transcription_flags (
  meeting_id  int PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  town_slug   text NOT NULL,
  flagged_by  text NOT NULL,
  note        text,
  flagged_at  timestamptz NOT NULL DEFAULT now(),
  done_at     timestamptz
);
CREATE INDEX IF NOT EXISTS transcription_flags_open ON transcription_flags (town_slug) WHERE done_at IS NULL;
