-- Pass A: one structured "document card" per part of a document (see ai/cards.py). A short document is one part;
-- a long one (an annual report) is split at page boundaries. Cached by input hash: a card is redone only when the
-- document's text, the part's page range or the prompt version changes.

CREATE TABLE IF NOT EXISTS document_cards (
  document_id    bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  part           int    NOT NULL,              -- 1-based
  parts          int    NOT NULL,              -- how many parts the document was split into
  page_from      int,
  page_to        int,
  town_slug      text   NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  source         text   NOT NULL,              -- api | claude_desktop
  provider       text,
  model          text,
  prompt_version text   NOT NULL,
  input_hash     text   NOT NULL,
  card           jsonb  NOT NULL,
  usage          jsonb  NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, part)
);
CREATE INDEX IF NOT EXISTS document_cards_town ON document_cards (town_slug);
