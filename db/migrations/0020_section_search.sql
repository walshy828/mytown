-- Site search, step 2 (docs/search-design.md §2.2): search inside each section.
--
-- search_matches / search_counts / search_hits gain p_doc_type (catalog type, e.g. 'minutes', 'report'; meetings are
-- left out when it is set) and match p_board on a board's slug as well as its name. p_topic is stricter: a meeting
-- counts only when the topic's own item matches; a page only when it is next to a cited page, or names the topic and
-- comes from a document or meeting the topic has evidence in; a card only when it covers a cited page. New:
--   search_items(...)   meeting-summary items (decisions, votes, money) that match, for the Decisions and Money pages
-- Safe to run again.

DROP FUNCTION IF EXISTS search_hits(text, text, text[], text, date, date, text, bigint, text, int, int, int);
DROP FUNCTION IF EXISTS search_counts(text, text, text, date, date, text, bigint);
DROP FUNCTION IF EXISTS search_matches(text, text, text, date, date, text, bigint);

DROP FUNCTION IF EXISTS search_hits(text, text, text[], text, date, date, text, bigint, text, int, int, int, text);
DROP FUNCTION IF EXISTS search_counts(text, text, text, date, date, text, bigint, text);
DROP FUNCTION IF EXISTS search_matches(text, text, text, date, date, text, bigint, text);

-- Every match, ranked (rank = text rank × kind weight × recency). kind: 'page' (a document page or transcript
-- passage), 'meeting' (an AI meeting summary), 'card' (an AI document card).
-- p_topic must already be resolved from an alias; p_document limits results to one document.
CREATE FUNCTION search_matches(p_town text, p_query text, p_board text DEFAULT NULL, p_from date DEFAULT NULL,
                               p_to date DEFAULT NULL, p_topic text DEFAULT NULL, p_document bigint DEFAULT NULL,
                               p_doc_type text DEFAULT NULL)
RETURNS TABLE (kind text, ref bigint, document_id bigint, meeting_id int, part int, page int, locator text, title text,
               date date, year_only boolean, board text, doc_type text, url text, text_rank real, rank real)
