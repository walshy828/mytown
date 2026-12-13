-- Topic mentions found by the sweep carried the document catalog's department slug ('planning-board',
-- 'zoning-board-of-appeals', 'town-clerk') instead of the board's name, so one board showed as two. Store names:
-- the board's own when one matches (name, slug, alias, or the slug spelled out), else the slug in words.
-- Same rule as boards.board_name (worker) and boardLabelSql (web/src/lib/activity.ts).
UPDATE topic_mentions tm
   SET board = coalesce(
         (SELECT b.name FROM boards b
           WHERE b.town_slug=tm.town_slug AND (b.name=tm.board OR b.slug=tm.board OR tm.board = ANY(b.aliases)
                 OR lower(b.name) = replace(lower(tm.board), '-', ' '))
           ORDER BY (b.name=tm.board) DESC, b.configured DESC LIMIT 1),
         CASE WHEN tm.board ~ '^[a-z0-9-]+$' THEN initcap(replace(tm.board, '-', ' ')) ELSE tm.board END)
 WHERE tm.board IS NOT NULL AND tm.board <> '';
