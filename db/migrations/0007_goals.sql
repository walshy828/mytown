-- Strategic goals (e.g. the Select Board's FY27 goals) and Town Meeting articles, synced from
-- towns/<slug>/goals.yaml. They give the dashboard a frame for connecting meetings, documents and votes.

CREATE TABLE goal_plans (
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  plan_id      text NOT NULL,
  title        text NOT NULL,
  body         text,                        -- who set the goals, e.g. Select Board
  fiscal_year  int,
  source_url   text,
  note_as_of   date,                        -- when the hand-written status notes were last checked
  members      text,
  ord          int NOT NULL DEFAULT 0,
  PRIMARY KEY (town_slug, plan_id)
);

CREATE TABLE goals (
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  goal_id       text NOT NULL,
  plan_id       text NOT NULL,
  area          text NOT NULL,
  area_ord      int NOT NULL,
  ord           int NOT NULL,
  parent_id     text,
  title         text NOT NULL,
  sb_liaison    text,
  dept_liaison  text,
  comment       text,
  timeline      text,
  search        text,                       -- websearch_to_tsquery text for finding mentions
  note          text,
  sources       jsonb NOT NULL DEFAULT '[]', -- [{board, date, what}]
  links         jsonb NOT NULL DEFAULT '[]', -- [{label, href}] pages in this app
  documents     jsonb NOT NULL DEFAULT '[]', -- [{label, url}] town documents
  PRIMARY KEY (town_slug, goal_id),
  FOREIGN KEY (town_slug, plan_id) REFERENCES goal_plans(town_slug, plan_id) ON DELETE CASCADE
);

CREATE TABLE warrant_articles (
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  meeting_key   text NOT NULL,              -- e.g. stm-2026-10-17
  meeting_title text NOT NULL,
  meeting_date  date NOT NULL,
  warrant_url   text,
  results_url   text,
  num           int NOT NULL,
  title         text NOT NULL,
  proposed_by   text,
  sb_rec        text,
  advisory_rec  text,
  result        text NOT NULL DEFAULT 'unknown' CHECK (result IN ('passed','failed','withdrawn','postponed','unknown')),
  result_note   text,
  goal_ids      text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (town_slug, meeting_key, num)
);
