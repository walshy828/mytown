-- Admin sign-in and editor curation (docs/admin-curation-design.md).

-- People who can sign in to /admin and edit topic pages. Passwords are scrypt hashes written by
-- `towndigest editors add|passwd` ("scrypt$N$r$p$<salt b64>$<hash b64>"); the web app only verifies them.
CREATE TABLE IF NOT EXISTS editors (
  id             serial PRIMARY KEY,
  email          text NOT NULL UNIQUE,
  name           text NOT NULL,
  role           text NOT NULL DEFAULT 'admin' CHECK (role IN ('editor', 'admin')),
  password_hash  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at  timestamptz,
  disabled_at    timestamptz
);

-- An editor's decision about one piece of a topic page. AI passes never write here; every pass reads it.
--   remove: not shown, not given to the AI as evidence, and the topic writer may not restate it
--   hide:   not shown; the AI still sees it
-- target_key survives the AI rewriting the page:
--   key_number  '<unit>:<value>'                  e.g. 'usd:4200000'
--   timeline    '<YYYY-MM-DD>:<meeting id or ->'   plus payload.entry (the wording that was removed)
--   mention     topic_mentions.ref                 (remove also sets the mention rejected by 'human')
-- Nothing is deleted: undo sets revoked_at.
CREATE TABLE IF NOT EXISTS curations (
  id           bigserial PRIMARY KEY,
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  topic_id     text NOT NULL,
  target_kind  text NOT NULL CHECK (target_kind IN ('key_number', 'timeline', 'mention')),
  target_key   text NOT NULL,
  action       text NOT NULL CHECK (action IN ('remove', 'hide')),
  label        text,                         -- what the reader saw, for the log
  payload      jsonb NOT NULL DEFAULT '{}',
  reason       text,
  author       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  revoked_by   text
);
CREATE UNIQUE INDEX IF NOT EXISTS curations_live
  ON curations (town_slug, topic_id, target_kind, target_key) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS curations_topic ON curations (town_slug, topic_id, created_at DESC);
