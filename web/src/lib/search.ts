import "server-only";
import { q, TOWN } from "@/lib/db";
import type { SummaryItem } from "@/lib/data";
import { getTopicAliases, getTopicScores, type TopicScore } from "@/lib/priority";

/**
 * Site search (docs/search-design.md). The ranking lives in SQL (db/migrations/0019_search.sql, 0020_section_search.sql)
 * and is shared with the MCP server's `search` tool: search_hits / search_counts for meetings and documents,
 * search_topics for topics, search_items for decisions and money.
 */

export type SearchTab = "all" | "pages" | "topics" | "meetings" | "documents";
export type SearchSort = "best" | "newest" | "oldest";

export type SearchParams = {
  q: string;
  tab: SearchTab;
  sort: SearchSort;
  page: number;
  doc: number | null;   // limit to one document ("more pages in this document")
  topic: string | null; // limit to one topic's meetings and documents ("search within this topic")
  // Section filters (the Meetings and Documents pages pass these; /search doesn't show them yet):
  board?: string | null;
  docType?: string | null;
  from?: string | null; // YYYY-MM-DD
  to?: string | null;
};

export const PER_PAGE = 20;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : Array.isArray(v) ? v[0] : undefined);

export function parseSearch(sp: Record<string, string | string[] | undefined>): SearchParams {
  const tab = one(sp.tab);
  const sort = one(sp.sort);
  const doc = Number(one(sp.doc));
  return {
    q: (one(sp.q) ?? "").trim().slice(0, 200),
    tab: tab === "pages" || tab === "topics" || tab === "meetings" || tab === "documents" ? tab : "all",
    sort: sort === "newest" || sort === "oldest" ? sort : "best",
    page: Math.max(0, Math.floor(Number(one(sp.page)) || 0)),
    doc: Number.isInteger(doc) && doc > 0 ? doc : null,
    topic: /^[a-z0-9-]{1,80}$/.test(one(sp.topic) ?? "") ? one(sp.topic)! : null,
  };
}

/** The search text from a section page's ?q=, or "" (trimmed, capped). */
export const sectionQuery = (sp: Record<string, string | string[] | undefined>) => (one(sp.q) ?? "").trim().slice(0, 200);

/** A topic id as the reader gave it, resolved through merges; null if there is no such topic. */
export async function resolveTopic(id: string | null) {
  if (!id) return null;
  const [aliases, scores] = await Promise.all([getTopicAliases(), getTopicScores()]);
  const tid = aliases.get(id) ?? id;
  return scores.find((t) => t.topic_id === tid) ?? null;
}

/** A /search URL with these parameters (defaults left out). */
export function searchHref(p: Partial<SearchParams> & { q: string }) {
  const u = new URLSearchParams({ q: p.q });
  if (p.tab && p.tab !== "all") u.set("tab", p.tab);
  if (p.sort && p.sort !== "best") u.set("sort", p.sort);
  if (p.doc) u.set("doc", String(p.doc));
  if (p.topic) u.set("topic", p.topic);
  if (p.page) u.set("page", String(p.page));
  return `/search?${u}`;
}

const KINDS: Record<"meetings" | "documents", string[]> = { meetings: ["meeting"], documents: ["page", "card"] };

export type HitTopic = { topic_id: string; title: string };

export type SearchHit = {
  kind: "page" | "meeting" | "card";
  /** A meeting hit's news headline (the meeting's title), when its summary has one. */
  headline?: string | null;
  ref: string;
  document_id: number | null;
  meeting_id: number | null;
  part: number | null;
  page: number | null;
  locator: string | null;
  title: string | null;
  date: string | null;
  year_only: boolean;
  board: string | null;
  doc_type: string | null;
  url: string | null;
  rank: number;
  doc_hits: number;
  total: number;
  snippet: string;
  topics: HitTopic[];
};

export type SearchCounts = { meetings: number; documents: number; pages: number };

export async function searchCounts(p: SearchParams): Promise<SearchCounts> {
  const rows = await q<{ kind: string; hits: string; items: string }>(
    `SELECT kind, hits, items FROM search_counts($1, $2, p_board => $3, p_from => $4::date, p_to => $5::date, p_topic => $6,
                                                 p_document => $7, p_doc_type => $8)`,
    [TOWN, p.q, p.board ?? null, p.from ?? null, p.to ?? null, p.topic, p.doc, p.docType ?? null]);
  const by = new Map(rows.map((r) => [r.kind, r]));
  return {
    meetings: Number(by.get("meeting")?.items ?? 0),
    documents: Number(by.get("documents")?.items ?? 0),   // matched through a page or an AI card
    pages: Number(by.get("page")?.hits ?? 0),
  };
}

