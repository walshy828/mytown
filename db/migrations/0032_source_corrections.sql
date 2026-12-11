-- Build step 6 (docs/admin-curation-design.md §15): corrections an editor makes to the AI's reading of a source,
-- applied everywhere that source is used. Kept apart from the AI output and re-applied after every AI rewrite
-- (worker/towndigest/corrections.py).
CREATE TABLE IF NOT EXISTS source_corrections (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  target_kind  text NOT NULL CHECK (target_kind IN ('meeting_item', 'document_page')),
  meeting_id   int REFERENCES meetings(id) ON DELETE CASCADE,
  item_idx     int,                       -- 0-based index in meeting_summaries.summary.items
  document_id  bigint REFERENCES documents(id) ON DELETE CASCADE,
  page         int,
  action       text NOT NULL CHECK (action IN ('correct', 'remove')),
  wrong        text,                      -- correct: the words or figure as the AI wrote them
  right_text   text,                      -- correct: what it should say
  cite         jsonb,                     -- correct: where the right version is printed ({doc, page} or {meeting})
  reason       text NOT NULL,
  fingerprint  text,                      -- meeting_item: the item's title when corrected (finds a shifted index)
  status       text NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'needs_review')),
  review_note  text,                      -- why it no longer applies, when needs_review
  rejected_refs text[] NOT NULL DEFAULT '{}',  -- remove: the topic matches it rejected (restored on undo)
  author       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  revoked_by   text,
  CHECK ((target_kind = 'meeting_item' AND meeting_id IS NOT NULL AND item_idx IS NOT NULL)
      OR (target_kind = 'document_page' AND document_id IS NOT NULL AND page IS NOT NULL)),
  CHECK (action = 'remove' OR (wrong IS NOT NULL AND right_text IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS source_corrections_meeting ON source_corrections (meeting_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS source_corrections_document ON source_corrections (document_id) WHERE revoked_at IS NULL;

-- The AI's own version, kept while corrections are applied to summary / card (readers keep reading summary / card).
ALTER TABLE meeting_summaries ADD COLUMN IF NOT EXISTS summary_ai jsonb;
ALTER TABLE document_cards ADD COLUMN IF NOT EXISTS card_ai jsonb;
