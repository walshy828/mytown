-- Each topic area's icon (a Lucide icon name, e.g. "PiggyBank") and pale identity tint (a CSS color), from
-- towns/<slug>/topic_areas.yaml. Empty means the web app's defaults in web/src/lib/visual.ts. See docs/visual-language.md §3b.
ALTER TABLE topic_areas ADD COLUMN IF NOT EXISTS icon text;
ALTER TABLE topic_areas ADD COLUMN IF NOT EXISTS tint text;
