-- Reading split in two: the documents source downloads kept files at the town site's pace and queues them here;
-- separate OCR workers (`towndigest ocr-worker`, the `ocr` service) take jobs in parallel and store the documents.

ALTER TABLE doc_catalog DROP CONSTRAINT IF EXISTS doc_catalog_fetch_status_check;
ALTER TABLE doc_catalog ADD CONSTRAINT doc_catalog_fetch_status_check
  CHECK (fetch_status IN ('queued', 'read', 'linked', 'skipped', 'error'));
  -- queued: downloaded, waiting for (or being read by) an OCR worker

CREATE TABLE IF NOT EXISTS ocr_jobs (
  id            bigserial PRIMARY KEY,
  town_slug     text NOT NULL,
  source_id     text NOT NULL,                 -- the source the document is stored under (documents.source_id)
  ref_source    text NOT NULL,                 -- doc_catalog.source: documentcenter | archive
  ref_item_id   int  NOT NULL,                 -- doc_catalog.item_id
  pdf_path      text NOT NULL,                 -- the downloaded PDF, relative to DATA_DIR; deleted once read
  content_hash  text NOT NULL,
  url           text NOT NULL,
  content_type  text,
  bytes         int,
  title         text NOT NULL,
  high_value    boolean NOT NULL DEFAULT false,
  meta          jsonb NOT NULL DEFAULT '{}',   -- catalog fields (doc_type, board, year, collection)
  priority      int  NOT NULL DEFAULT 0,       -- higher first: must-read files are queued at 10
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'error')),
  attempts      int  NOT NULL DEFAULT 0,
  worker        text,                          -- who holds it while running
  lease_until   timestamptz,                   -- a running job whose lease ran out goes back to the queue
  pages_total   int,
  pages_done    int,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  started_at    timestamptz,
  finished_at   timestamptz
);

-- One open job per catalog row.
CREATE UNIQUE INDEX IF NOT EXISTS ocr_jobs_open ON ocr_jobs (town_slug, ref_source, ref_item_id)
  WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS ocr_jobs_next ON ocr_jobs (priority DESC, id) WHERE status IN ('queued', 'running');

-- Live OCR workers, for the admin page: each writes a heartbeat while it runs.
CREATE TABLE IF NOT EXISTS ocr_workers (
  name          text PRIMARY KEY,              -- <hostname>/<thread>
  started_at    timestamptz NOT NULL DEFAULT now(),
  heartbeat     timestamptz NOT NULL DEFAULT now(),
  job_id        bigint,
  page_threads  int
);
