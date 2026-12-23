-- Titles the API sorted without being sure (enrich step `sort-titles`, worker/towndigest/ai/sort_titles.py) wait here for an
-- editor to look at: Admin -> Document catalog. Cleared by any later sorting of the row (a person, a rule, an agent).
ALTER TABLE doc_catalog ADD COLUMN IF NOT EXISTS sort_review boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS doc_catalog_sort_review ON doc_catalog (town_slug) WHERE sort_review;
