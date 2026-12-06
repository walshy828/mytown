-- Enrollment and staffing counts from the district budget books (for per-student costs and staffing).
CREATE TABLE school_stats (
  town_slug    text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  fiscal_year  int  NOT NULL,          -- school year ending in this year (2025-26 = 2026)
  kind         text NOT NULL,          -- enrollment | fte
  school       text NOT NULL,          -- Finn | Woodward | Neary | Trottier | Algonquin (Southborough) | Algonquin (all) | All K-8
  category     text NOT NULL DEFAULT '',   -- staff classification; '' for enrollment
  value        numeric NOT NULL,
  doc_url      text NOT NULL,
  imported_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, fiscal_year, kind, school, category)
);
