-- The plain-words card for each Town Meeting article: bottom line, what it is, how the vote went, points for and
-- against, each point tied to where the record says it. Written once per Town Meeting by worker/towndigest/tm_cards.py
-- (docs/town-article-design.md). by = 'human' is never overwritten.
CREATE TABLE IF NOT EXISTS tm_article_cards (
  town_slug    text NOT NULL,
  tm_key       text NOT NULL,
  num          int NOT NULL,
  area_id      text,                              -- topic_areas id: what the article is about
  bottom_line  text NOT NULL,
  what         text NOT NULL,
  vote_story   text,                              -- what happened at the meeting; null when the record gives only the result
  points       jsonb NOT NULL DEFAULT '[]',       -- [{side: for|against, point, quote, src: {kind, ...}}]
  check_note   text,                              -- the writer saw the record disagree with itself: for an editor, never shown
  input_hash   text NOT NULL,
  model        text,
  by           text NOT NULL DEFAULT 'agent' CHECK (by IN ('agent', 'human')),
  written_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, tm_key, num),
  FOREIGN KEY (town_slug, tm_key, num) REFERENCES tm_articles(town_slug, tm_key, num) ON DELETE CASCADE
);
