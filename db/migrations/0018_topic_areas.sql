-- Topic areas: a short list of broad groups ("Budgets and taxes", "Schools") that every topic belongs to, so readers
-- can browse 70+ topics by what they are about and see related matters together.
--
-- topics.area_id: the topic's home area (where it is listed first).
-- topics.also_area_ids: other areas it is also listed under (the Algonquin budget is under Budgets and Schools).
-- topics.parent_topic_id (0014): kept for real sub-projects (the Neary project inside elementary school buildings).
-- topics.grouping_by: 'proposed' when the area/parent came from the starter file or a rule, 'human' once confirmed or
--   edited in admin. Proposals never overwrite a human choice.
-- Starter areas and groupings: towns/<slug>/topic_areas.yaml, loaded with `towndigest topics areas --town X`.

CREATE TABLE IF NOT EXISTS topic_areas (
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  area_id     text NOT NULL,
  title       text NOT NULL,
  blurb       text,                                   -- one line for readers: what is in this area
  sort        int NOT NULL DEFAULT 100,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, area_id)
);

ALTER TABLE topics ADD COLUMN IF NOT EXISTS area_id text;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS also_area_ids text[] NOT NULL DEFAULT '{}';
ALTER TABLE topics ADD COLUMN IF NOT EXISTS grouping_by text;
ALTER TABLE topics DROP CONSTRAINT IF EXISTS topics_grouping_by_check;
ALTER TABLE topics ADD CONSTRAINT topics_grouping_by_check CHECK (grouping_by IS NULL OR grouping_by IN ('proposed', 'human'));
ALTER TABLE topics DROP CONSTRAINT IF EXISTS topics_area_fkey;
ALTER TABLE topics ADD CONSTRAINT topics_area_fkey FOREIGN KEY (town_slug, area_id)
  REFERENCES topic_areas(town_slug, area_id) ON UPDATE CASCADE ON DELETE SET NULL (area_id);
CREATE INDEX IF NOT EXISTS topics_area ON topics (town_slug, area_id);
