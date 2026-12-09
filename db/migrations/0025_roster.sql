-- Who serves on each board and committee, from the Town Clerk's "Board and Committee Members" PDF
-- (adapter `roster_pdf`). One snapshot per change of the PDF; the web app reads the latest.
-- Vacant seats are rows with vacant = true, so open seats and members come from the same list.
CREATE TABLE IF NOT EXISTS roster_snapshots (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  document_id  bigint REFERENCES documents(id) ON DELETE SET NULL,
  as_of        date,                        -- "As of:" date printed on the list
  captured_at  timestamptz NOT NULL DEFAULT now(),
  total_seats  int NOT NULL,
  total_vacant int NOT NULL
);
CREATE TABLE IF NOT EXISTS roster_entries (
  id           bigserial PRIMARY KEY,
  snapshot_id  bigint NOT NULL REFERENCES roster_snapshots(id) ON DELETE CASCADE,
  board_name   text NOT NULL,               -- as printed, without the "- Elected" tag
  board_id     int REFERENCES boards(id),
  elected      boolean NOT NULL DEFAULT false,
  position     int NOT NULL,                -- order in the PDF
  last_name    text,
  first_name   text,
  role         text,                        -- Chair, Vice-Chair, Clerk, ...
  title        text,                        -- "Select Board Rep.", "Ex-Officio - Town Treasurer", ...
  term_end     date,
  indefinite   boolean NOT NULL DEFAULT false,
  email        text,
  vacant       boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS roster_entries_snapshot ON roster_entries (snapshot_id, board_name);
