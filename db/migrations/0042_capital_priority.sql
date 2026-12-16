-- The Capital Improvement and Planning Committee's own marks on a request list: "priority" (P, it backs the item) or
-- "discussion" (PD, priority with discussion: a second tier the committee wants talked through, so the first place to
-- look if the list has to shrink). Null for rows from sources that don't mark priorities.
ALTER TABLE capital_requests ADD COLUMN IF NOT EXISTS priority text
  CHECK (priority IS NULL OR priority IN ('priority', 'discussion'));
