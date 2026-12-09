import "server-only";
import { q, TOWN } from "@/lib/db";
import { getTopicScores, type TopicScore } from "@/lib/priority";

/**
 * Site search (docs/search-design.md). The ranking lives in SQL (db/migrations/0019_search.sql) and is shared with the
 * MCP server's `search` tool: search_hits / search_counts for meetings and documents, search_topics for topics.
 */

export type SearchTab = "all" | "topics" | "meetings" | "documents";
export type SearchSort = "best" | "newest" | "oldest";

export type SearchParams = {
  q: string;
  tab: SearchTab;
  sort: SearchSort;
  page: number;
  doc: number | null;   // limit to one document ("more pages in this document")
};

export const PER_PAGE = 20;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : Array.isArray(v) ? v[0] : undefined);

export function parseSearch(sp: Record<string, string | string[] | undefined>): SearchParams {
  const tab = one(sp.tab);
  const sort = one(sp.sort);
  const doc = Number(one(sp.doc));
  return {
    q: (one(sp.q) ?? "").trim().slice(0, 200),
    tab: tab === "topics" || tab === "meetings" || tab === "documents" ? tab : "all",
    sort: sort === "newest" || sort === "oldest" ? sort : "best",
    page: Math.max(0, Math.floor(Number(one(sp.page)) || 0)),
    doc: Number.isInteger(doc) && doc > 0 ? doc : null,
  };
}

/** A /search URL with these parameters (defaults left out). */
export function searchHref(p: Partial<SearchParams> & { q: string }) {
  const u = new URLSearchParams({ q: p.q });
  if (p.tab && p.tab !== "all") u.set("tab", p.tab);
  if (p.sort && p.sort !== "best") u.set("sort", p.sort);
  if (p.doc) u.set("doc", String(p.doc));
  if (p.page) u.set("page", String(p.page));
  return `/search?${u}`;
}

const KINDS: Record<"meetings" | "documents", string[]> = { meetings: ["meeting"], documents: ["page", "card"] };

export type HitTopic = { topic_id: string; title: string };

export type SearchHit = {
  kind: "page" | "meeting" | "card";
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
    "SELECT kind, hits, items FROM search_counts($1, $2, NULL, NULL, NULL, NULL, $3)", [TOWN, p.q, p.doc]);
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
       FROM search_hits($1, $2, $3, NULL, NULL, NULL, NULL, $4, $5, $6, $7, $8)`,
    [TOWN, p.q, KINDS[kind], p.doc, p.sort, opts.perDoc ?? 3, limit, p.page * limit]);
  const hits: SearchHit[] = rows.map((r) => ({
    ...r,
    date: r.date ? (r.date instanceof Date ? r.date.toISOString() : String(r.date)).slice(0, 10) : null,
    doc_hits: Number(r.doc_hits), total: Number(r.total), topics: [],
  }));
  await attachTopics(hits);
  return { hits, total: hits[0]?.total ?? 0 };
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
