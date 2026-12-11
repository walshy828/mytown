-- The school district's monthly General Fund Expenditure Report, as printed in School Committee packets.
-- One report per district (entity) and month-end date: every account's budget, spending so far, money committed
-- (encumbered: contracts and the rest of the year's payroll) and what is left. Read from the packet's text by
-- adapters/school_expenditures.py; only reports whose lines add up to the printed Grand Total are stored.
CREATE TABLE expenditure_reports (
  id             bigserial PRIMARY KEY,
  town_slug      text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  entity         text NOT NULL,          -- southborough-k8 | regional (same keys as budget_lines)
  fiscal_year    int  NOT NULL,
  period_start   date,                   -- the report's "From Date" (start of the month it covers)
  as_of          date NOT NULL,          -- its "To Date"
  document_id    bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  first_page     int  NOT NULL,
  last_page      int  NOT NULL,
  lines          int  NOT NULL,
  gl_budget      numeric NOT NULL,       -- Grand Total columns
  period         numeric NOT NULL,
  ytd            numeric NOT NULL,
  balance        numeric NOT NULL,
  encumbered     numeric NOT NULL,
  budget_balance numeric NOT NULL,
  parser         int  NOT NULL,
  imported_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (town_slug, entity, as_of)
);

CREATE TABLE expenditure_lines (
  report_id      bigint NOT NULL REFERENCES expenditure_reports(id) ON DELETE CASCADE,
  account        text NOT NULL,
  page           int  NOT NULL,          -- packet page the line is printed on
  description    text NOT NULL,
  function_code  text NOT NULL,          -- DESE function (2305 teachers, 4220 maintenance, 9100 tuition, ...)
  function_name  text NOT NULL,
  location_code  text NOT NULL,
  location       text,                   -- school or office, from the school-budgets source's locations
  object_code    text NOT NULL,          -- 51xxx salaries, 53xxx contracted services, 54xxx supplies, ...
  program_code   text NOT NULL,          -- last segment: 0 regular education, 9 special education
  gl_budget      numeric NOT NULL,
  period         numeric NOT NULL,       -- spent in the month the report covers
  ytd            numeric NOT NULL,       -- spent this fiscal year so far
  balance        numeric NOT NULL,       -- budget minus spent
  encumbered     numeric NOT NULL,
  budget_balance numeric NOT NULL,       -- left after spending and commitments
  PRIMARY KEY (report_id, account)
);
CREATE INDEX expenditure_lines_location ON expenditure_lines (report_id, location);