LANGUAGE sql STABLE AS $$
  WITH q AS (SELECT websearch_to_tsquery('english', p_query) AS q),
  -- With p_topic: the topic and every id merged into it, and a query for its search terms (NULL when it has none).
  tp AS (SELECT p_topic AS id WHERE p_topic IS NOT NULL
         UNION SELECT a.alias_id FROM topic_aliases a WHERE p_topic IS NOT NULL AND a.town_slug = p_town AND a.topic_id = p_topic),
  tq AS (SELECT websearch_to_tsquery('english', string_agg('"' || replace(x, '"', '') || '"', ' or ')) AS q
           FROM topics t, unnest(t.search_terms) x
          WHERE p_topic IS NOT NULL AND t.town_slug = p_town AND t.topic_id = p_topic)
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
     AND (p_board IS NULL OR b.slug = p_board OR cat.board = p_board OR b.name ILIKE '%' || p_board || '%')
     AND (p_doc_type IS NULL OR coalesce(cat.doc_type, d.kind) = p_doc_type)
     AND (p_from IS NULL OR search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year) >= p_from)
     AND (p_to IS NULL OR search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year) <= p_to)
     -- A page counts for a topic when it is (next to) a page cited as evidence, or the whole document is evidence, or it
     -- names the topic and comes from a document or meeting the topic has evidence in (a long packet or annual report
     -- covers many topics, so the rest of it doesn't count).
     AND (p_topic IS NULL
          OR EXISTS (SELECT 1 FROM topic_mentions x WHERE x.town_slug = p_town AND x.status = 'accepted'
                       AND x.topic_id IN (SELECT id FROM tp) AND x.document_id = d.id
                       AND (x.page IS NULL OR c.page IS NULL OR abs(x.page - c.page) <= 1))
          OR (EXISTS (SELECT 1 FROM topic_mentions x WHERE x.town_slug = p_town AND x.status = 'accepted'
                        AND x.topic_id IN (SELECT id FROM tp) AND (x.document_id = d.id OR x.meeting_id = d.meeting_id))
              AND coalesce(c.tsv @@ (SELECT tq.q FROM tq), true)))
  UNION ALL
  SELECT 'meeting', m.id, NULL, m.id, NULL, NULL, NULL, s.summary->>'headline', m.meeting_date, false, b.name,
         'meeting summary', NULL,
         ts_rank_cd(s.tsv, q.q, 32)::real,
         (ts_rank_cd(s.tsv, q.q, 32) * 1.5 * search_recency(m.meeting_date))::real
    FROM q, meeting_summaries s
    JOIN meetings m ON m.id = s.meeting_id
    JOIN boards b ON b.id = m.board_id
   WHERE s.town_slug = p_town AND s.tsv @@ q.q AND p_document IS NULL
     AND (p_board IS NULL OR b.slug = p_board OR b.name ILIKE '%' || p_board || '%')
     AND p_doc_type IS NULL
     AND (p_from IS NULL OR m.meeting_date >= p_from)
     AND (p_to IS NULL OR m.meeting_date <= p_to)
     -- A meeting counts for a topic when one of the topic's own items in its summary matches.
     AND (p_topic IS NULL
          OR EXISTS (SELECT 1 FROM topic_mentions x WHERE x.town_slug = p_town AND x.status = 'accepted'
                       AND x.topic_id IN (SELECT id FROM tp) AND x.meeting_id = m.id AND x.ref LIKE 'mi:%'
                       AND split_part(x.ref, ':', 3) ~ '^\d+$'
                       AND to_tsvector('english', coalesce(search_json_text(s.summary->'items'->(split_part(x.ref, ':', 3)::int)), '')) @@ q.q))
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
     AND (p_board IS NULL OR b.slug = p_board OR cat.board = p_board OR b.name ILIKE '%' || p_board || '%')
     AND (p_doc_type IS NULL OR coalesce(cat.doc_type, d.kind) = p_doc_type)
     AND (p_from IS NULL OR x.dt >= p_from)
     AND (p_to IS NULL OR x.dt <= p_to)
     -- A card counts when it covers a cited page (or the whole document is evidence).
     AND (p_topic IS NULL OR EXISTS (SELECT 1 FROM topic_mentions t WHERE t.town_slug = p_town AND t.status = 'accepted'
                                       AND t.topic_id IN (SELECT id FROM tp) AND t.document_id = k.document_id
                                       AND (t.page IS NULL OR k.page_from IS NULL
                                            OR t.page BETWEEN k.page_from AND coalesce(k.page_to, k.page_from))))
$$;

-- Matches per kind: hits (passages) and items (distinct documents, or meetings). An extra row, kind 'documents',
-- counts documents matched through a page or a card.
CREATE FUNCTION search_counts(p_town text, p_query text, p_board text DEFAULT NULL, p_from date DEFAULT NULL,
                              p_to date DEFAULT NULL, p_topic text DEFAULT NULL, p_document bigint DEFAULT NULL,
                              p_doc_type text DEFAULT NULL)
RETURNS TABLE (kind text, hits bigint, items bigint)
LANGUAGE sql STABLE AS $$
  WITH m AS MATERIALIZED (SELECT * FROM search_matches(p_town, p_query, p_board, p_from, p_to, p_topic, p_document, p_doc_type))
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
                            p_limit int DEFAULT 20, p_offset int DEFAULT 0, p_doc_type text DEFAULT NULL)
RETURNS TABLE (kind text, ref bigint, document_id bigint, meeting_id int, part int, page int, locator text, title text,
               date date, year_only boolean, board text, doc_type text, url text, rank real, doc_hits bigint,
               total bigint, snippet text)
