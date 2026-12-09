-- Dollar figures an editor has marked as wrong or off-topic for a topic. The ranking and the home page skip them when
-- picking a topic's "biggest dollar figure". Each entry names the source: 'meeting:<id>', 'document:<id>' or 'key:<label>'.
ALTER TABLE topics ADD COLUMN IF NOT EXISTS usd_ignore text[] NOT NULL DEFAULT '{}';
