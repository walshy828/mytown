import "server-only";
import { q, TOWN } from "./db";
import { getTopicScores, type TopicScore, usdKey } from "./priority";

/** One dollar figure a topic's "biggest figure" could come from. key matches topics.usd_ignore. */
export type UsdFigure = { key: string; usd: number; label: string; href: string; external: boolean };

export type AdminTopic = {
  topic_id: string; title: string; status: "open" | "watching" | "closed"; origin: "discovered" | "admin";
  brief: string | null; search_terms: string[]; exclude_terms: string[]; parent_topic_id: string | null;
  boost: number; boost_reason: string | null; boost_until: string | null; boost_expired: boolean;
  featured: boolean; hidden: boolean; aliases: string[]; has_summary: boolean;
  area_id: string | null; also_area_ids: string[]; grouping_by: "proposed" | "human" | null;
  to_judge: number; swept_at: string | null; dossier_at: string | null;
  usd_ignore: string[]; figures: UsdFigure[];
  score: TopicScore | null;
};

/** Every topic, hidden ones too, with its ranking (when it has one). Ranked topics first, by rank. */
export async function getAdminTopics(): Promise<AdminTopic[]> {
  const [rows, scores, usd] = await Promise.all([
    q<Omit<AdminTopic, "score" | "figures">>(
      `SELECT t.topic_id, t.title, t.status, t.origin, t.brief, t.search_terms, t.exclude_terms, t.parent_topic_id,
              t.boost, t.boost_reason, to_char(t.boost_until,'YYYY-MM-DD') AS boost_until,
              coalesce(t.boost_until < current_date, false) AS boost_expired, t.featured, t.hidden,
              t.area_id, t.also_area_ids, t.grouping_by, t.usd_ignore,
              t.data <> '{}'::jsonb AS has_summary,
              (SELECT count(*)::int FROM topic_candidates k WHERE k.town_slug=t.town_slug AND k.topic_id=t.topic_id AND k.status='pending') AS to_judge,
              to_char(t.swept_at,'YYYY-MM-DD') AS swept_at, to_char(t.dossier_at,'YYYY-MM-DD') AS dossier_at,
              coalesce((SELECT array_agg(a.alias_id ORDER BY a.alias_id) FROM topic_aliases a
                         WHERE a.town_slug=t.town_slug AND a.topic_id=t.topic_id), '{}') AS aliases
         FROM topics t WHERE t.town_slug=$1 ORDER BY t.title`, [TOWN]),
    getTopicScores(),
    q<{ topic_id: string; meeting_id: number | null; document_id: number | null; usd: number; board: string; event_date: string; title: string | null; url: string | null }>(
      `SELECT m.topic_id, m.meeting_id, m.document_id, m.max_usd::float8 AS usd, coalesce(m.board,'') AS board,
              to_char(m.event_date,'YYYY-MM-DD') AS event_date, d.title, d.url
         FROM topic_mentions m LEFT JOIN documents d ON d.id=m.document_id
        WHERE m.town_slug=$1 AND m.status='accepted' AND m.max_usd > 0 AND m.event_date >= current_date - 400 ORDER BY m.max_usd DESC`, [TOWN]),
  ]);
  const byId = new Map(scores.map((s) => [s.topic_id, s]));
  const figures = new Map<string, UsdFigure[]>();
  const add = (topic: string, f: UsdFigure) => {
    const list = figures.get(topic) ?? [];
    if (f.key && !list.some((x) => x.key === f.key) && list.length < 8) figures.set(topic, [...list, f]);
  };
  for (const m of usd) {
    const key = usdKey(m);
    if (!key) continue;
    add(m.topic_id, m.document_id && m.url
      ? { key, usd: m.usd, label: m.title ?? "Document", href: m.url, external: true }
      : { key, usd: m.usd, label: `${m.board}, ${m.event_date}`, href: `/meetings/${m.meeting_id}`, external: false });
  }
  for (const s of scores) for (const k of s.data.key_numbers ?? [])
    if (k.unit === "usd") add(s.topic_id, { key: `key:${k.label}`, usd: k.value, label: k.label, href: `/topics/${s.topic_id}#key-numbers`, external: false });
  return rows
    .map((r) => ({ ...r, figures: (figures.get(r.topic_id) ?? []).sort((a, b) => b.usd - a.usd), score: byId.get(r.topic_id) ?? null }))
    .sort((a, b) => (a.score?.rank ?? 1e9) - (b.score?.rank ?? 1e9) || a.title.localeCompare(b.title));
}

