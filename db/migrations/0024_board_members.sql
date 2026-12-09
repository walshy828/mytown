-- Who sits on a board right now, read from the town's own board page (adapter `board_roster`).
-- One row per person or shared mailbox. `current` goes false when the page stops listing them; rows are kept so
-- earlier chairs stay on record. kind: member | office (staff/office mailbox) | group (the board's shared address).
CREATE TABLE IF NOT EXISTS board_members (
  id         bigserial PRIMARY KEY,
  town_slug  text NOT NULL,
  board_id   int  NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  kind       text NOT NULL DEFAULT 'member',
  name       text NOT NULL,
  role       text,
  is_chair   boolean NOT NULL DEFAULT false,
  email      text,
  position   int NOT NULL DEFAULT 0,
  current    boolean NOT NULL DEFAULT true,
  source_url text,
  first_seen date NOT NULL DEFAULT current_date,
  last_seen  date NOT NULL DEFAULT current_date,
  UNIQUE (town_slug, board_id, kind, name)
);
CREATE INDEX IF NOT EXISTS board_members_current ON board_members (town_slug, board_id) WHERE current;
