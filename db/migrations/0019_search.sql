-- Site search (docs/search-design.md, step 1).
--
-- Indexed text for meeting summaries and document cards, and the search queries themselves as SQL functions, so the
-- web app (web/src/lib/search.ts) and the MCP server (mcp_server.search) rank the same way:
--   search_matches(...)  every match, ranked, no snippets (internal)
--   search_counts(...)   matches and distinct items per kind, for the result tabs
--   search_hits(...)     one page of results with snippets, newest/oldest/best first
--   search_topics(...)   topics that match by name, by description, or through their evidence
-- Queries use web-search syntax: words, "exact phrase", or, -excluded.

-- Plain text of a meeting summary for search and snippets: summary, items, decisions, people, deadlines, detail.
CREATE OR REPLACE FUNCTION search_summary_text(s jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT concat_ws(' … ',
    s->>'summary',
    (SELECT string_agg(concat_ws(' ', i->>'title' || ':', i->>'summary', i->'decision'->>'outcome',
                                 i->'decision'->>'vote'), ' … ')
       FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s->'items') = 'array' THEN s->'items' ELSE '[]' END) i),
    s->>'detailed_summary',
    (SELECT string_agg(concat_ws(', ', p->>'name', p->>'role'), '; ')
       FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s->'people') = 'array' THEN s->'people' ELSE '[]' END) p),
    (SELECT string_agg(d->>'what', ' … ')
       FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s->'deadlines') = 'array' THEN s->'deadlines' ELSE '[]' END) d))
$$;

-- Every string value in a JSON document, in order (document cards, topic dossiers).
CREATE OR REPLACE FUNCTION search_json_text(j jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT string_agg(v #>> '{}', ' … ')
    FROM jsonb_path_query(coalesce(j, '{}'), 'strict $.**') v
   WHERE jsonb_typeof(v) = 'string'
$$;

ALTER TABLE meeting_summaries ADD COLUMN IF NOT EXISTS tsv tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', coalesce(summary->>'headline', '')), 'A') ||
  setweight(to_tsvector('english', coalesce(summary->>'summary', '')), 'B') ||
  setweight(to_tsvector('english', coalesce(search_summary_text(summary), '')), 'C')
) STORED;
CREATE INDEX IF NOT EXISTS meeting_summaries_tsv ON meeting_summaries USING gin (tsv);

ALTER TABLE document_cards ADD COLUMN IF NOT EXISTS tsv tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', coalesce(card->>'title', '') || ' ' || coalesce(card->>'headline', '')), 'A') ||
  setweight(to_tsvector('english', coalesce(card->>'summary', '')), 'B') ||
  setweight(to_tsvector('english', coalesce(search_json_text(card - 'title' - 'headline' - 'summary'), '')), 'C')
) STORED;
CREATE INDEX IF NOT EXISTS document_cards_tsv ON document_cards USING gin (tsv);

-- The date a document is about: its meeting, else when it was posted, else its catalog year.
CREATE OR REPLACE FUNCTION search_doc_date(meeting_date date, published timestamptz, modified date, year int) RETURNS date
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(meeting_date, published::date, modified, CASE WHEN year BETWEEN 1900 AND 2999 THEN make_date(year, 1, 1) END)
$$;

-- Recency weight for "best match": 1.0 today, 0.7 at a year, 0.55 at two; undated content counts as 0.6.
CREATE OR REPLACE FUNCTION search_recency(d date) RETURNS real
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN d IS NULL THEN 0.6
              ELSE (0.4 + 0.6 * power(0.5, greatest(0, current_date - d) / 365.0))::real END
$$;

DROP FUNCTION IF EXISTS search_hits(text, text, text[], text, date, date, text, bigint, text, int, int, int);
DROP FUNCTION IF EXISTS search_counts(text, text, text, date, date, text, bigint);
DROP FUNCTION IF EXISTS search_matches(text, text, text, date, date, text, bigint);

-- Every match, ranked (rank = text rank × kind weight × recency). kind: 'page' (a document page or transcript
-- passage), 'meeting' (an AI meeting summary), 'card' (an AI document card).
-- p_topic must already be resolved from an alias; p_document limits results to one document.
CREATE FUNCTION search_matches(p_town text, p_query text, p_board text DEFAULT NULL, p_from date DEFAULT NULL,
                               p_to date DEFAULT NULL, p_topic text DEFAULT NULL, p_document bigint DEFAULT NULL)