export type ProjectProposal = {
  address: string; name: string | null; permits: string[]; boards: string[]; major: boolean;
  units: number | null; sqft: number | null; due: string | null; first: string | null; last: string | null;
  parent_topic_id: string | null; search_terms: string[];
  sources: { document_id: number; page: number | null; board: string; date: string | null; line: string }[];
};

export type Proposal = {
  id: number; kind: "new_topic" | "merge"; topic_id: string; target_id: string | null; title: string | null;
  payload: {
    mentions?: number; documents?: number; meetings?: number;
    /** Why it is recommended as a topic (worker topics.recommend), e.g. "4 meetings, 2 boards, over 63 days". */ why?: string | null;
    last?: string | null; suggested?: string | null; suggested_score?: number;
    /** From the development-project sweep (worker/towndigest/projects.py): an address before a land-use board. */
    project?: ProjectProposal;
    model?: { action: "merge" | "create" | "reject"; into: string | null; title: string | null; brief: string | null; reason: string; by: string };
  };
  proposed_by: string; created_at: string;
};

export async function getEvidenceCounts() {
  const [r] = await q<{ meeting_items: number; cards: number; sweeps: number; admin: number; to_judge: number; passages: number }>(
    `SELECT count(*) FILTER (WHERE source='meeting_item')::int AS meeting_items, count(*) FILTER (WHERE source='card')::int AS cards,
            count(*) FILTER (WHERE source='sweep')::int AS sweeps, count(*) FILTER (WHERE source='admin')::int AS admin,
            (SELECT count(*)::int FROM topic_candidates WHERE town_slug=$1 AND status='pending') AS to_judge,
            (SELECT count(*)::int FROM doc_chunks WHERE town_slug=$1) AS passages
       FROM topic_mentions WHERE town_slug=$1 AND status='accepted'`, [TOWN]);
  return r;
}

export type EnrichRun = { id: number; status: string; started_at: string; finished_at: string | null; steps: string[];
  counts: Record<string, number>; started_by: string | null };

/** The latest enrichment runs (worker/towndigest/enrich.py), newest first. */
export async function getEnrichRuns(limit = 3) {
  return q<EnrichRun>(
    `SELECT id, status, started_at::text, finished_at::text, sources AS steps, counts, options->>'started_by' AS started_by
       FROM runs WHERE town_slug=$1 AND trigger='enrich' ORDER BY started_at DESC LIMIT $2`, [TOWN, limit]);
}

// ---------------- review queue research ----------------

export type Freshness = "recent" | "quiet" | "stale" | "undated";

/** How recently something came up: within a year is recent, within three quiet, older stale. */
export function freshness(last: string | null | undefined): Freshness {
  if (!last) return "undated";
  const days = (Date.now() - new Date(`${last}T00:00:00`).getTime()) / 86_400_000;
  return days <= 365 ? "recent" : days <= 3 * 365 ? "quiet" : "stale";
}

export type QueueSort = "default" | "recent" | "stale" | "mentions";
export const QUEUE_SORTS: { v: QueueSort; label: string }[] = [
  { v: "default", label: "Suggested first" }, { v: "recent", label: "Latest activity first" },
  { v: "stale", label: "Stalest first" }, { v: "mentions", label: "Most mentions first" },
];

