-- School newsletters (the weekly posts each school marks public on its ParentSquare Smart Site) and each school's Five.
-- Posts themselves are documents (kind 'school_post', meta.school = schools.yaml id or 'district'), collected by
-- adapters/smartsite_feed.py. Design: docs/school-updates-design.md.

-- One summary per post, written by a town-reader agent (school_posts.py export / validate / import).
CREATE TABLE school_post_cards (
  document_id    bigint PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  town_slug      text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  school_id      text NOT NULL,          -- the school that posted it (or 'district')
  input_hash     text NOT NULL,          -- content_hash of the post when it was summarized
  headline       text NOT NULL,
  card           jsonb NOT NULL,         -- the whole card as checked (headline + items)
  model          text,
  prompt_version int  NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- The card's items, one row each, so pages and the Five can filter by school, kind and date.
CREATE TABLE school_post_items (
  id             bigserial PRIMARY KEY,
  document_id    bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  town_slug      text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  idx            int  NOT NULL,          -- order in the card
  posted_on      date NOT NULL,
  school_ids     text[] NOT NULL,        -- schools the item is about (a district letter names several)
  kind           text NOT NULL,          -- achievement | initiative | issue | policy | event | deadline | survey | reminder
  text           text NOT NULL,          -- one plain sentence, no student names
  quote          text NOT NULL,          -- verbatim from the post (checked)
  scope          text NOT NULL,          -- district | school | grade | group | individual
  action_needed  boolean NOT NULL DEFAULT false,
  due_date       date,
  event_date     date,
  link           text,                   -- a link from the post that belongs to this item
  topic_ids      text[] NOT NULL DEFAULT '{}',
  UNIQUE (document_id, idx)
);
CREATE INDEX school_post_items_school ON school_post_items USING gin (school_ids);
CREATE INDEX school_post_items_posted ON school_post_items (town_slug, posted_on DESC);

-- Each school's Five for a week (Monday). Rebuilt nightly during its week; earlier weeks stay as history.
CREATE TABLE school_fives (
  town_slug      text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  school_id      text NOT NULL,
  week_start     date NOT NULL,
  items          jsonb NOT NULL,         -- [{slot, kind, text, date, source:{...}, why}]
  notes          jsonb NOT NULL DEFAULT '[]',   -- honest gaps ("No newsletter from Finn since Oct 16")
  built_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, school_id, week_start)
);
