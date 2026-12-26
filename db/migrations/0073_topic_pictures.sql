-- Pictures that stand for a topic: a rendering, photo, plan or map (docs/topic-pictures-design.md).
-- Found ones wait as 'proposed' until an editor approves them; a declined one stays, so it isn't proposed again.
CREATE TABLE IF NOT EXISTS topic_pictures (
  id          bigserial PRIMARY KEY,
  town_slug   text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  topic_id    text NOT NULL,
  upload_id   bigint NOT NULL REFERENCES uploads(id),
  document_id bigint REFERENCES documents(id) ON DELETE SET NULL,
  page        integer,
  kind        text NOT NULL CHECK (kind IN ('rendering', 'photo', 'plan', 'map')),
  caption     text NOT NULL,
  alt         text NOT NULL,
  credit      text NOT NULL,
  is_lead     boolean NOT NULL DEFAULT false,
  position    integer NOT NULL DEFAULT 0,
  status      text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'declined')),
  proposed_by text NOT NULL,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (town_slug, topic_id) REFERENCES topics(town_slug, topic_id) ON UPDATE CASCADE ON DELETE CASCADE,
  UNIQUE (town_slug, topic_id, upload_id)
);
CREATE INDEX IF NOT EXISTS topic_pictures_status ON topic_pictures (town_slug, status, topic_id);
-- One lead picture per topic on the site.
CREATE UNIQUE INDEX IF NOT EXISTS topic_pictures_one_lead ON topic_pictures (town_slug, topic_id) WHERE is_lead AND status = 'approved';
