import "server-only";
import { q, TOWN } from "./db";

export type CatalogRow = {
  source: "documentcenter" | "archive"; item_id: number; url: string; title: string; file_ext: string | null;
  collection: string | null; status: "live" | "gone"; doc_type: string | null; board: string | null; year: number | null;
  keep: boolean | null; high_value: boolean | null; triage_by: string | null; first_seen: string; document_id: number | null;
};

export type CatalogFilter = { q?: string; type?: string; board?: string; year?: number; keep?: "yes" | "no" | "high"; gone?: boolean };

function where(f: CatalogFilter): { sql: string; args: unknown[] } {
  const args: unknown[] = [TOWN];
  const c = ["town_slug = $1", f.gone ? "status = 'gone'" : "status = 'live'"];
  const add = (sql: string, v: unknown) => { args.push(v); c.push(sql.replace("?", `$${args.length}`)); };
  if (f.q) add("title ILIKE ?", `%${f.q.replace(/[%_\\]/g, (m) => "\\" + m)}%`);
  if (f.type === "untriaged") c.push("doc_type IS NULL");
  else if (f.type) add("doc_type = ?", f.type);
  if (f.board) add("board = ?", f.board);
  if (f.year) add("year = ?", f.year);
  if (f.keep === "yes") c.push("keep");
  if (f.keep === "no") c.push("keep IS FALSE");
  if (f.keep === "high") c.push("high_value");
  return { sql: c.join(" AND "), args };
}

