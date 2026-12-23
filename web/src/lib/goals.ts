import "server-only";
import { q, TOWN } from "./db";

/**
 * WITH parts shared by the goal queries. `g`: goals with search terms, and their query. `hit`: goal × document pairs, where
 * the terms are in the document's search passages (n of them) or in its title. News is left out,
 * and so are school newsletters, replaced transcripts and exact copies, which have no passages of their own.
 */
const HITS = `g AS MATERIALIZED (
       SELECT goal_id, websearch_to_tsquery('english', search) AS query FROM goals WHERE town_slug=$1 AND search IS NOT NULL
     ), titles AS MATERIALIZED (
       SELECT id, to_tsvector('english', coalesce(title,'')) AS tsv FROM documents WHERE town_slug=$1
     ), found AS (
       SELECT g.goal_id, c.document_id, 1 AS n FROM g JOIN doc_chunks c ON c.town_slug=$1 AND c.tsv @@ g.query
       UNION ALL
       SELECT g.goal_id, t.id, 0 FROM g JOIN titles t ON t.tsv @@ g.query
     ), hit AS MATERIALIZED (
       SELECT f.goal_id, f.document_id, sum(f.n)::int AS n
         FROM found f JOIN documents d ON d.id=f.document_id AND d.kind NOT IN ('news','town_post','school_post')
               AND NOT (d.meta ? 'superseded_by') AND NOT (d.meta ? 'copy_of')
               AND d.url NOT IN (SELECT source_url FROM goal_plans WHERE town_slug=$1 AND source_url IS NOT NULL)
        GROUP BY 1, 2
     )`;

export type GoalPlan = {
  plan_id: string; title: string; body: string | null; fiscal_year: number | null; source_url: string | null;
  note_as_of: string | null; members: string | null;
};

export type GoalSource = { board: string; date: string; what?: string; meeting_id: number | null };

export type Goal = {
  goal_id: string; plan_id: string; area: string; area_ord: number; ord: number; parent_id: string | null; title: string;
  sb_liaison: string | null; dept_liaison: string | null; comment: string | null; timeline: string | null;
  priority: "high" | "medium" | "low" | null;
  status: "not_started" | "on_track" | "at_risk" | "behind" | "done" | "deferred" | null;
  status_note: string | null; status_as_of: string | null;
  has_search: boolean; note: string | null; sources: GoalSource[];
  links: { label: string; href: string }[]; documents: { label: string; url: string }[];
};

export type GoalHit = {
  goal_id: string; doc_id: number; kind: string; title: string | null; url: string; meeting_id: number | null;
  meeting_date: string | null; board: string | null; snippet: string;
};

export type GoalCounts = { goal_id: string; docs: number; meetings: number; last_date: string | null };

export type GoalAiItem = { goal_id: string; meeting_id: number; meeting_date: string; board: string; title: string; summary: string };

export type WarrantArticle = {
  meeting_key: string; meeting_title: string; meeting_date: string; warrant_url: string | null; results_url: string | null;
  num: number; title: string; proposed_by: string | null; sb_rec: string | null; advisory_rec: string | null;
  result: "passed" | "failed" | "withdrawn" | "postponed" | "unknown"; result_note: string | null; goal_ids: string[];
};

export async function getGoalPlans() {
  return q<GoalPlan>(
    `SELECT plan_id, title, body, fiscal_year, source_url, to_char(note_as_of,'YYYY-MM-DD') AS note_as_of, members
       FROM goal_plans WHERE town_slug=$1 ORDER BY ord`,
    [TOWN],
  );
}

/** Goals in plan order, with each cited source matched to a collected meeting (board name or alias + date). */
export async function getGoals() {
  return q<Goal>(
    `SELECT g.goal_id, g.plan_id, g.area, g.area_ord, g.ord, g.parent_id, g.title, g.sb_liaison, g.dept_liaison, g.comment,
            g.timeline, g.priority, g.status, g.status_note, to_char(g.status_as_of,'YYYY-MM-DD') AS status_as_of,
            g.search IS NOT NULL AS has_search, g.note, g.links, g.documents,
            coalesce((SELECT json_agg(json_build_object('board', s->>'board', 'date', s->>'date', 'what', s->>'what',
                        'meeting_id', (SELECT m.id FROM meetings m JOIN boards b ON b.id=m.board_id
                                        WHERE m.town_slug=g.town_slug AND m.meeting_date=(s->>'date')::date
                                          AND (b.name=s->>'board' OR s->>'board' = ANY(b.aliases)) LIMIT 1))
                        ORDER BY s->>'date')
                      FROM jsonb_array_elements(g.sources) s), '[]') AS sources
       FROM goals g JOIN goal_plans p USING (town_slug, plan_id)
      WHERE g.town_slug=$1 ORDER BY p.ord, g.area_ord, g.ord`,
    [TOWN],
  );
}

/** How often each goal's search terms appear in collected documents (news and the goals PDF itself excluded). */
export async function getGoalCounts() {
  return q<GoalCounts>(
    `WITH ${HITS}
     SELECT h.goal_id, count(*)::int AS docs, count(DISTINCT d.meeting_id)::int AS meetings,
            to_char(max(m.meeting_date) FILTER (WHERE m.meeting_date <= current_date),'YYYY-MM-DD') AS last_date
       FROM hit h JOIN documents d ON d.id=h.document_id LEFT JOIN meetings m ON m.id=d.meeting_id
      GROUP BY h.goal_id`,
    [TOWN],
  );
}

/**
 * The best-matching documents per goal, newest meetings first among equals, with a short highlighted excerpt.
 * The excerpt comes from the document's best-matching passage.
 */
