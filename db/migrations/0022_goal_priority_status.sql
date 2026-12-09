-- Hand-set judgment on each Select Board goal, from towns/<slug>/goals.yaml (never inferred by the app).
-- priority: high | medium | low. status: not_started | on_track | at_risk | behind | done | deferred.
ALTER TABLE goals ADD COLUMN IF NOT EXISTS priority text CHECK (priority IN ('high','medium','low'));
ALTER TABLE goals ADD COLUMN IF NOT EXISTS status text CHECK (status IN ('not_started','on_track','at_risk','behind','done','deferred'));
ALTER TABLE goals ADD COLUMN IF NOT EXISTS status_note text;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS status_as_of date;
