-- Town Meeting article by article (docs/town-meeting-design.md). One row per Town Meeting, per warrant article, per
-- board recommendation (from each source that prints or says one), per outcome and per debate speaker.
-- Filled by worker/towndigest/town_meeting.py: warrants and Advisory reports by rules (by = 'rules'), the hand-kept
-- towns/<slug>/town_meetings.yaml (by = 'human'); transcripts later (Pass T, by = 'agent').
-- Replaces the hand-kept warrant_articles table with a view of the same shape, so /goals keeps working.

CREATE TABLE IF NOT EXISTS town_meetings (
  town_slug        text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  tm_key           text NOT NULL,                       -- atm-2026-04-11, stm-2026-10-17
  kind             text NOT NULL CHECK (kind IN ('annual', 'special')),
  title            text NOT NULL,
  meeting_date     date NOT NULL,                       -- first session
  session_dates    date[] NOT NULL DEFAULT '{}',        -- every night it met (Town Meeting board meetings on these dates)
  warrant_doc_id   bigint REFERENCES documents(id) ON DELETE SET NULL,
  advisory_doc_ids bigint[] NOT NULL DEFAULT '{}',
  minutes_doc_id   bigint REFERENCES documents(id) ON DELETE SET NULL,
  warrant_url      text,
  results_url      text,
  moderator        text,
  quorum           int,
  attendance       int,
  attendance_source text,
  notes            text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, tm_key)
);

CREATE TABLE IF NOT EXISTS tm_articles (
  town_slug         text NOT NULL,
  tm_key            text NOT NULL,
  num               int NOT NULL,
  title             text NOT NULL,
  title_by          text NOT NULL DEFAULT 'rules' CHECK (title_by IN ('rules', 'advisory_report', 'agent', 'human')),
  warrant_text      text,                               -- "To see if the Town will vote ..."
  warrant_summary   text,                               -- the warrant's printed "Summary:"
  warrant_doc_id    bigint REFERENCES documents(id) ON DELETE SET NULL,
  warrant_page      int,
  proposed_by       text,                               -- as printed, cleaned
  proposed_by_body  text,                               -- board slug when it is a known board
  petition          boolean NOT NULL DEFAULT false,     -- citizen petition
  kind              text NOT NULL DEFAULT 'other' CHECK (kind IN ('operating_budget', 'capital', 'cpa', 'borrowing',
                      'transfer', 'zoning_bylaw', 'general_bylaw', 'home_rule', 'acceptance', 'ballot_question',
                      'routine', 'citizen_petition', 'other')),
  amount_usd        numeric,
  funding           text CHECK (funding IN ('free_cash', 'tax_levy', 'borrowing', 'debt_exclusion', 'cpa',
                      'stabilization', 'enterprise', 'other')),
  vote_required     text NOT NULL DEFAULT 'majority' CHECK (vote_required IN ('majority', 'two_thirds', 'four_fifths', 'nine_tenths')),
  vote_required_why text,
  vote_required_by  text NOT NULL DEFAULT 'rules' CHECK (vote_required_by IN ('rules', 'agent', 'human')),
  topic_id          text,
  goal_ids          text[] NOT NULL DEFAULT '{}',
  consent           boolean NOT NULL DEFAULT false,
  by                text NOT NULL DEFAULT 'rules' CHECK (by IN ('rules', 'agent', 'human')),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, tm_key, num),
  FOREIGN KEY (town_slug, tm_key) REFERENCES town_meetings ON DELETE CASCADE
);

