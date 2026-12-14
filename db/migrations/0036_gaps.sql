-- Information gaps: what matters that the record doesn't answer yet, with what it does say (cited), who could answer,
-- and a neutral question to ask them. Shown as "Questions the record doesn't answer yet" on topic, board and other
-- pages. Loaded from towns/<slug>/gaps.yaml, assets.yaml and schools.yaml (worker/towndigest/gaps.py) or added by an
-- editor; closed with the cite that answered it. Design: docs/blind-spots-design.md (B. Information gaps).
CREATE TABLE gaps (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  gap_key     text NOT NULL,                 -- stable id: 'capital:ten-year-plan', 'assets:fire:equipment', ...
  what        text NOT NULL,                 -- the question in plain words
  missing     text,                          -- what the record doesn't say
  known       jsonb NOT NULL DEFAULT '[]',   -- [{text, cite: {doc, page} | {meeting} | {url, label}}]
  who         text,                          -- department / board id that could answer (government page id)
  who_label   text,
  ask         text,                          -- the question, phrased for public comment or an email
  fill        text[] NOT NULL DEFAULT '{}',  -- how it could be filled (assets.py FILL kinds)
  topic_id    text,
  page        text,                          -- another page it belongs on: capital, assets, algonquin, schools
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'dropped')),
  answer      jsonb,                         -- {text, cite} once answered
  origin      text NOT NULL,                 -- yaml | assets | schools | editor
  created_by  text,
  decided_by  text,
  decided_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (town_slug, gap_key)
);
CREATE INDEX gaps_topic ON gaps (town_slug, topic_id) WHERE status = 'open';
CREATE INDEX gaps_who ON gaps (town_slug, who) WHERE status = 'open';
