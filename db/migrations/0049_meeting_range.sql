-- Where a meeting really runs inside its video, in seconds. Town Meetings often open with 30+ minutes of music and room
-- noise (and can end in dead air). NULL = from the start / to the end of the video. Used by the Mac transcription job
-- (audio outside the range is never transcribed or diarized), the summary input and the stored enhanced transcript.
-- range_by: 'auto' (worker/towndigest/meeting_range.py read it off the video captions) or 'human' (an editor set it;
-- never overwritten by the detector).
ALTER TABLE meetings
  ADD COLUMN IF NOT EXISTS content_start_s integer CHECK (content_start_s IS NULL OR content_start_s >= 0),
  ADD COLUMN IF NOT EXISTS content_end_s   integer CHECK (content_end_s   IS NULL OR content_end_s   > 0),
  ADD COLUMN IF NOT EXISTS range_by        text    CHECK (range_by IN ('auto','human')),
  ADD COLUMN IF NOT EXISTS range_reason    text,
  ADD COLUMN IF NOT EXISTS range_set_by    text,
  ADD COLUMN IF NOT EXISTS range_set_at    timestamptz;
ALTER TABLE meetings DROP CONSTRAINT IF EXISTS meetings_range_order;
ALTER TABLE meetings ADD CONSTRAINT meetings_range_order
  CHECK (content_start_s IS NULL OR content_end_s IS NULL OR content_end_s > content_start_s);
