-- Votes to go beyond Proposition 2 1/2 (DLS Municipal Databank "Proposition 2 1/2 Override / Debt Exclusion / Capital
-- Exclusion" reports): one row per ballot question. Debt exclusions carry no amount in the report.
CREATE TABLE prop25_votes (
  id          serial PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('override','underride','debt_exclusion','capital_exclusion')),
  fiscal_year int,
  vote_date   date NOT NULL,
  description text NOT NULL DEFAULT '',
  department  text,
  won         boolean NOT NULL,
  yes         int,
  no          int,
  amount      numeric,
  source      text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (town_slug, kind, vote_date, description)
);
CREATE INDEX prop25_votes_town_date ON prop25_votes (town_slug, vote_date DESC);