export type QueueItem = Proposal & { first: string | null; last: string | null; boards: string[] };

const QUEUE_ORDER: Record<QueueSort, string> = {
  default: "p.payload ? 'model' DESC, p.kind = 'merge' DESC, e.n DESC NULLS LAST, p.topic_id",
  recent: "e.last DESC NULLS LAST, e.n DESC NULLS LAST, p.topic_id",
  stale: "e.last ASC NULLS FIRST, p.topic_id",
  mentions: "e.n DESC NULLS LAST, e.last DESC NULLS LAST, p.topic_id",
};

/** The pending review queue with live first/last dates and the boards it came up at. */
export async function getQueue(limit = 40, sort: QueueSort = "default"): Promise<{ rows: QueueItem[]; total: number }> {
  const [rows, [{ n }]] = await Promise.all([
    q<QueueItem>(
      `SELECT p.id::int, p.kind, p.topic_id, p.target_id, p.title, p.payload, p.proposed_by,
              to_char(p.created_at,'YYYY-MM-DD') AS created_at,
              to_char(e.first,'YYYY-MM-DD') AS first, to_char(e.last,'YYYY-MM-DD') AS last, coalesce(e.boards,'{}') AS boards
         FROM topic_proposals p
         LEFT JOIN LATERAL (SELECT count(*)::int AS n, min(m.event_date) AS first, max(m.event_date) AS last,
                                   (array_agg(DISTINCT m.board) FILTER (WHERE m.board IS NOT NULL))[1:3] AS boards
                              FROM topic_mentions m WHERE m.town_slug=p.town_slug AND m.topic_id=p.topic_id AND m.status='accepted') e ON true
        WHERE p.town_slug=$1 AND p.status='pending'
        ORDER BY ${QUEUE_ORDER[sort] ?? QUEUE_ORDER.default} LIMIT $2`, [TOWN, limit]),
    q<{ n: number }>("SELECT count(*)::int AS n FROM topic_proposals WHERE town_slug=$1 AND status='pending'", [TOWN]),
  ]);
  return { rows, total: n };
}

export type ResearchMention = {
  ref: string; date: string | null; title: string | null; quote: string | null; board: string | null; page: number | null;
  document_id: number | null; doc_title: string | null; url: string | null; doc_type: string | null; headline: string | null;
};
export type RelatedTopic = {
  topic_id: string; title: string; brief: string | null; status: string; hidden: boolean; mentions: number;
  first: string | null; last: string | null; shared_docs: number; why: string[];
};
export type SearchHit = {
  kind: "meeting" | "document"; date: string | null; title: string; board: string | null; snippet: string;
  href: string; topic_id: string | null; topic_title: string | null;
};

/** Plain words for searching: the id with hyphens as spaces (shorter and steadier than the AI's titles). */
export const defaultQuery = (topicId: string) => topicId.replace(/-/g, " ");

/** Everything needed to decide one review-queue item: its evidence, the topics it might belong to, and where else
 *  its words come up (newest first), so an item that only lives in old reports is easy to tell from a live one. */
