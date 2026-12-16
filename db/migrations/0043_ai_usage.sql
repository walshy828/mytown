-- One row per AI output stored (a card part, a meeting summary, a preview, a batch of judge verdicts, a topic page, a
-- roadmap): which pass, which model, and the tokens in and out. API calls record the provider's own counts; agent
-- hand-offs (Claude Code) record estimates from characters (estimated = true), since the agent's usage never reaches
-- the worker. The pipeline page sums these for "spent in the last 30 days".
CREATE TABLE IF NOT EXISTS ai_usage (
  id            bigserial PRIMARY KEY,
  town_slug     text NOT NULL,
  pass          text NOT NULL,      -- cards, summaries, previews, judge, dossiers, roadmaps, digest
  ref           text,               -- document-part, meeting id, topic id, ...
  source        text,               -- api | agent
  model         text,
  input_tokens  integer,
  output_tokens integer,
  estimated     boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_town_time ON ai_usage (town_slug, created_at);