export async function getCatalog(f: CatalogFilter, limit: number, offset: number) {
  const w = where(f);
  return q<CatalogRow>(
    `SELECT source, item_id, url, title, file_ext, collection, status, doc_type, board, year, keep, high_value, triage_by,
            to_char(first_seen, 'YYYY-MM-DD') AS first_seen, document_id
       FROM doc_catalog WHERE ${w.sql}
      ORDER BY year DESC NULLS LAST, item_id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, w.args);
}

/** Counts for the filter sidebar, over the same filters except the facet's own. */
export async function getCatalogFacets(f: CatalogFilter) {
  const facet = async (col: "doc_type" | "board" | "year", without: CatalogFilter) => {
    const w = where(without);
    return q<{ value: string | null; n: number }>(
      `SELECT ${col}::text AS value, count(*)::int AS n FROM doc_catalog WHERE ${w.sql} GROUP BY 1 ORDER BY 2 DESC, 1`, w.args);
  };
  const [types, boards, years, totals] = await Promise.all([
    facet("doc_type", { ...f, type: undefined }),
    facet("board", { ...f, board: undefined }),
    facet("year", { ...f, year: undefined }),
    q<{ live: number; gone: number; keep: number; high: number; untriaged: number; archive: number; last_seen: string | null }>(
      `SELECT count(*) FILTER (WHERE status='live')::int AS live, count(*) FILTER (WHERE status='gone')::int AS gone,
              count(*) FILTER (WHERE status='live' AND keep)::int AS keep,
              count(*) FILTER (WHERE status='live' AND high_value)::int AS high,
              count(*) FILTER (WHERE status='live' AND doc_type IS NULL)::int AS untriaged,
              count(*) FILTER (WHERE status='live' AND source='archive')::int AS archive,
              to_char(max(last_checked), 'YYYY-MM-DD') AS last_seen
         FROM doc_catalog WHERE town_slug = $1`, [TOWN]),
  ]);
  return { types, boards, years, totals: totals[0] };
}

export type CatalogProgress = {
  stage: string | null; stage_at: string | null;
  next_id: number | null; floor: number | null; top: number | null;
  listed: number; gone: number; keep: number; high: number; untriaged: number;
  read: number; linked: number; skipped: number; errors: number; to_read: number;
  last_listed: string | null; last_read: string | null; last_activity: string | null;
  running: { id: number; started_at: string; sources: string[] }[];
};

/** Where the documents source is: listing cursor, sorting and reading counts, and any run in progress. */
export async function getCatalogProgress(): Promise<CatalogProgress> {
  const [state, counts, running] = await Promise.all([
    q<{ key: string; value: unknown; updated_at: string }>(
      `SELECT key, value, updated_at::text FROM source_state
        WHERE town_slug=$1 AND source_id='documents' AND key IN ('stage', 'backfill_next', 'backfill_floor')`, [TOWN]),
    q<Omit<CatalogProgress, "stage" | "stage_at" | "next_id" | "floor" | "running" | "last_activity">>(
      `SELECT max(item_id) FILTER (WHERE source='documentcenter')::int AS top,
              count(*) FILTER (WHERE status='live')::int AS listed, count(*) FILTER (WHERE status='gone')::int AS gone,
              count(*) FILTER (WHERE status='live' AND keep)::int AS keep,
              count(*) FILTER (WHERE status='live' AND high_value)::int AS high,
              count(*) FILTER (WHERE status='live' AND doc_type IS NULL)::int AS untriaged,
              count(*) FILTER (WHERE fetch_status='read')::int AS read, count(*) FILTER (WHERE fetch_status='linked')::int AS linked,
              count(*) FILTER (WHERE fetch_status='skipped')::int AS skipped, count(*) FILTER (WHERE fetch_status='error')::int AS errors,
              count(*) FILTER (WHERE status='live' AND keep AND document_id IS NULL
                                 AND (fetch_status IS NULL OR (fetch_status='error' AND fetch_tries < 3)))::int AS to_read,
              max(last_checked)::text AS last_listed, max(fetched_at)::text AS last_read
         FROM doc_catalog WHERE town_slug=$1`, [TOWN]),
    q<{ id: number; started_at: string; sources: string[] }>(
      `SELECT id, started_at::text, sources FROM runs
        WHERE town_slug=$1 AND status='running' AND started_at > now() - interval '12 hours' ORDER BY started_at`, [TOWN]),
  ]);
  const get = (k: string) => state.find((s) => s.key === k);
  const num = (k: string) => { const v = get(k)?.value; return typeof v === "number" ? v : null; };
  const c = counts[0];
  const times = [c.last_listed, c.last_read, ...state.map((s) => s.updated_at)].filter((t): t is string => !!t);
  return {
    ...c,
    stage: (get("stage")?.value as string | undefined) ?? null, stage_at: get("stage")?.updated_at ?? null,
    next_id: num("backfill_next"), floor: num("backfill_floor"),
    last_activity: times.length ? times.reduce((a, b) => (new Date(a) > new Date(b) ? a : b)) : null,
    running,
  };
}

export type CatalogActivity = {
  source: "documentcenter" | "archive"; item_id: number; url: string; title: string; status: "live" | "gone";
  doc_type: string | null; keep: boolean | null; high_value: boolean | null;
  fetch_status: string | null; fetch_note: string | null; document_id: number | null;
  event: "listed" | "rechecked" | "removed" | "read" | "linked" | "skipped" | "error"; at: string;
};

/** The catalog rows touched most recently, newest first: what the worker just listed, rechecked or read. */
export async function getCatalogActivity(limit = 20) {
  return q<CatalogActivity>(
    `WITH e AS (
       SELECT *, GREATEST(last_checked, COALESCE(fetched_at, '-infinity'), COALESCE(gone_since, '-infinity')) AS at_ts
         FROM doc_catalog WHERE town_slug = $1)
     SELECT source, item_id, url, title, status, doc_type, keep, high_value, fetch_status, fetch_note, document_id,
            CASE WHEN fetched_at IS NOT NULL AND fetched_at >= at_ts THEN fetch_status
                 WHEN status = 'gone' AND gone_since >= at_ts THEN 'removed'
                 WHEN first_seen >= last_checked - interval '1 second' THEN 'listed'
                 ELSE 'rechecked' END AS event,
            to_json(at_ts)#>>'{}' AS at
       FROM e ORDER BY at_ts DESC, item_id DESC LIMIT ${Number(limit)}`, [TOWN]);
}