LANGUAGE sql STABLE AS $$
  WITH m AS (
    SELECT s.*, count(*) OVER (PARTITION BY s.kind, s.document_id) AS doc_hits,
           row_number() OVER (PARTITION BY s.kind, s.document_id ORDER BY s.rank DESC, s.page) AS nth
      FROM search_matches(p_town, p_query, p_board, p_from, p_to, p_topic, p_document, p_doc_type) s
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


DROP FUNCTION IF EXISTS search_items(text, text, text, text, date, date, int, int);

-- Items from meeting summaries that match: p_filter 'decisions' (anything with a decision status other than none),
-- 'money' (dollar amounts, the money category, or a medium/high tax impact), or NULL for all. Newest first, the best
-- match first within a day. One row per item: meeting, its index in summary->'items', the item, and a snippet.
CREATE FUNCTION search_items(p_town text, p_query text, p_filter text DEFAULT NULL, p_board text DEFAULT NULL,
                             p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_limit int DEFAULT 50, p_offset int DEFAULT 0)
RETURNS TABLE (meeting_id int, idx int, meeting_date date, board text, priority smallint, item jsonb, rank real,
               total bigint, snippet text)
LANGUAGE sql STABLE AS $$
  WITH q AS (SELECT websearch_to_tsquery('english', p_query) AS q),
  m AS (
    SELECT s.meeting_id, (it.ord - 1)::int AS idx, mt.meeting_date, b.name AS board, b.priority, it.item,
           ts_rank_cd(v.tsv, q.q, 32)::real AS rank, v.txt
      FROM q, meeting_summaries s
      JOIN meetings mt ON mt.id = s.meeting_id
      JOIN boards b ON b.id = mt.board_id
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.summary->'items') = 'array' THEN s.summary->'items' ELSE '[]' END)
                 WITH ORDINALITY AS it(item, ord)
      CROSS JOIN LATERAL (SELECT concat_ws(' ', it.item->>'title' || ':', it.item->>'summary', it.item->'decision'->>'outcome',
                                           it.item->'decision'->>'vote', it.item->'decision'->>'next_step',
                                           (SELECT string_agg(a->>'label', '; ') FROM jsonb_array_elements(it.item->'amounts') a),
                                           it.item->'tax_impact'->>'note', it.item->>'topic') AS txt) t
      CROSS JOIN LATERAL (SELECT setweight(to_tsvector('english', coalesce(it.item->>'title', '')), 'A') ||
                                 to_tsvector('english', t.txt) AS tsv, t.txt) v
     WHERE s.town_slug = p_town AND s.tsv @@ q.q AND v.tsv @@ q.q
       AND (p_board IS NULL OR b.slug = p_board OR b.name ILIKE '%' || p_board || '%')
       AND (p_from IS NULL OR mt.meeting_date >= p_from)
       AND (p_to IS NULL OR mt.meeting_date <= p_to)
       AND (p_filter IS NULL
            OR (p_filter = 'decisions' AND coalesce(it.item->'decision'->>'status', 'none') <> 'none')
            OR (p_filter = 'money' AND (jsonb_array_length(coalesce(it.item->'amounts', '[]')) > 0
                                        OR it.item->>'category' = 'money'
                                        OR it.item->'tax_impact'->>'level' IN ('medium', 'high'))))
  ), pg AS (
    SELECT m.*, count(*) OVER () AS total FROM m
     ORDER BY m.meeting_date DESC, m.rank DESC, m.idx
     LIMIT greatest(1, least(p_limit, 200)) OFFSET greatest(0, p_offset)
  )
  SELECT pg.meeting_id, pg.idx, pg.meeting_date, pg.board, pg.priority, pg.item, pg.rank, pg.total,
         ts_headline('english', pg.txt, websearch_to_tsquery('english', p_query),
                     'StartSel=<mark>, StopSel=</mark>, MaxFragments=2, MaxWords=30, MinWords=12, FragmentDelimiter=" … "')
    FROM pg ORDER BY pg.meeting_date DESC, pg.rank DESC, pg.idx
$$;
