-- The police department's published daily logs, one row per call (worker/towndigest/police.py).
-- No names, home addresses or location codes are stored: the log prints them for arrests, the parser drops them.
CREATE TABLE police_log_files (
  town_slug  text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  item_id    int  NOT NULL,              -- doc_catalog item (Document Center id)
  url        text NOT NULL,
  title      text NOT NULL,
  sha        text NOT NULL,
  parser     int  NOT NULL,              -- police.PARSER_VERSION that read it
  first_day  date,
  last_day   date,
  calls      int  NOT NULL,
  unmatched  int  NOT NULL DEFAULT 0,    -- lines that look like a call but didn't parse
  parsed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, item_id)
);

CREATE TABLE police_calls (
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  call_number  text NOT NULL,            -- "26-20052"; the same call in two uploads is one row
  occurred_at  timestamp NOT NULL,       -- local time as the log prints it
  reason       text NOT NULL,            -- call reason as printed
  category     text NOT NULL,            -- police.CATEGORIES
  outcome      text NOT NULL,            -- police.ACTIONS
  street       text,
  cross_street text,                     -- set when the log gives an intersection
  arrests      int  NOT NULL DEFAULT 0,  -- people listed as arrested on this call
  charges      text[] NOT NULL DEFAULT '{}',  -- police.CHARGE_GROUPS, one per charge
  item_id      int  NOT NULL,
  page         int  NOT NULL,
  PRIMARY KEY (town_slug, call_number)
);
CREATE INDEX police_calls_time ON police_calls (town_slug, occurred_at);