RETURNS TABLE (kind text, ref bigint, document_id bigint, meeting_id int, part int, page int, locator text, title text,
               date date, year_only boolean, board text, doc_type text, url text, text_rank real, rank real)
LANGUAGE sql STABLE AS $$
  WITH q AS (SELECT websearch_to_tsquery('english', p_query) AS q)
  SELECT 'page', c.id, c.document_id, d.meeting_id, NULL::int, c.page, c.locator, coalesce(d.title, cat.title),
         search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year),
         m.meeting_date IS NULL AND d.published_at IS NULL AND cat.modified_on IS NULL AND cat.year IS NOT NULL,
         coalesce(b.name, cat.board), coalesce(cat.doc_type, d.kind), d.url,
         ts_rank_cd(c.tsv, q.q, 32)::real,
         (ts_rank_cd(c.tsv, q.q, 32) * search_recency(search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year)))::real
    FROM q, doc_chunks c
    JOIN documents d ON d.id = c.document_id
    LEFT JOIN meetings m ON m.id = d.meeting_id
    LEFT JOIN boards b ON b.id = m.board_id
    LEFT JOIN doc_catalog cat ON cat.document_id = d.id
   WHERE c.town_slug = p_town AND c.tsv @@ q.q
     AND (p_document IS NULL OR c.document_id = p_document)
     AND (p_board IS NULL OR b.name ILIKE '%' || p_board || '%' OR cat.board ILIKE '%' || p_board || '%')
     AND (p_from IS NULL OR search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year) >= p_from)
     AND (p_to IS NULL OR search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year) <= p_to)
     AND (p_topic IS NULL OR EXISTS (SELECT 1 FROM topic_mentions x WHERE x.town_slug = p_town AND x.topic_id = p_topic
                                       AND x.status = 'accepted' AND (x.document_id = d.id OR x.meeting_id = d.meeting_id)))
  UNION ALL
  SELECT 'meeting', m.id, NULL, m.id, NULL, NULL, NULL, s.summary->>'headline', m.meeting_date, false, b.name,
         'meeting summary', NULL,
         ts_rank_cd(s.tsv, q.q, 32)::real,
         (ts_rank_cd(s.tsv, q.q, 32) * 1.5 * search_recency(m.meeting_date))::real
    FROM q, meeting_summaries s
    JOIN meetings m ON m.id = s.meeting_id
    JOIN boards b ON b.id = m.board_id
   WHERE s.town_slug = p_town AND s.tsv @@ q.q AND p_document IS NULL
     AND (p_board IS NULL OR b.name ILIKE '%' || p_board || '%')
     AND (p_from IS NULL OR m.meeting_date >= p_from)
     AND (p_to IS NULL OR m.meeting_date <= p_to)
     AND (p_topic IS NULL OR EXISTS (SELECT 1 FROM topic_mentions x WHERE x.town_slug = p_town AND x.topic_id = p_topic
                                       AND x.status = 'accepted' AND x.meeting_id = m.id))
  UNION ALL
  SELECT 'card', k.document_id * 1000 + k.part, k.document_id, d.meeting_id, k.part, k.page_from, NULL,
         coalesce(k.card->>'title', d.title, cat.title), x.dt,
         false, coalesce(b.name, cat.board), coalesce(k.card->>'doc_type', cat.doc_type), d.url,
         ts_rank_cd(k.tsv, q.q, 32)::real,
         (ts_rank_cd(k.tsv, q.q, 32) * 1.3 * search_recency(x.dt))::real
    FROM q, document_cards k
    JOIN documents d ON d.id = k.document_id
    LEFT JOIN meetings m ON m.id = d.meeting_id
    LEFT JOIN boards b ON b.id = m.board_id
    LEFT JOIN doc_catalog cat ON cat.document_id = d.id
    CROSS JOIN LATERAL (SELECT coalesce(CASE WHEN k.card->>'date' ~ '^\d{4}-\d{2}-\d{2}$' THEN (k.card->>'date')::date END,
                                        search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year)) AS dt) x
   WHERE k.town_slug = p_town AND k.tsv @@ q.q
     AND (p_document IS NULL OR k.document_id = p_document)
     AND (p_board IS NULL OR b.name ILIKE '%' || p_board || '%' OR cat.board ILIKE '%' || p_board || '%')
     AND (p_from IS NULL OR x.dt >= p_from)
     AND (p_to IS NULL OR x.dt <= p_to)
     AND (p_topic IS NULL OR EXISTS (SELECT 1 FROM topic_mentions t WHERE t.town_slug = p_town AND t.topic_id = p_topic
                                       AND t.status = 'accepted' AND t.document_id = k.document_id))