-- Many per article: each board, from each source. The page shows the latest source per board
-- (warrant < advisory_report < board_meeting < said_at_town_meeting) and the earlier ones as history.
CREATE TABLE IF NOT EXISTS tm_recommendations (
  id              bigserial PRIMARY KEY,
  town_slug       text NOT NULL,
  tm_key          text NOT NULL,
  num             int NOT NULL,
  body            text NOT NULL,                       -- board slug: select-board, advisory, cipc, school-committee, ...
  body_label      text,                                -- as printed ("Board of Selectmen")
  position        text NOT NULL CHECK (position IN ('support', 'not_support', 'no_position', 'at_town_meeting',
                    'deferred', 'other')),
  position_text   text,                                -- as printed ("Support; reserve pending review of motion")
  yes             int,
  no              int,
  abstain         int,
  as_of           date,
  source_kind     text NOT NULL CHECK (source_kind IN ('warrant', 'advisory_report', 'board_minutes', 'board_meeting',
                    'said_at_town_meeting', 'editor')),
  doc_id          bigint REFERENCES documents(id) ON DELETE CASCADE,
  page            int,
  meeting_id      int REFERENCES meetings(id) ON DELETE CASCADE,
  transcript_time text,
  quote           text,                                -- verbatim line it was read from
  reasons         jsonb NOT NULL DEFAULT '[]',         -- up to 3 quoted reasons (Advisory reports)
  by              text NOT NULL CHECK (by IN ('rules', 'agent', 'human')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (town_slug, tm_key, num) REFERENCES tm_articles ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS tm_recommendations_one
  ON tm_recommendations (town_slug, tm_key, num, body, source_kind, COALESCE(doc_id, 0), COALESCE(meeting_id, 0));

-- What the town decided. Several sources per article: the clerk's minutes (certified) win over the recording.
CREATE TABLE IF NOT EXISTS tm_outcomes (
  town_slug        text NOT NULL,
  tm_key           text NOT NULL,
  num              int NOT NULL,
  seq              int NOT NULL DEFAULT 1,             -- 2+ when taken up again (reconsidered, second session)
  source_kind      text NOT NULL CHECK (source_kind IN ('minutes', 'transcript', 'editor')),
  action           text NOT NULL CHECK (action IN ('passed', 'passed_amended', 'failed', 'postponed_indefinitely',
                     'tabled', 'referred', 'passed_over', 'withdrawn_motion', 'consent', 'unknown')),
  motion           text,
  motion_differs   boolean NOT NULL DEFAULT false,
  amendments       jsonb NOT NULL DEFAULT '[]',        -- [{what, moved_by, result, method, yes, no, time}]
  method           text CHECK (method IN ('voice', 'show_of_hands', 'standing_count', 'clicker', 'secret_ballot', 'unanimous')),
  yes              int,
  no               int,
  abstain          int,
  threshold        text CHECK (threshold IN ('majority', 'two_thirds', 'four_fifths', 'nine_tenths')),
  declared         text,                               -- the moderator's words, quoted
  certified        boolean NOT NULL DEFAULT false,
  doc_id           bigint REFERENCES documents(id) ON DELETE SET NULL,
  page             int,
  meeting_id       int REFERENCES meetings(id) ON DELETE SET NULL,
  transcript_start text,
  transcript_end   text,
  next_steps       jsonb NOT NULL DEFAULT '[]',        -- [{what, date}]: ballot question, AG review, debt exclusion
  note             text,
  by               text NOT NULL CHECK (by IN ('rules', 'agent', 'human')),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, tm_key, num, seq, source_kind),
  FOREIGN KEY (town_slug, tm_key, num) REFERENCES tm_articles ON DELETE CASCADE
);

-- Who spoke on an article (Pass T). Names are shown in Research mode only; Simple shows the role ("resident").
-- Never a house number: "Name, Pine Hill Road" at most.
CREATE TABLE IF NOT EXISTS tm_debate (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL,
  tm_key      text NOT NULL,
  num         int NOT NULL,
  seq         int NOT NULL,
  meeting_id  int REFERENCES meetings(id) ON DELETE CASCADE,
  time        text,                                    -- h:mm:ss in that session's recording
  speaker_ref text,                                    -- SPEAKER_07 in an enhanced transcript
  name        text,
  speaking_as text NOT NULL CHECK (speaking_as IN ('proponent', 'board', 'board_minority', 'staff', 'resident',
                'moderator', 'other')),
  as_body     text,                                    -- board slug when speaking_as is board / board_minority
  role        text,                                    -- from meta.speakers ("Advisory Committee member")
  stance      text NOT NULL CHECK (stance IN ('for', 'against', 'question', 'neutral', 'procedural')),
  point       text NOT NULL,
  quote       text,
  by          text NOT NULL DEFAULT 'agent' CHECK (by IN ('agent', 'human')),
  FOREIGN KEY (town_slug, tm_key, num) REFERENCES tm_articles ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS tm_debate_article ON tm_debate (town_slug, tm_key, num, seq);

-- The old hand-kept table, now a view of the same shape (web/src/lib/goals.ts reads it).
DROP TABLE IF EXISTS warrant_articles;
CREATE VIEW warrant_articles AS
WITH rec AS (
  SELECT DISTINCT ON (r.town_slug, r.tm_key, r.num, r.body) r.town_slug, r.tm_key, r.num, r.body,
         CASE r.position WHEN 'support' THEN 'Support' WHEN 'not_support' THEN 'Not Support'
                         WHEN 'at_town_meeting' THEN 'At Town Meeting' WHEN 'no_position' THEN 'No position'
                         WHEN 'deferred' THEN 'Deferred' ELSE COALESCE(r.position_text, 'Other') END
           || CASE WHEN r.yes IS NOT NULL THEN format(' (%s-%s-%s)', r.yes, r.no, COALESCE(r.abstain, 0)) ELSE '' END AS txt
    FROM tm_recommendations r
   ORDER BY r.town_slug, r.tm_key, r.num, r.body,
            array_position(ARRAY['warrant','advisory_report','board_minutes','board_meeting','said_at_town_meeting','editor'], r.source_kind) DESC,
            r.as_of DESC NULLS LAST
), outc AS (
  SELECT DISTINCT ON (o.town_slug, o.tm_key, o.num) o.*
    FROM tm_outcomes o
   ORDER BY o.town_slug, o.tm_key, o.num, o.certified DESC,
            array_position(ARRAY['transcript','editor','minutes'], o.source_kind) DESC, o.seq DESC
)
SELECT a.town_slug, a.tm_key AS meeting_key, t.title AS meeting_title, t.meeting_date, t.warrant_url, t.results_url,
       a.num, a.title, a.proposed_by,
       sb.txt AS sb_rec, adv.txt AS advisory_rec,
       CASE o.action WHEN 'passed' THEN 'passed' WHEN 'passed_amended' THEN 'passed' WHEN 'consent' THEN 'passed'
                     WHEN 'failed' THEN 'failed' WHEN 'withdrawn_motion' THEN 'withdrawn'
                     WHEN 'postponed_indefinitely' THEN 'postponed' WHEN 'tabled' THEN 'postponed'
                     WHEN 'passed_over' THEN 'postponed' WHEN 'referred' THEN 'postponed'
                     ELSE 'unknown' END AS result,
       o.note AS result_note, a.goal_ids
  FROM tm_articles a
  JOIN town_meetings t USING (town_slug, tm_key)
  LEFT JOIN rec sb  ON sb.town_slug = a.town_slug AND sb.tm_key = a.tm_key AND sb.num = a.num AND sb.body = 'select-board'
  LEFT JOIN rec adv ON adv.town_slug = a.town_slug AND adv.tm_key = a.tm_key AND adv.num = a.num AND adv.body = 'advisory'
  LEFT JOIN outc o  ON o.town_slug = a.town_slug AND o.tm_key = a.tm_key AND o.num = a.num;
