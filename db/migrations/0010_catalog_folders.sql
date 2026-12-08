-- What the Document Center's own folder listing says about each file (the JSON its public page loads): the display
-- name, the description, the folder it is filed in, size and date. Rows only the ID probe has seen leave these empty.

ALTER TABLE doc_catalog
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS folder_id   int,
  ADD COLUMN IF NOT EXISTS folder_path text,          -- e.g. "Boards & Committees / Planning Board / Minutes"
  ADD COLUMN IF NOT EXISTS file_kb     int,
  ADD COLUMN IF NOT EXISTS modified_on date,
  ADD COLUMN IF NOT EXISTS listed_at   timestamptz;   -- last seen in a folder listing
