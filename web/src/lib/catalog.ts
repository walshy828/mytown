import "server-only";
import { q, TOWN } from "./db";

export type CatalogRow = {
  source: "documentcenter" | "archive"; item_id: number; url: string; title: string; file_ext: string | null;
  collection: string | null; status: "live" | "gone"; doc_type: string | null; board: string | null; year: number | null;
  keep: boolean | null; search_only: boolean; high_value: boolean | null; triage_by: string | null; first_seen: string; document_id: number | null;
  posted: string | null;       // the date the town's Document Center gives the file (modified_on), when listed
  downloaded: string | null;   // when we downloaded and read it
};

/** How the file list is ordered. "added" = first listed by the catalog (when it was ingested). */
export type CatalogOrder = "added" | "posted" | "downloaded" | "title" | "year";
export const ORDERS: { key: CatalogOrder; label: string; asc: string; desc: string }[] = [
  { key: "added", label: "Date added", asc: "oldest first", desc: "newest first" },
  { key: "posted", label: "Date posted", asc: "oldest first", desc: "newest first" },
  { key: "downloaded", label: "Date downloaded", asc: "oldest first", desc: "newest first" },
  { key: "title", label: "Title", asc: "A to Z", desc: "Z to A" },
  { key: "year", label: "Year", asc: "oldest first", desc: "newest first" },
];
const ORDER_SQL: Record<CatalogOrder, (d: string) => string> = {
  added: (d) => `first_seen ${d}, item_id ${d}`,
  posted: (d) => `modified_on ${d} NULLS LAST, first_seen ${d}`,
  downloaded: (d) => `fetched_at ${d} NULLS LAST, first_seen ${d}`,
  title: (d) => `lower(title) ${d}, item_id ${d}`,
  year: (d) => `year ${d} NULLS LAST, item_id ${d}`,
};
/** The direction each order starts in when the reader first picks it (title reads A to Z). */
export const defaultDir = (o: CatalogOrder): "asc" | "desc" => (o === "title" ? "asc" : "desc");

export type CatalogFilter = { q?: string; type?: string; board?: string; year?: number; keep?: "yes" | "no" | "high" | "search"; gone?: boolean;
  /** Only files first listed in the last N days. */ addedDays?: number;
  /** Only files we have downloaded and read (true) or not yet (false). */ read?: boolean };

function where(f: CatalogFilter): { sql: string; args: unknown[] } {
  const args: unknown[] = [TOWN];
  const c = ["town_slug = $1", f.gone ? "status = 'gone'" : "status = 'live'"];
  const add = (sql: string, v: unknown) => { args.push(v); c.push(sql.replace("?", `$${args.length}`)); };
  if (f.q) add("title ILIKE ?", `%${f.q.replace(/[%_\\]/g, (m) => "\\" + m)}%`);
  if (f.type === "untriaged") c.push("doc_type IS NULL");
  else if (f.type) add("doc_type = ?", f.type);
  if (f.board) add("board = ?", f.board);
  if (f.year) add("year = ?", f.year);
  if (f.keep === "yes") c.push("keep AND NOT search_only");
  if (f.keep === "search") c.push("search_only");
  if (f.keep === "no") c.push("keep IS FALSE");
  if (f.keep === "high") c.push("high_value");
  if (f.addedDays) add("first_seen >= now() - (? * interval '1 day')", f.addedDays);
  if (f.read === true) c.push("document_id IS NOT NULL");
  if (f.read === false) c.push("document_id IS NULL");
  return { sql: c.join(" AND "), args };
}

