-- One full-text index: doc_chunks. The whole-document one was only read by the goals pages, which now use the passages.
DROP INDEX IF EXISTS documents_search;
ALTER TABLE documents DROP COLUMN IF EXISTS search;
