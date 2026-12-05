-- AI layer: per-meeting summaries, weekly digests, running topic histories.
-- Everything here can be regenerated from the raw documents.

CREATE TABLE meeting_summaries (
  meeting_id      int PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  town_slug       text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  source          text NOT NULL,             -- api | claude_desktop
  provider        text NOT NULL,             -- gemini | claude | openai | claude_desktop | fake
  model           text,
  prompt_version  text NOT NULL,
  input_hash      text NOT NULL,             -- hash of the documents + prompt version; changes → re-summarize
  summary         jsonb NOT NULL,            -- MeetingSummary (worker/towndigest/ai/schemas.py)
  usage           jsonb NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meeting_summaries_town ON meeting_summaries (town_slug, created_at DESC);

CREATE TABLE digests (
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  week          text NOT NULL,                -- ISO week, e.g. 2026-W49
  range_start   date NOT NULL,
  range_end     date NOT NULL,
  source        text NOT NULL,
  provider      text NOT NULL,
  model         text,
  digest        jsonb NOT NULL,               -- WeeklyDigest + coverage
  markdown      text NOT NULL,
  usage         jsonb NOT NULL DEFAULT '{}',
  notified_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, week)
);

CREATE TABLE topics (
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  topic_id     text NOT NULL,                 -- slug, e.g. fy28-budget-override
  title        text NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','watching','closed')),
  data         jsonb NOT NULL DEFAULT '{}',   -- what_it_is, why_it_matters, who_decides, next_deadline, key_numbers, open_questions, risks, opportunities
  first_seen   date,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, topic_id)
);

-- Newest-first timeline; history is never deleted.
CREATE TABLE topic_events (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL,
  topic_id    text NOT NULL,
  event_date  date NOT NULL,
  body        text,
  entry       text NOT NULL,
  meeting_id  int REFERENCES meetings(id) ON DELETE SET NULL,
  week        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (town_slug, topic_id) REFERENCES topics(town_slug, topic_id) ON DELETE CASCADE,
  UNIQUE (town_slug, topic_id, event_date, entry)
);
CREATE INDEX topic_events_topic ON topic_events (town_slug, topic_id, event_date DESC);