export async function getCatalog(f: CatalogFilter, limit: number, offset: number, order: CatalogOrder = "added", dir: "asc" | "desc" = "desc") {
  const w = where(f);
  return q<CatalogRow>(
    `SELECT source, item_id, url, title, file_ext, collection, status, doc_type, board, year, keep, search_only, high_value, triage_by,
            to_char(first_seen, 'YYYY-MM-DD') AS first_seen, document_id,
            to_char(modified_on, 'YYYY-MM-DD') AS posted, to_char(fetched_at, 'YYYY-MM-DD') AS downloaded
       FROM doc_catalog WHERE ${w.sql}
      ORDER BY ${ORDER_SQL[order](dir === "asc" ? "ASC" : "DESC")} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, w.args);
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
              count(*) FILTER (WHERE status='live' AND keep AND NOT search_only)::int AS keep,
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
  listed: number; gone: number; keep: number; high: number; untriaged: number; to_check: number;
  read: number; linked: number; skipped: number; errors: number; to_read: number; queued: number;
  last_listed: string | null; last_read: string | null; last_activity: string | null;
  running: { id: number; started_at: string; sources: string[] }[];
};

export type SortedTitle = { key: string; title: string; url: string; folder: string | null; doc_type: string | null; keep: boolean;
  search_only: boolean; note: string | null; triage_by: string; sorted: string; document_id: number | null };

/** Titles the API sorted that are worth a second look (worker ai/sort_titles.py `needs_look`), newest first. */
export async function getSortedToCheck(limit = 200): Promise<SortedTitle[]> {
  return q<SortedTitle>(
    `SELECT source || ':' || item_id AS key, title, url, coalesce(collection, folder_path) AS folder, doc_type, coalesce(keep, false) AS keep,
            search_only, triage_note AS note, triage_by, triaged_at::text AS sorted, document_id::int
       FROM doc_catalog WHERE town_slug=$1 AND sort_review AND status='live' ORDER BY triaged_at DESC, item_id DESC LIMIT ${Number(limit)}`, [TOWN]);
}

/** Where the documents source is: listing cursor, sorting and reading counts, and any run in progress. */
export async function getCatalogProgress(): Promise<CatalogProgress> {
  const [state, counts, running] = await Promise.all([
    q<{ key: string; value: unknown; updated_at: string }>(
      `SELECT key, value, to_json(updated_at)#>>'{}' AS updated_at FROM source_state
        WHERE town_slug=$1 AND source_id='documents' AND key IN ('stage', 'backfill_next', 'backfill_floor', 'activity')`, [TOWN]),
    q<Omit<CatalogProgress, "stage" | "stage_at" | "next_id" | "floor" | "running" | "last_activity">>(
      `SELECT max(item_id) FILTER (WHERE source='documentcenter')::int AS top,
              count(*) FILTER (WHERE status='live')::int AS listed, count(*) FILTER (WHERE status='gone')::int AS gone,
              count(*) FILTER (WHERE status='live' AND keep AND NOT search_only)::int AS keep,
              count(*) FILTER (WHERE status='live' AND high_value)::int AS high,
              count(*) FILTER (WHERE status='live' AND doc_type IS NULL)::int AS untriaged,
              count(*) FILTER (WHERE status='live' AND sort_review)::int AS to_check,
              count(*) FILTER (WHERE fetch_status='read')::int AS read, count(*) FILTER (WHERE fetch_status='linked')::int AS linked,
              count(*) FILTER (WHERE fetch_status='skipped')::int AS skipped, count(*) FILTER (WHERE fetch_status='error')::int AS errors,
              count(*) FILTER (WHERE fetch_status='queued')::int AS queued,
              count(*) FILTER (WHERE status='live' AND keep AND document_id IS NULL AND superseded_by IS NULL
                                 AND (fetch_status IS NULL OR (fetch_status='error' AND fetch_tries < 3)))::int AS to_read,
              max(last_checked)::text AS last_listed, max(fetched_at)::text AS last_read
         FROM doc_catalog WHERE town_slug=$1`, [TOWN]),
    q<{ id: number; started_at: string; sources: string[] }>(
      `SELECT id, started_at::text, sources FROM runs
        WHERE town_slug=$1 AND status='running' AND started_at > now() - interval '12 hours'
          -- catalog work only: a catalog run, or a collection run while it is on the catalog step
          AND (sources = ARRAY['documents'] OR progress->>'current' = 'documents') ORDER BY started_at`, [TOWN]),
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

export type OcrQueue = {
  queued: number; running: number; done_hour: number; failed: number; pages_hour: number;
  busy_seconds: number;   // how long, within the last hour, the workers have been reading
  workers: { name: string; heartbeat: string; page_threads: number | null; job_id: number | null; title: string | null;
             pages_done: number | null; pages_total: number | null; started_at: string | null }[];
};

/** The read queue (ocr_jobs) and the OCR workers alive in the last minute. */
export async function getOcrQueue(): Promise<OcrQueue> {
  const [counts, workers] = await Promise.all([
    q<Omit<OcrQueue, "workers">>(
      `SELECT count(*) FILTER (WHERE status='queued')::int AS queued, count(*) FILTER (WHERE status='running')::int AS running,
              count(*) FILTER (WHERE status='done' AND finished_at > now() - interval '1 hour')::int AS done_hour,
              count(*) FILTER (WHERE status='error')::int AS failed,
              coalesce(sum(pages_total) FILTER (WHERE status='done' AND finished_at > now() - interval '1 hour'), 0)::int AS pages_hour,
              coalesce(extract(epoch FROM now() - greatest(now() - interval '1 hour', min(started_at) FILTER (
                WHERE (status='done' AND finished_at > now() - interval '1 hour') OR status='running'))), 0)::int AS busy_seconds
         FROM ocr_jobs WHERE town_slug=$1`, [TOWN]),
    q<OcrQueue["workers"][number]>(
      `SELECT w.name, w.heartbeat::text, w.page_threads, w.job_id, j.title, j.pages_done, j.pages_total, j.started_at::text
         FROM ocr_workers w LEFT JOIN ocr_jobs j ON j.id = w.job_id AND j.status = 'running'
        WHERE w.heartbeat > now() - interval '1 minute' OR j.lease_until > now()
        ORDER BY w.name`, []),
  ]);
  return { ...counts[0], workers };
}

export type FeedCheck = { id: number | "archive"; result: string; title: string | null; step: string; at: string };
export type CatalogActivity = {
  step: string; info: Record<string, number | string | null>; updated_at: string | null;
  checks: (FeedCheck & { url: string | null; doc_type: string | null; keep: boolean | null; search_only: boolean; high_value: boolean | null })[];
};

/** What the documents source is doing now (source_state 'activity', saved with every request) and its last
 * requests, empty IDs included; listed files are joined to their catalog row for links and sorting. */
export async function getCatalogActivity(): Promise<CatalogActivity> {
  const [row] = await q<{ value: { step: string; info: CatalogActivity["info"]; checks: FeedCheck[] } | null; updated_at: string }>(
    `SELECT value, to_json(updated_at)#>>'{}' AS updated_at FROM source_state
      WHERE town_slug=$1 AND source_id='documents' AND key='activity'`, [TOWN]);
  const feed = row?.value ?? { step: "idle", info: {}, checks: [] };
  const ids = feed.checks.map((c) => c.id).filter((x): x is number => typeof x === "number");
  const rows = ids.length ? await q<{ item_id: number; url: string; doc_type: string | null; keep: boolean | null; search_only: boolean; high_value: boolean | null }>(
    `SELECT item_id, url, doc_type, keep, search_only, high_value FROM doc_catalog
      WHERE town_slug=$1 AND source='documentcenter' AND item_id = ANY($2::int[])`, [TOWN, ids]) : [];
  const by = new Map(rows.map((r) => [r.item_id, r]));
  return {
    step: feed.step, info: feed.info ?? {}, updated_at: row?.updated_at ?? null,
    checks: feed.checks.map((c) => {
      const r = typeof c.id === "number" ? by.get(c.id) : undefined;
      return { ...c, url: r?.url ?? null, doc_type: r?.doc_type ?? null, keep: r?.keep ?? null, search_only: r?.search_only ?? false, high_value: r?.high_value ?? null };
    }),
  };
}