export async function getProposalResearch(id: number, query: string | null, sort: QueueSort = "default") {
  const [p] = await q<Proposal & { status: string }>(
    `SELECT id::int, kind, topic_id, target_id, title, payload, proposed_by, status, to_char(created_at,'YYYY-MM-DD') AS created_at
       FROM topic_proposals WHERE town_slug=$1 AND id=$2`, [TOWN, id]);
  if (!p) return null;
  const terms = (query ?? "").trim() || defaultQuery(p.topic_id);
  const candidates = [...new Set([p.target_id, p.payload.suggested, p.payload.model?.into].filter((x): x is string => !!x))];

  const [mentions, related, meetingHits, docHits, [nav]] = await Promise.all([
    q<ResearchMention>(
      `SELECT m.ref, to_char(m.event_date,'YYYY-MM-DD') AS date, m.title, m.quote, m.board, m.page, m.document_id::int,
              d.title AS doc_title, d.url, c.doc_type, k.card->>'headline' AS headline
         FROM topic_mentions m
         LEFT JOIN documents d ON d.id=m.document_id
         LEFT JOIN doc_catalog_main c ON c.document_id=m.document_id
         LEFT JOIN document_cards k ON k.document_id=m.document_id AND m.source='card'
                                    AND k.part = nullif(split_part(m.ref,':',3),'')::int
        WHERE m.town_slug=$1 AND m.status='accepted' AND (m.topic_id=$2
              -- items filed elsewhere that the filing check counts under this id
              OR (m.source='meeting_item' AND EXISTS (SELECT 1 FROM filing_checks f WHERE f.town_slug=m.town_slug AND f.meeting_id=m.meeting_id
                    AND f.title=m.title AND f.from_topic=m.topic_id AND f.verdict='matter' AND f.to_id=$2 AND NOT f.dismissed)))
        ORDER BY m.event_date DESC NULLS LAST, m.ref`, [TOWN, p.topic_id]),
    // Topics with evidence in the same documents, plus the suggested ones, with their own first/last dates.
    q<RelatedTopic>(
      `WITH mine AS (SELECT DISTINCT document_id, page FROM topic_mentions
                      WHERE town_slug=$1 AND topic_id=$2 AND status='accepted' AND document_id IS NOT NULL),
            -- Same document and the same page (or the next one): a whole annual report shares a document with everything.
            shared AS (SELECT m.topic_id, count(DISTINCT m.document_id)::int AS n FROM topic_mentions m
                         JOIN mine ON mine.document_id=m.document_id AND (mine.page IS NULL OR m.page IS NULL OR abs(mine.page - m.page) <= 1)
                        WHERE m.town_slug=$1 AND m.topic_id <> $2 AND m.status='accepted' GROUP BY 1),
            pick AS (SELECT t.topic_id, coalesce(s.n,0) AS shared_docs FROM topics t LEFT JOIN shared s USING (topic_id)
                      WHERE t.town_slug=$1 AND (t.topic_id = ANY($3) OR s.n IS NOT NULL)
                      ORDER BY (t.topic_id = ANY($3)) DESC, s.n DESC NULLS LAST LIMIT 8)
       SELECT t.topic_id, t.title, t.brief, t.status, t.hidden, pick.shared_docs,
              (SELECT count(*)::int FROM topic_mentions x WHERE x.town_slug=$1 AND x.topic_id=t.topic_id AND x.status='accepted') AS mentions,
              (SELECT to_char(min(event_date),'YYYY-MM-DD') FROM topic_mentions x WHERE x.town_slug=$1 AND x.topic_id=t.topic_id AND x.status='accepted') AS first,
              (SELECT to_char(max(event_date),'YYYY-MM-DD') FROM topic_mentions x WHERE x.town_slug=$1 AND x.topic_id=t.topic_id AND x.status='accepted') AS last,
              '{}'::text[] AS why
         FROM pick JOIN topics t ON t.town_slug=$1 AND t.topic_id=pick.topic_id
        ORDER BY (t.topic_id = ANY($3)) DESC, pick.shared_docs DESC, t.title`, [TOWN, p.topic_id, candidates]),
    // Meeting summary items that use these words, and which topic each was filed under.
    q<SearchHit>(
      `SELECT 'meeting' AS kind, to_char(mt.meeting_date,'YYYY-MM-DD') AS date, coalesce(it->>'title', it->>'topic') AS title,
              b.name AS board, left(coalesce(it->>'summary',''), 280) AS snippet, '/meetings/' || mt.id AS href,
              tm.topic_id, tp.title AS topic_title
         FROM meeting_summaries s JOIN meetings mt ON mt.id=s.meeting_id JOIN boards b ON b.id=mt.board_id
         CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, i)
         LEFT JOIN topic_mentions tm ON tm.town_slug=s.town_slug AND tm.ref = 'mi:' || s.meeting_id || ':' || (x.i - 1)
         LEFT JOIN topics tp ON tp.town_slug=s.town_slug AND tp.topic_id=tm.topic_id
        WHERE s.town_slug=$1 AND it->'editor_removed' IS NULL
          AND to_tsvector('english', coalesce(it->>'title','') || ' ' || coalesce(it->>'topic','') || ' ' || coalesce(it->>'summary',''))
              @@ websearch_to_tsquery('english', $2)
        ORDER BY mt.meeting_date DESC LIMIT 15`, [TOWN, terms]),
    // Best-matching passage per document (pages link straight into the PDF), newest document first.
    q<SearchHit>(
      `WITH qry AS (SELECT websearch_to_tsquery('english', $2) AS qq),
            hits AS (SELECT DISTINCT ON (k.document_id) k.document_id, k.page, k.text, ts_rank_cd(k.tsv, qry.qq) AS r
                       FROM doc_chunks k, qry WHERE k.town_slug=$1 AND k.tsv @@ qry.qq
                      ORDER BY k.document_id, ts_rank_cd(k.tsv, qry.qq) DESC LIMIT 400)
       SELECT 'document' AS kind,
              to_char(coalesce(mt.meeting_date, d.published_at::date, least(make_date(c.year,7,1), current_date)),'YYYY-MM-DD') AS date,
              coalesce(d.title, 'Document ' || d.id) AS title, coalesce(c.board, b.name) AS board,
              ts_headline('english', h.text, qry.qq, 'MaxWords=40, MinWords=15, MaxFragments=1, StartSel=«, StopSel=»') AS snippet,
              d.url || coalesce('#page=' || h.page, '') AS href, f.topic_id, f.topic_title
         FROM hits h CROSS JOIN qry JOIN documents d ON d.id=h.document_id
         -- The topic this page is already evidence for, if any (most mentions wins).
         LEFT JOIN LATERAL (SELECT tm.topic_id, tp.title AS topic_title FROM topic_mentions tm
                              JOIN topics tp ON tp.town_slug=tm.town_slug AND tp.topic_id=tm.topic_id
                             WHERE tm.town_slug=$1 AND tm.document_id=h.document_id AND tm.status='accepted'
                               AND (h.page IS NULL OR tm.page IS NULL OR abs(tm.page - h.page) <= 1)
                             GROUP BY 1,2 ORDER BY count(*) DESC LIMIT 1) f ON true
         LEFT JOIN doc_catalog_main c ON c.document_id=d.id
         LEFT JOIN meetings mt ON mt.id=d.meeting_id LEFT JOIN boards b ON b.id=mt.board_id
        ORDER BY coalesce(mt.meeting_date, d.published_at::date, least(make_date(c.year,7,1), current_date)) DESC NULLS LAST LIMIT 15`, [TOWN, terms]),
    // Neighbours in the queue's current sort order, for Previous / Next.
    q<{ prev: number | null; next: number | null; pos: number; total: number }>(
      `WITH o AS (SELECT p.id::int, row_number() OVER (ORDER BY ${QUEUE_ORDER[sort] ?? QUEUE_ORDER.default}) AS rn
                    FROM topic_proposals p
                    LEFT JOIN LATERAL (SELECT count(*)::int AS n, max(m.event_date) AS last FROM topic_mentions m
                                        WHERE m.town_slug=p.town_slug AND m.topic_id=p.topic_id AND m.status='accepted') e ON true
                   WHERE p.town_slug=$1 AND (p.status='pending' OR p.id=$2))
       SELECT (SELECT id FROM o WHERE rn = me.rn - 1) AS prev, (SELECT id FROM o WHERE rn = me.rn + 1) AS next,
              me.rn::int AS pos, (SELECT count(*)::int FROM o) AS total
         FROM o me WHERE me.id=$2`, [TOWN, id]),
  ]);

  for (const r of related) {
    if (r.topic_id === p.payload.model?.into) r.why.push("AI recommends");
    if (r.topic_id === p.payload.suggested) r.why.push(`name looks ${Math.round(100 * (p.payload.suggested_score ?? 0))}% alike`);
    if (r.shared_docs) r.why.push(`on the same pages in ${r.shared_docs} document${r.shared_docs === 1 ? "" : "s"}`);
  }
  // Meeting items and document pages already filed under a topic say where this belongs; count which topics they went to.
  const filedUnder = new Map<string, { title: string; n: number }>();
  for (const h of [...meetingHits, ...docHits]) if (h.topic_id) {
    const f = filedUnder.get(h.topic_id) ?? { title: h.topic_title ?? h.topic_id, n: 0 };
    f.n++; filedUnder.set(h.topic_id, f);
  }
  const dates = mentions.map((m) => m.date).filter((d): d is string => !!d).sort();
  return {
    p, terms, mentions, related, meetingHits, docHits, nav: nav ?? null,
    filedUnder: [...filedUnder].map(([topic_id, f]) => ({ topic_id, ...f })).sort((a, b) => b.n - a.n),
    first: dates[0] ?? null, last: dates.at(-1) ?? null,
    documents: new Set(mentions.map((m) => m.document_id).filter(Boolean)).size,
  };
}

