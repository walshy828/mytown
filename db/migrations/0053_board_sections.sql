-- Agent-written board sections (charter, profile) in the database, so a refresh shows without editing the repo or
-- rebuilding the web image (docs/freshness-and-connections-design.md step 8). The board files
-- (towns/<slug>/boards/*.yaml) keep identity and any section an editor wrote (`by: human`), which always wins.
--   data   the section as validated (cites as written: {doc, page, quote} / {url} / {roster})
--   view   the same with cites turned into links and labels, as web/src/lib/boards.ts reads it
CREATE TABLE IF NOT EXISTS board_sections (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  slug        text NOT NULL,                     -- board file slug
  section     text NOT NULL CHECK (section IN ('charter', 'profile')),
  data        jsonb NOT NULL,
  view        jsonb NOT NULL,
  as_of       date NOT NULL DEFAULT current_date,
  model       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, slug, section)
);
