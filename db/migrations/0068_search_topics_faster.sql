-- search_topics, same results in about 60% of the time: it used to unpack a meeting's whole summary again for every
-- topic mention in it. Matching items are now found once, and mentions are looked up in that list.
CREATE OR REPLACE FUNCTION search_topics(p_town text, p_query text)
 RETURNS TABLE(topic_id text, title text, name_match boolean, text_match boolean, evidence bigint, meetings bigint, documents bigint, priority_rank integer, priority_score integer, score real)
 LANGUAGE sql
 STABLE
AS $function$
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
  -- Each summary's items are unpacked once, not once per mention of it.
  items AS MATERIALIZED (
    SELECT s.meeting_id, x.ord - 1 AS idx FROM q, meeting_summaries s
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.summary->'items')='array' THEN s.summary->'items' ELSE '[]' END) WITH ORDINALITY x(it, ord)
     WHERE s.town_slug = p_town AND to_tsvector('english', coalesce(search_json_text(x.it), '')) @@ q.q
  ),
  ev AS (
    SELECT coalesce(al.topic_id, x.topic_id) AS topic_id, x.id, x.meeting_id, x.document_id
      FROM q, topic_mentions x
      LEFT JOIN topic_aliases al ON al.town_slug = x.town_slug AND al.alias_id = x.topic_id
     WHERE x.town_slug = p_town AND x.status = 'accepted'
       AND ((x.ref LIKE 'mi:%' AND split_part(x.ref, ':', 3) ~ '^\d+$'
                AND (x.meeting_id, split_part(x.ref, ':', 3)::bigint) IN (SELECT i.meeting_id, i.idx FROM items i))
            OR (x.document_id IS NOT NULL AND (x.document_id, x.page) IN (SELECT h.document_id, h.page FROM hit_pages h))
            OR (x.document_id IS NOT NULL AND x.page IS NULL AND x.document_id IN (SELECT h.document_id FROM hit_pages h))
            OR to_tsvector('english', concat_ws(' ', x.title, x.quote)) @@ q.q)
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
$function$;
