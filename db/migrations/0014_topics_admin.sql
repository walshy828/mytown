-- Topics admin and topic evidence (docs/enrichment-design.md §2).
--
-- topics: you can define topics (origin admin), describe them for the models (brief, search terms), boost or feature
--   them in The Southborough Five, hide them, and nest them under a parent.
-- topic_aliases: ids a model made up that mean an existing topic. Everything resolves aliases first.
-- topic_mentions: every piece of evidence that a topic is being worked on (meeting items, document card initiatives,
--   later sweep matches and links set by hand). The priority score is computed from these.
-- topic_proposals: the review queue (new topics, merges) that you decide in the admin Topics tab.

ALTER TABLE topics ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'discovered';
ALTER TABLE topics ADD COLUMN IF NOT EXISTS brief text;                          -- what the topic covers (and doesn't)
ALTER TABLE topics ADD COLUMN IF NOT EXISTS search_terms text[] NOT NULL DEFAULT '{}';
ALTER TABLE topics ADD COLUMN IF NOT EXISTS exclude_terms text[] NOT NULL DEFAULT '{}';
ALTER TABLE topics ADD COLUMN IF NOT EXISTS parent_topic_id text;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS boost int NOT NULL DEFAULT 0;          -- points added to the 0-100 score
ALTER TABLE topics ADD COLUMN IF NOT EXISTS boost_reason text;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS boost_until date;                       -- the boost ends after this day
ALTER TABLE topics ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false; -- always in the Five
ALTER TABLE topics ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;   -- kept out of rankings and lists
ALTER TABLE topics ADD COLUMN IF NOT EXISTS swept_at timestamptz;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS dossier_at timestamptz;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE topics DROP CONSTRAINT IF EXISTS topics_origin_check;
ALTER TABLE topics ADD CONSTRAINT topics_origin_check CHECK (origin IN ('discovered', 'admin'));
ALTER TABLE topics DROP CONSTRAINT IF EXISTS topics_boost_check;
ALTER TABLE topics ADD CONSTRAINT topics_boost_check CHECK (boost BETWEEN 0 AND 50);

CREATE TABLE IF NOT EXISTS topic_aliases (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  alias_id    text NOT NULL,
  topic_id    text NOT NULL,
  decided_by  text NOT NULL DEFAULT 'human',        -- human | model:<name>
  decided_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, alias_id),
  FOREIGN KEY (town_slug, topic_id) REFERENCES topics(town_slug, topic_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS topic_mentions (
  id            bigserial PRIMARY KEY,
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  ref           text NOT NULL,                      -- stable key of the evidence: mi:<meeting>:<item>, card:<doc>:<part>:<section>:<n>
  topic_id      text NOT NULL,                      -- canonical id (aliases resolved)
  raw_topic_id  text NOT NULL,                      -- the id as the source gave it
  source        text NOT NULL CHECK (source IN ('meeting_item', 'card', 'sweep', 'admin')),
  relevance     text NOT NULL DEFAULT 'about' CHECK (relevance IN ('about', 'mention')),
  meeting_id    int REFERENCES meetings(id) ON DELETE CASCADE,
  document_id   bigint REFERENCES documents(id) ON DELETE CASCADE,
  page          int,
  event_date    date,                               -- meeting date or document date: drives recency
  title         text,                               -- the item / initiative name as written
  quote         text,
  board         text,
  board_priority int,
  category      text,                               -- must_know | money | attention | nice
  tax_level     text,
  max_usd       double precision,
  goal_ids      text[] NOT NULL DEFAULT '{}',
  confidence    text,
  status        text NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted', 'proposed', 'rejected')),
  found_by      text NOT NULL,                      -- summary | card | rule | model:<name> | human
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (town_slug, ref)
);
CREATE INDEX IF NOT EXISTS topic_mentions_topic ON topic_mentions (town_slug, topic_id, event_date DESC);
CREATE INDEX IF NOT EXISTS topic_mentions_meeting ON topic_mentions (meeting_id);
CREATE INDEX IF NOT EXISTS topic_mentions_document ON topic_mentions (document_id);

CREATE TABLE IF NOT EXISTS topic_proposals (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('new_topic', 'merge')),
  topic_id     text NOT NULL,                       -- the id the proposal is about
  target_id    text,                                -- merge: the topic it would join
  title        text,
  payload      jsonb NOT NULL DEFAULT '{}',          -- evidence count, suggestion score, brief, terms...
  proposed_by  text NOT NULL,                       -- rule:<name> | model:<name>
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by   text,
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS topic_proposals_one_open ON topic_proposals (town_slug, topic_id) WHERE status = 'pending';
