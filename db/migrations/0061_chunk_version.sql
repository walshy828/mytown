-- Which way of cutting a document into search passages its doc_chunks were made with (worker sweep.CHUNK_VERSION).
-- A higher version in the code makes the document's passages due again although its text is the same; topic verdicts on
-- the old passages move to the new ones. Version 2 (December 2026): padding squeezed out, table columns split by " | ".
ALTER TABLE doc_chunk_state ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 1;
