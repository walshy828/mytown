import "server-only";
import { q, TOWN } from "@/lib/db";
import { curationIndex, getCurations } from "@/lib/curation";

/**
 * "What to read": the whole documents worth opening for a topic, ranked by rules (no AI). One row per document, from
 * the topic's accepted evidence. Editors can pin (first, in pin order) or hide a document (curations, target_kind
 * 'document'; worker/towndigest/curation.py). The score is worked out in SQL so it can be run by hand; its parts come
 * back for Research's "why it's here".
 *
 *   score = type weight (report/study/plan 5; audit/budget/policy/warrant 4; decision/contract/bid 3; the rest 2)
 *         + focus (4 if the document touches 1-2 topics, 2 if 3-6, 0 if 7-15, -2 if more: an annual report or budget
 *           book mentions everything, so it shouldn't top every shelf) + 2 if any passage is "about" the topic
 *         + min(3, log2(1 + passages)) + recency (2 within 18 months, 1 within 4 years)
 */
export type KeyDocument = {
  document_id: number; title: string; doc_type: string | null; year: number | null; date: string | null;
  headline: string | null; pages: number[]; about: number; passages: number;
  first_page: number | null; first_quote: string | null;
  score: number; parts: { type: number; focus: number; about: number; passages: number; recency: number };
  pinned: boolean; pin_id: number | null; why: string[];
};

/** What kinds of file are not worth a reader's time as a document (meeting paperwork and records of events). */
export const SKIP_KINDS = ["agenda", "minutes", "notice", "transcript", "school_post", "town_post", "roster", "vacancies", "watch"];
export const SKIP_TYPES = ["agenda", "minutes", "form", "image", "flyer", "log", "tax_record"];

const TYPE_WORD: Record<string, string> = {
  plan: "Plan", report: "Report", study: "Study", budget: "Budget", audit: "Audit", policy: "Policy", decision: "Decision",
  warrant: "Warrant", contract: "Contract", bid: "Bid", packet: "Meeting packet", news: "News", town_post: "Town post", town_doc: "Town document",
  legal_notice: "Legal notice", map: "Map", newsletter: "Newsletter", catalog_doc: "Document", other: "Document",
};
/** "251003_PreK8_SchoolBuildingCommittee_ProgressReport_v3" → "PreK8 School Building Committee Progress Report":
 *  file names posted as titles. Titles with spaces are left alone. */
export function readableTitle(t: string) {
  if (/\s/.test(t) || !/[_A-Z]/.test(t.slice(1))) return t;
  const words = t.replace(/\.[a-z0-9]{2,4}$/i, "").split(/[_-]+/).filter((w) => !/^\d{6,8}$/.test(w) && !/^v\d+$/i.test(w))
    .map((w) => w.replace(/([a-z])([A-Z])/g, "$1 $2"));
  return words.join(" ").trim() || t;
}

export const docTypeWord = (t: string | null | undefined) => (t && TYPE_WORD[t]) || "Document";

type Row = Omit<KeyDocument, "pinned" | "pin_id" | "why" | "parts" | "year"> & {
  year: number | null; w_type: number; w_high: number; w_about: number; w_passages: number; w_recency: number;
};