// ---------------- grouping (areas and parents) ----------------

export type GroupingTopic = {
  topic_id: string; title: string; status: string; hidden: boolean; area_id: string | null; also_area_ids: string[];
  parent_topic_id: string | null; grouping_by: "proposed" | "human" | null; mentions: number; last: string | null;
};

/** Every topic with its grouping, for the admin Grouping page. */
export async function getGrouping() {
  return q<GroupingTopic>(
    `SELECT t.topic_id, t.title, t.status, t.hidden, t.area_id, t.also_area_ids, t.parent_topic_id, t.grouping_by,
            coalesce(e.n, 0) AS mentions, to_char(e.last,'YYYY-MM-DD') AS last
       FROM topics t
       LEFT JOIN LATERAL (SELECT count(*)::int AS n, max(event_date) AS last FROM topic_mentions m
                           WHERE m.town_slug=t.town_slug AND m.topic_id=t.topic_id AND m.status='accepted') e ON true
      WHERE t.town_slug=$1 ORDER BY t.title`, [TOWN]);
}

// ---------------- changes to topics we already have (worker/towndigest/filing.py) ----------------

export type SuggestedItem = { ref?: string; meeting_id: number; date: string; board: string; title: string; from_topic?: string; from_title?: string; reason?: string };
export type Suggestion = {
  id: number; kind: "move" | "close" | "reopen" | "terms"; topic_id: string; title: string;
  payload: { why?: string; items?: SuggestedItem[]; questions?: string[]; terms?: { term: string; hits: number }[] };
};

/** What the weekly filing check suggests for existing topics: items to move, topics to close or reopen, search terms. */
export async function getSuggestions(): Promise<Suggestion[]> {
  const [rows, names] = await Promise.all([
    q<Suggestion>(
      `SELECT s.id::int, s.kind, s.topic_id, coalesce(t.title, s.topic_id) AS title, s.payload
         FROM topic_suggestions s LEFT JOIN topics t ON t.town_slug=s.town_slug AND t.topic_id=s.topic_id
        WHERE s.town_slug=$1 AND s.status='pending'
        ORDER BY array_position(ARRAY['reopen','move','close','terms'], s.kind), t.title`, [TOWN]),
    q<{ topic_id: string; title: string }>("SELECT topic_id, title FROM topics WHERE town_slug=$1", [TOWN]),
  ]);
  const title = new Map(names.map((n) => [n.topic_id, n.title]));
  for (const r of rows) for (const i of r.payload.items ?? []) if (i.from_topic) i.from_title = title.get(i.from_topic) ?? i.from_topic;
  return rows;
}
