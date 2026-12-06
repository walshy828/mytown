-- Databank figures for other municipalities (the peer towns listed in the town file), for side-by-side comparison.
-- Same shape as fiscal_metrics but keyed by municipality, since it is not tied to one town's dashboard.
CREATE TABLE muni_metrics (
  municipality text NOT NULL,
  dor_code     int,
  fiscal_year  int  NOT NULL,
  metric       text NOT NULL,        -- "<report>:<column>", as in fiscal_metrics
  value        numeric NOT NULL,
  unit         text NOT NULL,
  source       text NOT NULL,        -- dls_databank:<report>
  imported_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (municipality, fiscal_year, metric, source)
);
