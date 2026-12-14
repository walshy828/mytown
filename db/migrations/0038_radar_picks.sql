-- "Under the radar" (docs/blind-spots-design.md): high stakes, low attention. Each week's picks (1-3 cards, at most one
-- per kind) are stored so they are stable for the week and can be audited; candidates keeps every scored item with its
-- reasons for Research mode. Built by worker/towndigest/radar.py (enrich step `radar`, after `rank`).
CREATE TABLE radar_picks (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  week_start  date NOT NULL,
  items       jsonb NOT NULL,
  candidates  jsonb NOT NULL DEFAULT '[]'::jsonb,
  built_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, week_start)
);

-- Editors pin or hide a card (ref = 'topic:<id>', 'capital:<entry key>' or 'gap:<gap_key>'). A pin puts it in this week's
-- band whatever its score; a hide keeps it out until revoked.
CREATE TABLE radar_overrides (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  ref         text NOT NULL,
  action      text NOT NULL CHECK (action IN ('pin', 'hide')),
  reason      text,
  author      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz
);
CREATE UNIQUE INDEX radar_overrides_live ON radar_overrides (town_slug, ref) WHERE revoked_at IS NULL;
