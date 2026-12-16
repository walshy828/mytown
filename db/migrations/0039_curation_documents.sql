-- Editor curation of the "What to read" shelf on topic pages: a whole document can be pinned (first on the shelf) or
-- hidden (off the shelf). target_key = the document id as text. Idempotent: the two CHECKs are dropped and re-added.
ALTER TABLE curations DROP CONSTRAINT IF EXISTS curations_target_kind_check;
ALTER TABLE curations ADD CONSTRAINT curations_target_kind_check
  CHECK (target_kind IN ('key_number', 'timeline', 'mention', 'document'));
ALTER TABLE curations DROP CONSTRAINT IF EXISTS curations_action_check;
ALTER TABLE curations ADD CONSTRAINT curations_action_check
  CHECK (action IN ('remove', 'hide', 'pin'));
