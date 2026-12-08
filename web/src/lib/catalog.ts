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
