-- Topic sweeps (docs/enrichment-design.md §3, steps 4-5).
--
-- doc_chunks: every document's text cut into page-sized passages (a PDF page, or ~2,500 characters of a transcript),
--   with a full-text index. Rebuilt for a document when its text changes (doc_chunk_state.body_md5).
-- topic_candidates: passages that match a topic's search terms, waiting for a model to judge whether they are really
--   about the topic. A judged "about" or "mention" becomes a topic_mentions row (source 'sweep').

CREATE TABLE IF NOT EXISTS doc_chunks (
  id           bigserial PRIMARY KEY,
  town_slug    text   NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  document_id  bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  seq          int    NOT NULL,                 -- order within the document
  page         int,                              -- PDF page, when the text has page markers
  locator      text,                             -- first transcript timestamp in the passage, e.g. 0:12:34
  text         text   NOT NULL,
  tsv          tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED,
  UNIQUE (document_id, seq)
);
CREATE INDEX IF NOT EXISTS doc_chunks_tsv ON doc_chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS doc_chunks_town ON doc_chunks (town_slug);

CREATE TABLE IF NOT EXISTS doc_chunk_state (
  document_id  bigint PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  body_md5     text NOT NULL,
  chunks       int  NOT NULL,
  chunked_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS topic_candidates (
  id           bigserial PRIMARY KEY,
  town_slug    text   NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  topic_id     text   NOT NULL,
  chunk_id     bigint NOT NULL REFERENCES doc_chunks(id) ON DELETE CASCADE,
  document_id  bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  terms        text[] NOT NULL DEFAULT '{}',     -- search terms that matched
  rank         real,
  status       text   NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'about', 'mention', 'not')),
  confidence   text,
  judged_by    text,
  judged_at    timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (topic_id, chunk_id),
  FOREIGN KEY (town_slug, topic_id) REFERENCES topics(town_slug, topic_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS topic_candidates_pending ON topic_candidates (town_slug, status, topic_id);