/** One page of meeting or document results, with highlighted snippets and the topics each one feeds. */
export async function searchHits(p: SearchParams, kind: "meetings" | "documents", opts: { limit?: number; perDoc?: number } = {}) {
  const limit = opts.limit ?? PER_PAGE;
  const rows = await q<Omit<SearchHit, "topics" | "ref" | "date"> & { ref: string; date: Date | string | null; doc_hits: string; total: string }>(
    `SELECT kind, ref, document_id, meeting_id, part, page, locator, title, date, year_only, board, doc_type, url, rank,
            doc_hits, total, snippet
       FROM search_hits($1, $2, p_kinds => $3, p_board => $4, p_from => $5::date, p_to => $6::date, p_topic => $7,
                        p_document => $8, p_sort => $9, p_per_doc => $10, p_limit => $11, p_offset => $12, p_doc_type => $13)`,
    [TOWN, p.q, KINDS[kind], p.board ?? null, p.from ?? null, p.to ?? null, p.topic, p.doc, p.sort, opts.perDoc ?? 3, limit,
     p.page * limit, p.docType ?? null]);
  const hits: SearchHit[] = rows.map((r) => ({
    ...r,
    date: r.date ? (r.date instanceof Date ? r.date.toISOString() : String(r.date)).slice(0, 10) : null,
    doc_hits: Number(r.doc_hits), total: Number(r.total), topics: [],
  }));
  await attachTopics(hits);
  await attachHeadlines(hits);
  return { hits, total: hits[0]?.total ?? 0 };
}

/** A meeting hit's news headline, so the result is titled by what happened rather than "<Board> meeting". */
async function attachHeadlines(hits: SearchHit[]) {
  const ids = [...new Set(hits.filter((h) => h.kind === "meeting" && h.meeting_id).map((h) => h.meeting_id!))];
  if (!ids.length) return;
  const rows = await q<{ meeting_id: number; headline: string | null }>(
    `SELECT meeting_id, summary->>'news_headline' AS headline FROM meeting_summaries WHERE meeting_id = ANY($1::int[])`, [ids]);
  const by = new Map(rows.map((r) => [r.meeting_id, r.headline?.trim() || null]));
  for (const h of hits) if (h.kind === "meeting") h.headline = by.get(h.meeting_id!) ?? null;
}

/** Topics each hit is evidence for: a meeting's summary items; a document's cards and sweeps, same page first. */
async function attachTopics(hits: SearchHit[]) {
  const meetings = [...new Set(hits.filter((h) => h.kind === "meeting").map((h) => h.meeting_id!))];
  const docs = [...new Set(hits.filter((h) => h.document_id).map((h) => h.document_id!))];
  if (!meetings.length && !docs.length) return;
  const rows = await q<{ topic_id: string; title: string; meeting_id: number | null; document_id: string | null; page: number | null; n: string }>(
    `SELECT t.topic_id, t.title, x.meeting_id, x.document_id, x.page, count(*) AS n
       FROM topic_mentions x
       LEFT JOIN topic_aliases a ON a.town_slug = x.town_slug AND a.alias_id = x.topic_id
       JOIN topics t ON t.town_slug = x.town_slug AND t.topic_id = coalesce(a.topic_id, x.topic_id) AND NOT t.hidden
      WHERE x.town_slug = $1 AND x.status = 'accepted'
        AND ((x.source = 'meeting_item' AND x.meeting_id = ANY($2::int[])) OR x.document_id = ANY($3::bigint[]))
      GROUP BY 1, 2, 3, 4, 5`, [TOWN, meetings, docs]);
  for (const h of hits) {
    const mine = h.kind === "meeting"
      ? rows.filter((r) => r.meeting_id === h.meeting_id && r.document_id === null)
          .sort((a, b) => Number(b.n) - Number(a.n))
      : rows.filter((r) => r.document_id !== null && Number(r.document_id) === h.document_id)
          .sort((a, b) => Number(b.page === h.page) - Number(a.page === h.page) || Number(b.n) - Number(a.n));
    const seen = new Set<string>();
    for (const r of mine) {
      if (seen.has(r.topic_id)) continue;
      seen.add(r.topic_id);
      h.topics.push({ topic_id: r.topic_id, title: r.title });
      if (h.topics.length === 3) break;
    }
  }
}

export type TopicHit = {
  topic: TopicScore;
  name_match: boolean;
  text_match: boolean;  // its brief or written summary matches
  evidence: number;     // accepted mentions whose text or cited page matches
  meetings: number;
  documents: number;
  score: number;
};

/** Topics that match by name, by description, or through evidence that matches; best first. */
export async function searchTopics(query: string): Promise<TopicHit[]> {
  const [rows, scores] = await Promise.all([
    q<{ topic_id: string; name_match: boolean; text_match: boolean; evidence: string; meetings: string; documents: string; score: number }>(
      "SELECT topic_id, name_match, text_match, evidence, meetings, documents, score FROM search_topics($1, $2)", [TOWN, query]),
    getTopicScores(),
  ]);
  const byId = new Map(scores.map((t) => [t.topic_id, t]));
  return rows.flatMap((r) => {
    const topic = byId.get(r.topic_id);
    return topic ? [{ topic, name_match: r.name_match, text_match: r.text_match, evidence: Number(r.evidence), meetings: Number(r.meetings),
                      documents: Number(r.documents), score: r.score }] : [];
  });
}

