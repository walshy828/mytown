-- Voice library for enhanced transcripts: one row per person-in-a-meeting that a person has named.
-- The embedding is the diarizer's voice fingerprint for that speaker in that recording (256 numbers). A new meeting's
-- speakers are compared with these (cosine similarity) to suggest names without anyone listening.
-- Filled automatically when a transcript is imported with names (`towndigest transcribe --import ... --names`),
-- or for older imports with `towndigest transcribe --enroll-all`. Names a person gave are the only source: nothing is
-- learned from a guess. Re-importing replaces a row; `transcribe --forget NAME` removes a person.
CREATE TABLE IF NOT EXISTS speaker_voices (
  id         bigserial PRIMARY KEY,
  town_slug  text NOT NULL,
  name       text NOT NULL,
  video_id   text NOT NULL,
  speaker    text NOT NULL,          -- SPEAKER_xx in that recording
  meeting_id integer,
  board_slug text,
  seconds    real,                   -- talk time in that recording (short samples are noisy and are not stored)
  embedding  jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (town_slug, video_id, speaker)
);
CREATE INDEX IF NOT EXISTS speaker_voices_name ON speaker_voices (town_slug, lower(name));
