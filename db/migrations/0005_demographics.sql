-- Who lives in town: Census population, households, housing and income (calendar years, not fiscal years).
-- ACS figures are 5-year estimates labelled by their last year (2019-2023 = 2023); decennial counts use the census year.
CREATE TABLE demographics (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  year        int  NOT NULL,
  metric      text NOT NULL,        -- population, households, median-age, housing-units:single-family, ...
  value       numeric NOT NULL,
  unit        text NOT NULL,        -- count | usd | years | pct
  source      text NOT NULL,        -- census_acs5 | census_decennial
  source_url  text,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, year, metric, source)
);
