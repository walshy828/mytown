-- Build step 5 (docs/admin-curation-design.md §14): images an editor uploads (made offline in Keynote, Canva, Excel...).
ALTER TABLE editor_content DROP CONSTRAINT IF EXISTS editor_content_kind_check;
ALTER TABLE editor_content ADD CONSTRAINT editor_content_kind_check
  CHECK (kind IN ('summary', 'note', 'key_number', 'timeline_event', 'slides', 'chart', 'image'));

-- The files themselves: PNG, JPEG or WebP only (no SVG: it can carry scripts), checked by their header, at most 5 MB.
-- In Postgres because the web container has no data volume; served by /api/upload/<id>.
CREATE TABLE IF NOT EXISTS uploads (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL,
  sha256      text NOT NULL,
  mime        text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  width       int NOT NULL,
  height      int NOT NULL,
  bytes       bytea NOT NULL,
  filename    text,
  author      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (town_slug, sha256)
);
