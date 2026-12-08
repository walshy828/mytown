-- Download state for catalog rows marked worth reading (keep). The documents adapter fetches them a few at a time.

ALTER TABLE doc_catalog
  ADD COLUMN IF NOT EXISTS high_value  boolean,          -- already in 0008; added by hand on early databases
  ADD COLUMN IF NOT EXISTS fetch_status text CHECK (fetch_status IN ('read', 'linked', 'skipped', 'error')),
                                                          -- read: downloaded and stored as a document
                                                          -- linked: the same file was already stored by another source
                                                          -- skipped: not a PDF, or too large;  error: failed, retried later
  ADD COLUMN IF NOT EXISTS fetch_note  text,
  ADD COLUMN IF NOT EXISTS fetch_tries int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fetched_at  timestamptz;

CREATE INDEX IF NOT EXISTS doc_catalog_to_fetch ON doc_catalog (town_slug)
  WHERE keep AND status = 'live' AND document_id IS NULL;
