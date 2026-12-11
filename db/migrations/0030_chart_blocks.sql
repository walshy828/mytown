-- Build step 5 (docs/admin-curation-design.md §13): chart blocks drawn from rows an editor pastes.
-- chart: data {form: bars|compare|line, unit, series: [names], rows: [{label, values: [..]}]}; every value is printed on a cited page.
ALTER TABLE editor_content DROP CONSTRAINT IF EXISTS editor_content_kind_check;
ALTER TABLE editor_content ADD CONSTRAINT editor_content_kind_check
  CHECK (kind IN ('summary', 'note', 'key_number', 'timeline_event', 'slides', 'chart'));