$$;

-- Matches per kind: hits (passages) and items (distinct documents, or meetings). An extra row, kind 'documents',
-- counts documents matched through a page or a card.
CREATE FUNCTION search_counts(p_town text, p_query text, p_board text DEFAULT NULL, p_from date DEFAULT NULL,
                              p_to date DEFAULT NULL, p_topic text DEFAULT NULL, p_document bigint DEFAULT NULL)
RETURNS TABLE (kind text, hits bigint, items bigint)
LANGUAGE sql STABLE AS $$
  WITH m AS MATERIALIZED (SELECT * FROM search_matches(p_town, p_query, p_board, p_from, p_to, p_topic, p_document))
  SELECT m.kind, count(*), count(DISTINCT coalesce(m.document_id, m.meeting_id)) FROM m GROUP BY m.kind
  UNION ALL
  SELECT 'documents', count(*), count(DISTINCT m.document_id) FROM m WHERE m.kind IN ('page', 'card')
$$;

-- One page of results with highlighted snippets.
--   p_kinds    NULL for all kinds, else e.g. '{page}' or '{meeting,card}'
--   p_sort     'best' (default), 'newest', 'oldest'
--   p_per_doc  most pages shown per document (0 = no limit); doc_hits says how many matched in all
--   total      matching rows after the per-document limit, for paging
CREATE FUNCTION search_hits(p_town text, p_query text, p_kinds text[] DEFAULT NULL, p_board text DEFAULT NULL,
                            p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_topic text DEFAULT NULL,
                            p_document bigint DEFAULT NULL, p_sort text DEFAULT 'best', p_per_doc int DEFAULT 3,
                            p_limit int DEFAULT 20, p_offset int DEFAULT 0)
RETURNS TABLE (kind text, ref bigint, document_id bigint, meeting_id int, part int, page int, locator text, title text,
               date date, year_only boolean, board text, doc_type text, url text, rank real, doc_hits bigint,
               total bigint, snippet text)
LANGUAGE sql STABLE AS $$
  WITH m AS (
    SELECT s.*, count(*) OVER (PARTITION BY s.kind, s.document_id) AS doc_hits,
           row_number() OVER (PARTITION BY s.kind, s.document_id ORDER BY s.rank DESC, s.page) AS nth
      FROM search_matches(p_town, p_query, p_board, p_from, p_to, p_topic, p_document) s
     WHERE p_kinds IS NULL OR s.kind = ANY(p_kinds)
  ), kept AS (
    SELECT * FROM m WHERE kind <> 'page' OR coalesce(p_per_doc, 0) <= 0 OR nth <= p_per_doc
  ), pg AS (
    SELECT kept.*, count(*) OVER () AS total FROM kept
     ORDER BY CASE WHEN p_sort = 'newest' THEN kept.date END DESC NULLS LAST,
              CASE WHEN p_sort = 'oldest' THEN kept.date END ASC NULLS LAST,
              kept.rank DESC, kept.ref
     LIMIT greatest(1, least(p_limit, 100)) OFFSET greatest(0, p_offset)
  )
  SELECT pg.kind, pg.ref, pg.document_id, pg.meeting_id, pg.part, pg.page, pg.locator, pg.title, pg.date, pg.year_only,
         pg.board, pg.doc_type, pg.url, pg.rank, pg.doc_hits, pg.total,
         ts_headline('english',
                     CASE pg.kind WHEN 'page' THEN c.text
                                  WHEN 'meeting' THEN search_summary_text(s.summary)
                                  ELSE concat_ws(' … ', k.card->>'summary', search_json_text(k.card - 'title' - 'headline' - 'summary')) END,
                     websearch_to_tsquery('english', p_query),
                     'StartSel=<mark>, StopSel=</mark>, MaxFragments=2, MaxWords=30, MinWords=12, FragmentDelimiter=" … "')
    FROM pg
    LEFT JOIN doc_chunks c ON pg.kind = 'page' AND c.id = pg.ref
    LEFT JOIN meeting_summaries s ON pg.kind = 'meeting' AND s.meeting_id = pg.meeting_id
    LEFT JOIN document_cards k ON pg.kind = 'card' AND k.document_id = pg.document_id AND k.part = pg.part
   ORDER BY CASE WHEN p_sort = 'newest' THEN pg.date END DESC NULLS LAST,
            CASE WHEN p_sort = 'oldest' THEN pg.date END ASC NULLS LAST,
            pg.rank DESC, pg.ref