const SQL = `
WITH m AS (
  SELECT id, document_id, page, relevance, quote, event_date
    FROM topic_mentions
   WHERE town_slug = $1 AND topic_id = $2 AND status = 'accepted' AND document_id IS NOT NULL
), agg AS (
  SELECT document_id, count(*)::int AS passages, (count(*) FILTER (WHERE relevance = 'about'))::int AS about,
         coalesce(array_agg(DISTINCT page) FILTER (WHERE page IS NOT NULL), '{}') AS pages, max(event_date) AS mention_date
    FROM m GROUP BY document_id
), breadth AS (   -- how many topics the document is evidence for, town-wide
  SELECT tm.document_id, count(DISTINCT tm.topic_id)::int AS topics
    FROM topic_mentions tm JOIN agg USING (document_id)
   WHERE tm.town_slug = $1 AND tm.status = 'accepted' GROUP BY tm.document_id
), pick AS (   -- the passage the title links to: an "about" one first, then the earliest page
  SELECT DISTINCT ON (document_id) document_id, page, quote
    FROM m ORDER BY document_id, (relevance = 'about') DESC, page NULLS LAST, id
), card AS (   -- the earliest part's card
  SELECT DISTINCT ON (document_id) document_id, nullif(card->>'headline', '') AS headline, card->>'doc_type' AS doc_type,
         CASE WHEN card->>'date' ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN (card->>'date')::date END AS card_date
    FROM document_cards ORDER BY document_id, part
), base AS (
  SELECT a.document_id, d.id AS did, coalesce(nullif(cat.title, ''), d.title, 'Document ' || d.id) AS title,
         coalesce(cat.doc_type, card.doc_type, d.kind) AS doc_type, d.kind, coalesce(b.topics, 1) AS topics,
         least(greatest(make_date(cat.year, 7, 1), card.card_date, a.mention_date), current_date) AS date, cat.year AS cat_year,
         card.headline, a.pages, a.about, a.passages, p.page AS first_page, p.quote AS first_quote
    FROM agg a
    JOIN documents d ON d.id = a.document_id
    JOIN pick p ON p.document_id = a.document_id
    LEFT JOIN breadth b ON b.document_id = a.document_id
    LEFT JOIN card ON card.document_id = a.document_id
    LEFT JOIN LATERAL (SELECT title, doc_type, year FROM doc_catalog c
                        WHERE c.document_id = d.id ORDER BY (doc_type IS NOT NULL) DESC LIMIT 1) cat ON true
)
SELECT document_id::int, title, doc_type, to_char(date, 'YYYY-MM-DD') AS date, extract(year FROM date)::int AS year, headline,
       pages, about, passages, first_page, first_quote,
       w_type, w_high, w_about, w_passages, w_recency,
       (w_type + w_high + w_about + w_passages + w_recency)::float AS score
  FROM (
    SELECT base.*,
           CASE WHEN doc_type IN ('report','study','plan') THEN 5 WHEN doc_type IN ('audit','budget','policy','warrant') THEN 4
                WHEN doc_type IN ('decision','contract','bid') THEN 3 ELSE 2 END AS w_type,
           CASE WHEN topics <= 2 THEN 4 WHEN topics <= 6 THEN 2 WHEN topics <= 15 THEN 0 ELSE -2 END AS w_high,
           CASE WHEN about > 0 THEN 2 ELSE 0 END AS w_about,
           round(least(3, log(2, (1 + passages)::numeric)), 2)::float AS w_passages,
           CASE WHEN date >= current_date - interval '18 months' THEN 2 WHEN date >= current_date - interval '4 years' THEN 1 ELSE 0 END AS w_recency
      FROM base
     WHERE ((kind <> ALL($3::text[]) AND doc_type <> ALL($4::text[])) OR document_id = ANY($5::bigint[]))
       AND document_id <> ALL($6::bigint[])
  ) s
 ORDER BY score DESC, date DESC NULLS LAST, document_id`;

export const KEY_DOCUMENTS_SQL = SQL;

/** The shelf: pinned documents first (in pin order), then the best by score; at most `limit`. */
export async function getKeyDocuments(topicId: string, limit = 10): Promise<KeyDocument[]> {
  const idx = curationIndex(await getCurations(topicId));
  const rows = await q<Row>(SQL, [TOWN, topicId, SKIP_KINDS, SKIP_TYPES, idx.pinned, idx.hiddenDocs]);
  const out = rows.map((r): KeyDocument => {
    const pin = idx.pin(r.document_id);
    const parts = { type: r.w_type, focus: r.w_high, about: r.w_about, passages: r.w_passages, recency: r.w_recency };
    const why = [(r.doc_type ?? "document").replaceAll("_", " "), r.w_high >= 4 ? "mostly about this" : r.w_high < 0 ? "covers many topics" : r.w_high === 0 ? "covers several topics" : "covers a few topics",
      `${r.passages} passage${r.passages === 1 ? "" : "s"}`, ...(r.about ? [`${r.about} about the topic`] : ["passing mentions only"]),
      ...(r.w_recency === 2 ? ["recent"] : r.w_recency === 1 ? ["within 4 years"] : [])];
    return { ...r, title: readableTitle(r.title), year: r.year, parts, pinned: !!pin, pin_id: pin?.id ?? null, why };
  });
  const rank = new Map(idx.pinned.map((id, i) => [id, i]));
  // Two copies of one document (the posted and the signed warrant) carry the same card headline: keep the better one.
  const seen = new Set<string>();
  const once = (d: KeyDocument) => {
    const k = d.headline?.trim().toLowerCase();
    if (!k || d.pinned) return true;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const pinned = out.filter((d) => d.pinned).sort((a, b) => rank.get(a.document_id)! - rank.get(b.document_id)!);
  pinned.forEach(once);
  return [...pinned, ...out.filter((d) => !d.pinned).filter(once)].slice(0, limit);
}
