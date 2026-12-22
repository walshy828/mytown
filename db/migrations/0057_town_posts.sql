-- News Flash posts and the files they link to (adapters/civicplus_newsflash.py).
-- A post is a documents row (kind 'town_post'). On the catalog row of each Document Center file a post links to:
--   linked_by      the post (documents.id)      linked_at  when the link was first seen: read these first
--   superseded_by  on an earlier upload of the same file: the item_id of the copy the town linked. Not downloaded.
ALTER TABLE doc_catalog ADD COLUMN IF NOT EXISTS linked_by bigint REFERENCES documents(id) ON DELETE SET NULL;
ALTER TABLE doc_catalog ADD COLUMN IF NOT EXISTS linked_at timestamptz;
ALTER TABLE doc_catalog ADD COLUMN IF NOT EXISTS superseded_by integer;

-- Word and PowerPoint files can be read now (towndigest/office.py): give the ones skipped as "not a PDF" another turn.
UPDATE doc_catalog SET fetch_status = NULL, fetch_note = NULL, fetch_tries = 0
 WHERE fetch_status = 'skipped' AND document_id IS NULL
   AND fetch_note ~ '^not a PDF \(application/(msword|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.(wordprocessingml|presentationml))';
