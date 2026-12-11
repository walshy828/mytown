-- Build step 5 (docs/admin-curation-design.md): slides an editor picks from a stored PDF, and where editor items show.

-- slides: data {doc, pages: [{page, caption}]}; citations are those pages.
ALTER TABLE editor_content DROP CONSTRAINT IF EXISTS editor_content_kind_check;
ALTER TABLE editor_content ADD CONSTRAINT editor_content_kind_check
  CHECK (kind IN ('summary', 'note', 'key_number', 'timeline_event', 'slides'));
-- also_on: 'page:schools', 'page:budget' (the item also shows there, linked back to its topic).

-- Pictures of PDF pages an editor chose to show (worker/towndigest/page_images.py renders them with pdftoppm).
-- Kept in the database so the web app, which has no data volume, can serve them. Only pages someone picked are here.
CREATE TABLE IF NOT EXISTS page_images (
  document_id  bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page         int NOT NULL,
  width        int NOT NULL,
  height       int NOT NULL,
  mime         text NOT NULL DEFAULT 'image/jpeg',
  bytes        bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, page)
);