export async function getGoalHits(perGoal = 4) {
  return q<GoalHit>(
    `WITH ${HITS}, short AS (   -- scoring every passage is slow: only the documents with the most matching passages are scored
       SELECT * FROM (SELECT h.*, row_number() OVER (PARTITION BY goal_id ORDER BY n DESC, document_id DESC) AS pos FROM hit h WHERE n > 0) x WHERE pos <= 12
     ), scored AS (
       SELECT s.goal_id, s.document_id, sum(ts_rank_cd(c.tsv, g.query)) AS rank
         FROM short s JOIN g ON g.goal_id=s.goal_id JOIN doc_chunks c ON c.document_id=s.document_id AND c.tsv @@ g.query GROUP BY 1, 2
     ), ranked AS (
       SELECT g.goal_id, g.query, d.id AS doc_id, d.kind, d.title, d.url, d.meeting_id, m.meeting_date, b.name AS board,
              row_number() OVER (PARTITION BY g.goal_id ORDER BY h.rank DESC, m.meeting_date DESC NULLS LAST) AS rn
         FROM scored h JOIN g ON g.goal_id=h.goal_id JOIN documents d ON d.id=h.document_id
         LEFT JOIN meetings m ON m.id=d.meeting_id LEFT JOIN boards b ON b.id=m.board_id
     )
     SELECT r.goal_id, r.doc_id, r.kind, r.title, r.url, r.meeting_id, to_char(r.meeting_date,'YYYY-MM-DD') AS meeting_date, r.board,
            regexp_replace(ts_headline('english', p.text, r.query,
              'MaxFragments=2, MaxWords=28, MinWords=12, StartSel=<<, StopSel=>>, FragmentDelimiter=" … "'), '\\s+', ' ', 'g') AS snippet
       FROM ranked r CROSS JOIN LATERAL (SELECT c.text FROM doc_chunks c WHERE c.document_id=r.doc_id AND c.tsv @@ r.query
                                          ORDER BY ts_rank_cd(c.tsv, r.query) DESC, c.seq LIMIT 1) p
      WHERE r.rn <= $2
      ORDER BY r.goal_id, r.rn`,
    [TOWN, perGoal],
  );
}

/** Meeting-summary items the AI tagged with a goal id. */
export async function getGoalAiItems() {
  return q<GoalAiItem>(
    `SELECT gid AS goal_id, ms.meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, b.name AS board,
            it->>'title' AS title, it->>'summary' AS summary
       FROM meeting_summaries ms JOIN meetings m ON m.id=ms.meeting_id JOIN boards b ON b.id=m.board_id
       CROSS JOIN LATERAL jsonb_array_elements(ms.summary->'items') it
       CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(it->'goal_ids','[]')) gid
      WHERE ms.town_slug=$1 AND it->'editor_removed' IS NULL AND EXISTS (SELECT 1 FROM goals g WHERE g.town_slug=$1 AND g.goal_id=gid)
      ORDER BY m.meeting_date DESC`,
    [TOWN],
  );
}

export async function getWarrantArticles() {
  return q<WarrantArticle>(
    `SELECT meeting_key, meeting_title, to_char(meeting_date,'YYYY-MM-DD') AS meeting_date, warrant_url, results_url,
            num, title, proposed_by, sb_rec, advisory_rec, result, result_note, goal_ids
       FROM warrant_articles WHERE town_slug=$1 ORDER BY meeting_date DESC, num`,
    [TOWN],
  );
}

export type TownDoc = { id: number; title: string; url: string; source_id: string; pages: number | null; scanned: boolean; ocr: boolean; fetched_at: string };

/** PDFs collected from watched town pages (warrants, results, annual reports, agreements). */
export async function getTownDocs() {
  return q<TownDoc>(
    `SELECT id, title, url, source_id, (meta->>'pages')::int AS pages, coalesce((meta->>'scanned')::boolean, false) AS scanned,
            coalesce(meta->>'text_method' IN ('ocr','mixed'), false) AS ocr,
            to_char(fetched_at,'YYYY-MM-DD') AS fetched_at
       FROM documents WHERE town_slug=$1 AND kind='town_doc' ORDER BY fetched_at DESC, title`,
    [TOWN],
  );
}

export type GoalActivity = {
  goal_id: string; m30: number; m90: number; total: number; last_date: string | null;
  /** Distinct meetings mentioning the goal in each of the last 12 weeks, oldest first. */
  weeks: number[];
};

/**
 * Per-goal activity: distinct past meetings whose documents match the goal's search terms (news and the goals PDF
 * excluded), in the last 30 and 90 days and per week for the last 12 weeks.
 */
export async function getGoalActivity() {
  return q<GoalActivity>(
    `WITH ${HITS}, met AS (
       SELECT h.goal_id, m.id AS mid, m.meeting_date
         FROM hit h JOIN documents d ON d.id=h.document_id JOIN meetings m ON m.id=d.meeting_id AND m.meeting_date <= current_date
        GROUP BY h.goal_id, m.id, m.meeting_date
     )
     SELECT g.goal_id,
            count(*) FILTER (WHERE h.meeting_date > current_date-30)::int AS m30,
            count(*) FILTER (WHERE h.meeting_date > current_date-90)::int AS m90,
            count(h.mid)::int AS total,
            to_char(max(h.meeting_date),'YYYY-MM-DD') AS last_date,
            ARRAY(SELECT count(h2.mid)::int FROM generate_series(11,0,-1) w
                    LEFT JOIN met h2 ON h2.goal_id=g.goal_id AND h2.meeting_date > current_date-(w+1)*7 AND h2.meeting_date <= current_date-w*7
                   GROUP BY w ORDER BY w DESC) AS weeks
       FROM goals g LEFT JOIN met h ON h.goal_id=g.goal_id
      WHERE g.town_slug=$1
      GROUP BY g.goal_id`,
    [TOWN],
  );
}
