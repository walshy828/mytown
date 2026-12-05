-- Town Dashboard: core schema (ingest layer).
-- Raw text is immutable and kept here plus as files under DATA_DIR for Claude Desktop.
-- AI layers (meeting summaries, digests, topics) come in a later migration.

CREATE TABLE towns (
  slug        text PRIMARY KEY,
  name        text NOT NULL,
  state       text NOT NULL,
  timezone    text NOT NULL,
  config      jsonb NOT NULL,              -- full towns/<slug>.yaml, synced on every start
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE boards (
  id          serial PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  slug        text NOT NULL,
  name        text NOT NULL,
  aliases     text[] NOT NULL DEFAULT '{}',
  priority    smallint NOT NULL DEFAULT 3, -- 1 always shown, 2 important, 3 promoted only when relevant
  category    text,                         -- Agenda Center category heading, if known
  configured  boolean NOT NULL DEFAULT false, -- true = listed in the town yaml, false = discovered
  UNIQUE (town_slug, slug)
);

-- One row per meeting (board + date). Agenda, packet, minutes and video all attach here.
CREATE TABLE meetings (
  id            serial PRIMARY KEY,
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  board_id      int NOT NULL REFERENCES boards(id),
  meeting_date  date NOT NULL,
  title         text,
  status        text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','held','canceled')),
  flags         text[] NOT NULL DEFAULT '{}', -- e.g. revised, joint
  video_urls    text[] NOT NULL DEFAULT '{}',
  source_refs   jsonb NOT NULL DEFAULT '{}',  -- e.g. {"agendacenter_id": "12022026-1234"}
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (town_slug, board_id, meeting_date)
);
CREATE INDEX meetings_town_date ON meetings (town_slug, meeting_date DESC);

-- Every collected text: agenda, packet, minutes, transcript, news article, watched page/PDF.
CREATE TABLE documents (
  id            bigserial PRIMARY KEY,
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  source_id     text NOT NULL,             -- the source id from the town yaml
  kind          text NOT NULL,             -- agenda | packet | minutes | transcript | news | watch
  external_key  text NOT NULL,             -- stable id, e.g. agenda:_12022026-1234, yt:abc, doc:2303@<hash>
  meeting_id    int REFERENCES meetings(id) ON DELETE SET NULL,
  title         text,
  url           text NOT NULL,
  published_at  timestamptz,
  fetched_at    timestamptz NOT NULL DEFAULT now(),
  content_hash  text NOT NULL,
  content_type  text,
  bytes         int,
  chars         int,
  text_path     text,                      -- path under DATA_DIR
  body          text,                      -- extracted text
  meta          jsonb NOT NULL DEFAULT '{}',
  search        tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(body,''))) STORED,
  UNIQUE (town_slug, external_key)
);
CREATE INDEX documents_meeting ON documents (meeting_id);
CREATE INDEX documents_kind ON documents (town_slug, kind, published_at DESC);
CREATE INDEX documents_search ON documents USING gin (search);

-- Collector state for idempotency (seen keys, page hashes, pending captions...).
CREATE TABLE source_state (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  source_id   text NOT NULL,
  key         text NOT NULL,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, source_id, key)
);

-- Run history (replaces n8n's execution log).
CREATE TABLE runs (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  trigger      text NOT NULL,              -- schedule | manual | backfill | cli
  sources      text[] NOT NULL,
  window_since date,
  window_until date,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  status       text NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','partial','failed')),
  counts       jsonb NOT NULL DEFAULT '{}',
  items        jsonb NOT NULL DEFAULT '[]', -- new/changed items (the "manifest")
  errors       jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX runs_town_started ON runs (town_slug, started_at DESC);

-- Committee vacancies, one snapshot per change of the vacancy PDF.
CREATE TABLE vacancy_snapshots (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  document_id  bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  as_of        date,                        -- "last updated" date printed on the list, if found
  captured_at  timestamptz NOT NULL DEFAULT now(),
  total_open   int NOT NULL
);
CREATE TABLE vacancies (
  snapshot_id  bigint NOT NULL REFERENCES vacancy_snapshots(id) ON DELETE CASCADE,
  board_name   text NOT NULL,
  board_id     int REFERENCES boards(id),
  open_seats   int NOT NULL,
  detail       text,                        -- raw line(s) from the list
  PRIMARY KEY (snapshot_id, board_name)
);

-- Yearly finance figures (tax rate, levy, spending by function, free cash, ...).
CREATE TABLE fiscal_metrics (
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  fiscal_year  int NOT NULL,
  metric       text NOT NULL,               -- e.g. tax_rate_residential, levy_total, expenditure:education
  value        numeric NOT NULL,
  unit         text NOT NULL,               -- usd | usd_per_1000 | pct | count
  source       text NOT NULL,               -- e.g. dls_databank:<report>, advisory_report
  source_url   text,
  imported_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, fiscal_year, metric, source)
);
