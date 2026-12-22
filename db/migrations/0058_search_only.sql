-- A third reading level beside keep / leave out: keep = download, OCR and index for search and MCP;
-- search_only = but no AI pass reads it unless someone names the document (docs/enrichment-design.md,
-- "What the catalog keeps").
ALTER TABLE doc_catalog ADD COLUMN search_only boolean NOT NULL DEFAULT false;
