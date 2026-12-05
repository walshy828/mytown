-- Line-item budgets from the school districts' budget books (account level, by school and function).
-- One row per account, fiscal year and basis (actual spent / approved / recommended) from each book.
CREATE TABLE budget_lines (
  town_slug      text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  entity         text NOT NULL,        -- southborough-k8 | regional
  fiscal_year    int  NOT NULL,
  basis          text NOT NULL,        -- actual | approved | budget (the book's own year, as recommended)
  account        text NOT NULL,        -- full account code, e.g. 301.5.2305.11.108.120.0100.5.301.000.51100.0
  doc_url        text NOT NULL,
  description    text NOT NULL,
  function_code  text NOT NULL,        -- DESE function (1210 superintendent, 2305 teachers, ...)
  function_name  text NOT NULL,
  location_code  text,
  location       text,                 -- school or office, from the town config
  program_code   text,
  value          numeric NOT NULL,
  imported_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, entity, fiscal_year, basis, account, doc_url)
);
CREATE INDEX budget_lines_lookup ON budget_lines (town_slug, entity, fiscal_year);
