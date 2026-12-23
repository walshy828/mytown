-- What a Town Meeting argument was about: the article itself, or a motion on it (an amendment, postponing, referring
-- back). "for" and "against" are about that motion.
ALTER TABLE tm_debate ADD COLUMN IF NOT EXISTS motion text NOT NULL DEFAULT 'article'
  CHECK (motion IN ('article', 'amendment', 'postpone', 'refer', 'other'));
