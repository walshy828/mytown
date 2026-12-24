-- Corrections can reach a meeting summary's deadlines ("What's next", the calendar), not only its items
-- (worker/towndigest/corrections.py, docs/admin-curation-design.md §15). A deadline has no stable position: a
-- re-summary may reorder the list, so the fingerprint (its text when corrected) finds it again, not deadline_idx.
ALTER TABLE source_corrections ADD COLUMN IF NOT EXISTS deadline_idx int;   -- 0-based, in summary.deadlines when corrected

ALTER TABLE source_corrections DROP CONSTRAINT IF EXISTS source_corrections_target_kind_check;
ALTER TABLE source_corrections ADD CONSTRAINT source_corrections_target_kind_check
  CHECK (target_kind IN ('meeting_item', 'meeting_deadline', 'document_page'));

ALTER TABLE source_corrections DROP CONSTRAINT IF EXISTS source_corrections_check;
ALTER TABLE source_corrections ADD CONSTRAINT source_corrections_check
  CHECK ((target_kind = 'meeting_item' AND meeting_id IS NOT NULL AND item_idx IS NOT NULL)
      OR (target_kind = 'meeting_deadline' AND meeting_id IS NOT NULL AND deadline_idx IS NOT NULL AND action = 'correct')
      OR (target_kind = 'document_page' AND document_id IS NOT NULL AND page IS NOT NULL));
