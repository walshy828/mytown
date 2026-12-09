-- Collection runs: live progress, a Stop button, and the options a custom run was started with.
--
-- progress: what the run is doing now and how each source went, written as the run goes (admin page):
--   {"current": "agendacenter", "detail": "Agenda 12 of 40: Select Board 10/29", "done": 3, "total": 19,
--    "sources": [{"id": "agendacenter", "status": "ok|error|notice|skipped|paused|stopped|running",
--                 "started_at": "...", "finished_at": "...", "new": 4, "errors": 0, "notices": 1, "note": "..."}]}
-- options: {"since": "2026-01-01", "until": "2026-03-31", "explicit_window": true, "label": "..."} for custom runs.
-- errors[] entries may carry "level": "notice" (worth knowing, nothing to fix: a file too large to read, a rate limit
-- the source waits out). Notices do not make a run partial.

ALTER TABLE runs ADD COLUMN IF NOT EXISTS progress jsonb NOT NULL DEFAULT '{}';
ALTER TABLE runs ADD COLUMN IF NOT EXISTS options jsonb NOT NULL DEFAULT '{}';
ALTER TABLE runs ADD COLUMN IF NOT EXISTS stop_requested boolean NOT NULL DEFAULT false;

ALTER TABLE runs DROP CONSTRAINT IF EXISTS runs_status_check;
ALTER TABLE runs ADD CONSTRAINT runs_status_check CHECK (status IN ('running', 'ok', 'partial', 'failed', 'stopped'));