$$;

DROP FUNCTION IF EXISTS search_topics(text, text);

-- Topics that match: by name (title, id, aliases, search terms), by description (brief, dossier), or through their
-- evidence (accepted mentions whose item, quote or cited page matches). score orders them; name matches come first,
-- then evidence, with the topic's latest priority score as a tie-breaker.
CREATE FUNCTION search_topics(p_town text, p_query text)
RETURNS TABLE (topic_id text, title text, name_match boolean, text_match boolean, evidence bigint, meetings bigint,
               documents bigint, priority_rank int, priority_score int, score real)
LANGUAGE sql STABLE AS $$
  WITH q AS (SELECT websearch_to_tsquery('english', p_query) AS q),
  t AS (
    SELECT t.topic_id, t.title,
           to_tsvector('english', concat_ws(' ', t.title, replace(t.topic_id, '-', ' '), array_to_string(t.search_terms, ' '),
                       (SELECT string_agg(replace(a.alias_id, '-', ' '), ' ') FROM topic_aliases a
                         WHERE a.town_slug = t.town_slug AND a.topic_id = t.topic_id))) AS name_tsv,
           setweight(to_tsvector('english', coalesce(t.brief, '')), 'B') ||
           setweight(to_tsvector('english', coalesce(search_json_text(t.data), '')), 'C') AS text_tsv
      FROM topics t
     WHERE t.town_slug = p_town AND NOT t.hidden
  ),
  hit_pages AS (
    SELECT DISTINCT c.document_id, c.page FROM q, doc_chunks c WHERE c.town_slug = p_town AND c.tsv @@ q.q
  ),
  ev AS (
    SELECT coalesce(al.topic_id, x.topic_id) AS topic_id, x.id, x.meeting_id, x.document_id
      FROM q, topic_mentions x
      LEFT JOIN topic_aliases al ON al.town_slug = x.town_slug AND al.alias_id = x.topic_id
      LEFT JOIN meeting_summaries s ON x.ref LIKE 'mi:%' AND s.meeting_id = x.meeting_id
     WHERE x.town_slug = p_town AND x.status = 'accepted'
       AND (to_tsvector('english', concat_ws(' ', x.title, x.quote)) @@ q.q
            OR (s.meeting_id IS NOT NULL AND split_part(x.ref, ':', 3) ~ '^\d+$'
                AND to_tsvector('english', coalesce(search_json_text(s.summary->'items'->(split_part(x.ref, ':', 3)::int)), '')) @@ q.q)
            OR (x.document_id IS NOT NULL AND EXISTS (SELECT 1 FROM hit_pages h WHERE h.document_id = x.document_id
                                                         AND (x.page IS NULL OR h.page = x.page))))
  ),
  e AS (
    SELECT ev.topic_id, count(*) AS n, count(DISTINCT ev.meeting_id) AS meetings, count(DISTINCT ev.document_id) AS documents
      FROM ev GROUP BY ev.topic_id
  ),
  latest AS (
    SELECT h.topic_id, h.rank, h.score FROM topic_score_history h
     WHERE h.town_slug = p_town AND h.day = (SELECT max(day) FROM topic_score_history WHERE town_slug = p_town)
  )
  SELECT t.topic_id, t.title, t.name_tsv @@ q.q, t.text_tsv @@ q.q,
         coalesce(e.n, 0), coalesce(e.meetings, 0), coalesce(e.documents, 0), l.rank, l.score,
         ((CASE WHEN t.name_tsv @@ q.q THEN 3 ELSE 0 END)
          + (CASE WHEN t.text_tsv @@ q.q THEN 0.5 + ts_rank_cd(t.text_tsv, q.q, 32) ELSE 0 END)
          + least(1.5, ln(1 + coalesce(e.n, 0)) / 2)
          + coalesce(l.score, 0) / 200.0)::real
    FROM q, t
    LEFT JOIN e ON e.topic_id = t.topic_id
    LEFT JOIN latest l ON l.topic_id = t.topic_id
   WHERE t.name_tsv @@ q.q OR t.text_tsv @@ q.q OR e.topic_id IS NOT NULL
   ORDER BY 10 DESC
$$;