/** A topic worth naming beside the best match: not one that only came up in passing once. */
export const strongTopic = (h: TopicHit) => h.name_match || h.text_match || h.evidence >= 3;

export async function documentTitle(id: number) {
  const r = await q<{ title: string | null }>(
    `SELECT coalesce(d.title, c.title) AS title FROM documents d LEFT JOIN doc_catalog c ON c.document_id = d.id
      WHERE d.id = $1 AND d.town_slug = $2`, [id, TOWN]);
  return r[0]?.title ?? null;
}

export type ItemHit = {
  meeting_id: number; idx: number; meeting_date: string; board: string; priority: number; item: SummaryItem;
  rank: number; snippet: string; topic_title: string | null;
};

/** Meeting-summary items that match: decisions and votes ("decisions"), or anything about money ("money"). Newest first. */
export async function searchItems(query: string, filter: "decisions" | "money" | null, opts: { limit?: number; offset?: number } = {}) {
  const [rows, aliases, scores] = await Promise.all([
    q<Omit<ItemHit, "meeting_date" | "topic_title"> & { meeting_date: Date | string; total: string }>(
      `SELECT meeting_id, idx, meeting_date, board, priority, item, rank, total, snippet
         FROM search_items($1, $2, p_filter => $3, p_limit => $4, p_offset => $5)`,
      [TOWN, query, filter, opts.limit ?? 50, opts.offset ?? 0]),
    getTopicAliases(), getTopicScores(),
  ]);
  const titles = new Map(scores.map((t) => [t.topic_id, t.title]));
  const hits: ItemHit[] = rows.map(({ total: _t, ...r }) => {
    const tid = aliases.get(r.item.topic_id) ?? r.item.topic_id;
    return { ...r, item: { ...r.item, topic_id: tid },
             meeting_date: (r.meeting_date instanceof Date ? r.meeting_date.toISOString() : String(r.meeting_date)).slice(0, 10),
             topic_title: titles.get(tid) ?? null };
  });
  return { hits, total: Number(rows[0]?.total ?? 0) };
}

export type BudgetLineHit = {
  entity: string; fiscal_year: number; basis: string; function_name: string; description: string; location: string | null;
  value: number; prev_value: number | null; doc_url: string;
};

/**
 * School budget lines (district budget books) whose account, function or location match: the newest year for each
 * district, one basis per year as on the Money page (approved, then budget, then actual), with last year beside it.
 */
export async function searchBudgetLines(query: string, limit = 25): Promise<BudgetLineHit[]> {
  const rows = await q<Omit<BudgetLineHit, "value" | "prev_value"> & { value: string; prev_value: string | null }>(
    `WITH pick AS (
       SELECT entity, fiscal_year,
              (array_agg(basis ORDER BY CASE basis WHEN 'approved' THEN 0 WHEN 'budget' THEN 1 ELSE 2 END))[1] AS basis
         FROM budget_lines WHERE town_slug = $1 GROUP BY entity, fiscal_year),
     newest AS (SELECT entity, max(fiscal_year) AS fy FROM pick GROUP BY entity),
     lines AS (
       SELECT l.entity, l.fiscal_year, l.basis, l.function_name, l.description, l.location, l.value, l.doc_url
         FROM budget_lines l JOIN pick p ON p.entity = l.entity AND p.fiscal_year = l.fiscal_year AND p.basis = l.basis
         JOIN newest n ON n.entity = l.entity AND l.fiscal_year IN (n.fy, n.fy - 1)
        WHERE l.town_slug = $1
          AND to_tsvector('english', concat_ws(' ', l.description, l.function_name, l.location)) @@ websearch_to_tsquery('english', $2)),
     cur AS (
       SELECT l.entity, l.fiscal_year, l.basis, l.function_name, l.description, l.location, sum(l.value) AS value, max(l.doc_url) AS doc_url
         FROM lines l JOIN newest n ON n.entity = l.entity AND l.fiscal_year = n.fy
        GROUP BY 1, 2, 3, 4, 5, 6)
     SELECT c.entity, c.fiscal_year, c.basis, c.function_name, c.description, c.location, c.value::text, c.doc_url,
            (SELECT sum(p.value) FROM lines p WHERE p.entity = c.entity AND p.fiscal_year = c.fiscal_year - 1
                AND p.function_name = c.function_name AND p.description = c.description
                AND p.location IS NOT DISTINCT FROM c.location)::text AS prev_value
       FROM cur c ORDER BY c.value DESC LIMIT $3`,
    [TOWN, query, limit]).catch(() => []);
  return rows.map((r) => ({ ...r, value: Number(r.value), prev_value: r.prev_value === null ? null : Number(r.prev_value) }));
}
