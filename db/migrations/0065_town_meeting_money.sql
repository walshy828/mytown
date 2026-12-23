-- Money on Town Meeting articles (docs/town-record-design.md): the lines the voted motion names, by source.
-- Rows are rebuilt on every town-meeting load, from rules (worker/towndigest/tm_money.py) or towns/<slug>/tm_money.yaml.
CREATE TABLE IF NOT EXISTS tm_money (
  town_slug text NOT NULL,
  tm_key    text NOT NULL,
  num       int NOT NULL,
  line      int NOT NULL,
  what      text,
  use       text NOT NULL CHECK (use IN ('spend', 'save', 'limit', 'rescind')),
  source    text NOT NULL CHECK (source IN ('levy', 'free_cash', 'borrowing', 'cpa', 'enterprise', 'stabilization', 'other', 'unstated')),
  amount    numeric NOT NULL,
  quote     text,
  by        text NOT NULL CHECK (by IN ('rules', 'agent', 'human')),
  PRIMARY KEY (town_slug, tm_key, num, line),
  FOREIGN KEY (town_slug, tm_key, num) REFERENCES tm_articles(town_slug, tm_key, num) ON DELETE CASCADE
);
-- money_by: who read the article for money; null = not read yet. Read with no tm_money rows = it moves no money.
ALTER TABLE tm_articles ADD COLUMN IF NOT EXISTS money_by text CHECK (money_by IN ('rules', 'agent', 'human'));
ALTER TABLE tm_articles ADD COLUMN IF NOT EXISTS recurring boolean;
