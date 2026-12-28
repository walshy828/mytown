-- A meeting can put several entries on a topic's timeline under one date, and an editor hides each on its own.
-- One live decision per target stays the rule; for a timeline entry the target includes its wording.
DROP INDEX IF EXISTS curations_live;
CREATE UNIQUE INDEX IF NOT EXISTS curations_live
  ON curations (town_slug, topic_id, target_kind, target_key,
                (CASE WHEN target_kind = 'timeline' THEN md5(coalesce(payload->>'entry', '')) ELSE '' END))
  WHERE revoked_at IS NULL;
