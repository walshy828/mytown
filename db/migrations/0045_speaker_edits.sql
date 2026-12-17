-- Editors fix who is speaking in an enhanced transcript from the meeting page (/meetings/<id>?edit=1): a speaker's
-- name, their role at that meeting, or "not identified". Each change re-renders the transcript from its stored
-- Whisper output (worker/towndigest/speaker_edits.py, the same path as `transcribe --import --names`), so the
-- transcript text, meta.speakers, the voice library and the roles all agree. One row per change, with what the
-- speaker was before, so Undo puts it back. before/after: {"name": str|null, "role": str|null, "role_kind": str|null}.
CREATE TABLE IF NOT EXISTS speaker_edits (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL,
  document_id bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  meeting_id  int,
  speaker     text NOT NULL,             -- SPEAKER_xx in that recording
  before      jsonb NOT NULL,
  after       jsonb NOT NULL,
  reason      text,
  author      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  undone_by   text
);
CREATE INDEX IF NOT EXISTS speaker_edits_doc ON speaker_edits (document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS speaker_edits_meeting ON speaker_edits (meeting_id) WHERE undone_at IS NULL;
