-- Meeting previews (Pass P): what's on an upcoming meeting's agenda, item by item, with the packet pages behind each
-- item, so the meeting page can help a resident prepare. Written from the agenda and packet before the meeting
-- (worker/towndigest/ai/preview.py: agent hand-off or the nightly `previews` enrichment step). Design:
-- docs/meeting-page-design.md.
CREATE TABLE meeting_previews (
  meeting_id     integer PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  town_slug      text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  input_hash     text NOT NULL,          -- agenda + packet content hashes and the prompt version it was written from
  preview        jsonb NOT NULL,         -- MeetingPreview, as checked
  source         text NOT NULL,          -- agent | api
  provider       text,
  model          text,
  prompt_version text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meeting_previews_town ON meeting_previews (town_slug);
