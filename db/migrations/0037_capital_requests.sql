-- Capital ledger: every capital item the records show, one row per item per stage per source page (a request in a
-- capital plan, a line in a warrant article, an Advisory deferral, a Town Meeting vote). Rows of the same need across
-- years share an item_key (set by a person or by the main model with a stated reason), so the /capital page can show
-- the deferred backlog and items that came back at a higher cost. Extracted by town-reader agents
-- (worker/towndigest/capital.py: --export / --validate / --import). Design: docs/blind-spots-design.md (C).
CREATE TABLE capital_requests (
  id            bigserial PRIMARY KEY,
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  fiscal_year   integer NOT NULL,          -- the fiscal year the money is for (FY27 = 2027)
  department    text NOT NULL,             -- DPW, Fire, Police, Facilities, Schools, Water, Library, Town-wide, ...
  item          text NOT NULL,             -- as the source names it
  amount        numeric,                   -- dollars at this stage, as printed (null when the source gives none)
  stage         text NOT NULL CHECK (stage IN ('planned', 'requested', 'recommended', 'warrant', 'voted',
                                               'not_funded', 'deferred', 'removed', 'reduced', 'reassigned')),
  funding       text,                      -- free cash, borrowing, water retained earnings, ambulance fund, CPA, ...
  article       text,                      -- 'Article 9, line F'
  tm_date       date,                      -- the Town Meeting it went to, when the source says
  asset_unit    text,                      -- unit number or name it replaces: 'Truck 77', 'Squad 24'
  asset_year    integer,                   -- model year of what it replaces, when printed
  note          text,                      -- one plain sentence from the source: why, condition, what changed
  quote         text NOT NULL,             -- verbatim from the cited page
  document_id   bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page          integer,                   -- null for documents without pages (transcripts)
  item_key      text,                      -- same need across years: 'dpw:grounds-dump-truck-77'
  item_key_by   text,                      -- human | model
  item_key_note text,                      -- why these rows are the same item (quoted unit numbers, wording)
  source        text NOT NULL DEFAULT 'agent',
  model         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX capital_requests_town_year ON capital_requests (town_slug, fiscal_year);
CREATE INDEX capital_requests_key ON capital_requests (town_slug, item_key);
CREATE INDEX capital_requests_doc ON capital_requests (document_id);
