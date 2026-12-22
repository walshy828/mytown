-- Site search listed a document once per catalog entry: the same file posted several times is several doc_catalog rows
-- that share one document_id, and search_matches joined them all. That repeated results and inflated counts, and took up
-- the "at most N pages per document" places. Join one entry per document instead. Safe to run again.

-- One catalog entry per stored document: the current copy (not superseded, still on the site), sorted before unsorted,
-- then the newest upload. `boards` and `doc_types` hold every entry's, so a filter still finds a file listed under two boards.
CREATE OR REPLACE VIEW doc_catalog_main AS
  SELECT DISTINCT ON (document_id) document_id, town_slug, source, item_id, title, doc_type, board, year, modified_on,
         array_agg(board) FILTER (WHERE board IS NOT NULL) OVER w AS boards,
         array_agg(doc_type) FILTER (WHERE doc_type IS NOT NULL) OVER w AS doc_types
    FROM doc_catalog
   WHERE document_id IS NOT NULL
  WINDOW w AS (PARTITION BY document_id)
   ORDER BY document_id, (superseded_by IS NOT NULL), (status <> 'live'), (doc_type IS NULL), item_id DESC, source;

-- As in 0020_section_search.sql, with doc_catalog_main in place of doc_catalog, and board and type filters on all its entries.
CREATE OR REPLACE FUNCTION search_matches(p_town text, p_query text, p_board text DEFAULT NULL, p_from date DEFAULT NULL,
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
    LEFT JOIN doc_catalog_main cat ON cat.document_id = d.id
   WHERE c.town_slug = p_town AND c.tsv @@ q.q
     AND (p_document IS NULL OR c.document_id = p_document)
     AND (p_board IS NULL OR b.slug = p_board OR p_board = ANY(cat.boards) OR b.name ILIKE '%' || p_board || '%')
     AND (p_doc_type IS NULL OR p_doc_type = ANY(coalesce(cat.doc_types, ARRAY[d.kind])))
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
    LEFT JOIN doc_catalog_main cat ON cat.document_id = d.id
    CROSS JOIN LATERAL (SELECT coalesce(CASE WHEN k.card->>'date' ~ '^\d{4}-\d{2}-\d{2}$' THEN (k.card->>'date')::date END,
                                        search_doc_date(m.meeting_date, d.published_at, cat.modified_on, cat.year)) AS dt) x
   WHERE k.town_slug = p_town AND k.tsv @@ q.q
     AND (p_document IS NULL OR k.document_id = p_document)
     AND (p_board IS NULL OR b.slug = p_board OR p_board = ANY(cat.boards) OR b.name ILIKE '%' || p_board || '%')
     AND (p_doc_type IS NULL OR p_doc_type = ANY(coalesce(cat.doc_types, ARRAY[d.kind])))
     AND (p_from IS NULL OR x.dt >= p_from)
     AND (p_to IS NULL OR x.dt <= p_to)
     -- A card counts when it covers a cited page (or the whole document is evidence).
     AND (p_topic IS NULL OR EXISTS (SELECT 1 FROM topic_mentions t WHERE t.town_slug = p_town AND t.status = 'accepted'
                                       AND t.topic_id IN (SELECT id FROM tp) AND t.document_id = k.document_id
                                       AND (t.page IS NULL OR k.page_from IS NULL
                                            OR t.page BETWEEN k.page_from AND coalesce(k.page_to, k.page_from))))
$$;
