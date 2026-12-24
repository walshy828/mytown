import type { CorrectionNote } from "./corrections";
import "server-only";
import { q, TOWN } from "./db";

export type Branding = { site_title: string; primary_color: string; accent_color?: string; disclaimer: string };

export async function getTown() {
  const rows = await q<{ slug: string; name: string; state: string; config: { branding: Branding } }>(
    "SELECT slug, name, state, config FROM towns WHERE slug=$1",
    [TOWN],
  );
  return rows[0] ?? null;
}

/** Zoom details from the town's Virtual Meetings page (meetings.source_refs.zoom). */
export type ZoomInfo = { url?: string; webinar_id?: string; passcode?: string; time?: string };

export type MeetingRow = {
  zoom: ZoomInfo | null;
  id: number; meeting_date: string; status: string; title: string | null; flags: string[];
  video_urls: string[]; board: string; priority: number; docs: { kind: string; url: string; title: string }[];
};

export async function getMeetings(fromDays: number, toDays: number) {
  return q<MeetingRow>(
    `SELECT m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, m.status, m.title, m.flags, m.video_urls, m.source_refs->'zoom' AS zoom,
            b.name AS board, b.priority,
            coalesce((SELECT json_agg(json_build_object('kind',d.kind,'url',d.url,'title',d.title) ORDER BY d.kind)
                      FROM documents d WHERE d.meeting_id=m.id), '[]') AS docs
       FROM meetings m JOIN boards b ON b.id=m.board_id
      WHERE m.town_slug=$1 AND m.meeting_date BETWEEN current_date + $2::int AND current_date + $3::int
      ORDER BY m.meeting_date, b.priority, b.name`,
    [TOWN, fromDays, toDays],
  );
}

export async function getVacancies() {
  const snap = await q<{ id: number; as_of: string | null; total_open: number }>(
    `SELECT id, to_char(as_of,'YYYY-MM-DD') AS as_of, total_open FROM vacancy_snapshots
      WHERE town_slug=$1 ORDER BY captured_at DESC LIMIT 1`,
    [TOWN],
  );
  if (!snap[0]) return null;
  const rows = await q<{ board_name: string; open_seats: number; detail: string }>(
    "SELECT board_name, open_seats, detail FROM vacancies WHERE snapshot_id=$1 ORDER BY open_seats DESC, board_name",
    [snap[0].id],
  );
  return { ...snap[0], rows };
}

export async function getFiscalSummary() {
  return q<{ metric: string; years: number; first_year: number; last_year: number }>(
    `SELECT metric, count(*)::int AS years, min(fiscal_year) AS first_year, max(fiscal_year) AS last_year
       FROM fiscal_metrics WHERE town_slug=$1 GROUP BY metric ORDER BY metric`,
    [TOWN],
  );
}

export type RunRow = {
  id: number; trigger: string; status: string; started_at: string; finished_at: string | null;
  counts: Record<string, number>; items: { type: string; title: string; url: string }[];
  errors: { source: string; error: string }[];
};

export async function getRuns(limit = 20) {
  return q<RunRow>(
    `SELECT id, trigger, status, started_at::text, finished_at::text, counts, items, errors
       FROM runs WHERE town_slug=$1 ORDER BY started_at DESC LIMIT $2`,
    [TOWN, limit],
  );
}

export type NewsRow = { id: number; title: string; url: string; published_at: string | null; tags: string[]; source_id: string };

/** News headlines only: title, date, tags, link. Article text is never shown (copyright). */
export async function getNews(days = 14, limit = 12) {
  return q<NewsRow>(
    `SELECT id, title, url, published_at::text, coalesce(ARRAY(SELECT jsonb_array_elements_text(meta->'tags')), '{}') AS tags, source_id
       FROM documents WHERE town_slug=$1 AND kind='news' AND published_at >= now() - make_interval(days => $2)
      ORDER BY published_at DESC LIMIT $3`,
    [TOWN, days, limit],
  );
}

export type MeetingDetail = {
  zoom: ZoomInfo | null;
  id: number; meeting_date: string; status: string; title: string | null; flags: string[]; video_urls: string[];
  board: string; board_slug: string; docs: { id: number; kind: string; url: string; title: string; chars: number; meta: Record<string, unknown>; body: string | null }[];
};

export async function getMeeting(id: number) {
  const rows = await q<MeetingDetail>(
    `SELECT m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, m.status, m.title, m.flags, m.video_urls, m.source_refs->'zoom' AS zoom, b.name AS board, b.slug AS board_slug,
            coalesce((SELECT json_agg(json_build_object('id',d.id,'kind',d.kind,'url',d.url,'title',d.title,'chars',d.chars,'meta',d.meta,
                        'body', CASE WHEN d.kind IN ('transcript','agenda') THEN d.body END) ORDER BY d.kind, d.id)
                      FROM documents d WHERE d.meeting_id=m.id), '[]') AS docs
       FROM meetings m JOIN boards b ON b.id=m.board_id WHERE m.town_slug=$1 AND m.id=$2`,
    [TOWN, id],
  );
  return rows[0] ?? null;
}

// ---------------- AI layer ----------------

export type Decision = { status: string; outcome: string | null; vote: string | null; next_step: string | null; decide_by: string | null; decided_by_body: string | null };
export type TaxImpact = { level: string; note: string | null };
export type SummaryItem = {
  title: string; summary: string; category: string; topic: string; topic_id: string; kind: string;
  amounts: { label: string; amount_usd: number; is_estimate: boolean }[];
  tax_impact: TaxImpact; decision: Decision; risks: string[]; opportunities: string[]; transcript_times: string[];
  /** Set by an editor's correction (worker/towndigest/corrections.py); the text above already reads the corrected way. */
  editor_corrections?: CorrectionNote[];
  /** An editor said this item is wrong or not real: shown as a removed stub, left out of every list. */
  editor_removed?: { id: number; reason: string };
};
export type MeetingSummary = {
  /** The short newspaper headline (Pass H, worker/towndigest/ai/headlines.py); older summaries may lack it. */
  news_headline?: string;
  headline: string; summary: string; detailed_summary: string; importance: string; items: SummaryItem[];
  deadlines: { date: string | null; what: string; body: string | null; editor_corrections?: CorrectionNote[] }[];
  people: { name: string; role: string; name_confidence: string }[];
  public_comment: { count: number; themes: string[] };
  volunteer_opportunities: string[]; open_questions: string[]; caveats: string[];
};

export async function getMeetingSummary(meetingId: number) {
  const rows = await q<{ summary: MeetingSummary; source: string; provider: string; model: string | null; created_at: string }>(
    "SELECT summary, source, provider, model, created_at::text FROM meeting_summaries WHERE meeting_id=$1",
    [meetingId],
  );
  return rows[0] ?? null;
}

export type Digest = {
  headlines: string[]; basics: string;
  items: { section: string; topic_id: string; title: string; summary: string; board: string | null; meeting_date: string | null; meeting_ids: number[]; tax_impact: TaxImpact; decision: Decision }[];
  coming_up: { date: string; body: string; what: string; topic_ids: string[] }[];
  risks: string[]; opportunities: string[]; volunteer: string | null;
  range: { start: string; end: string };
  coverage: { read: string[]; not_read: string[]; no_captions: string[] };
};

export async function getLatestDigest() {
  const rows = await q<{ week: string; digest: Digest; source: string; created_at: string }>(
    "SELECT week, digest, source, created_at::text FROM digests WHERE town_slug=$1 ORDER BY range_end DESC LIMIT 1",
    [TOWN],
  );
  return rows[0] ?? null;
}

export async function getMeetingHeadlines(ids: number[]) {
  if (!ids.length) return new Map<number, string>();
  const rows = await q<{ meeting_id: number; headline: string }>(
    "SELECT meeting_id, summary->>'headline' AS headline FROM meeting_summaries WHERE meeting_id = ANY($1::int[])",
    [ids],
  );
  return new Map(rows.map((r) => [r.meeting_id, r.headline]));
}

export type DatabankStatus = { file: string; first_year: number; last_year: number; metrics: number; imported_at: string };

/** Per Databank report (by file name): years covered and when it was last imported. */
export async function getDatabankStatus() {
  const rows = await q<DatabankStatus & { source: string }>(
    `SELECT source, min(fiscal_year) AS first_year, max(fiscal_year) AS last_year,
            count(DISTINCT metric)::int AS metrics, max(imported_at)::text AS imported_at
       FROM fiscal_metrics WHERE town_slug=$1 AND source LIKE 'dls_databank:%' GROUP BY source`,
    [TOWN],
  );
  return new Map(rows.map((r) => [r.source.slice("dls_databank:".length), { ...r, file: r.source.slice("dls_databank:".length) }]));
}

/** Databank problems from the most recent run that touched the Databank inbox (e.g. "no rows for Southborough"). */
export async function getDatabankErrors() {
  const [r] = await q<{ started_at: string; errors: { source: string; error: string }[] }>(
    `SELECT started_at::text, errors FROM runs
      WHERE town_slug=$1 AND (EXISTS (SELECT 1 FROM jsonb_array_elements(items) i WHERE i->>'type'='databank')
                           OR EXISTS (SELECT 1 FROM jsonb_array_elements(errors) e WHERE e->>'source' LIKE '%databank%'))
      ORDER BY started_at DESC LIMIT 1`,
    [TOWN],
  );
  return r ? { at: r.started_at, errors: r.errors.filter((e) => e.source.includes("databank")) } : null;
}

export type BudgetDoc = { source_id: string; label: string; url: string; doc_year: number | null; figures: number; updated_at: string };

/** Town budget PDFs imported by the budget_documents adapter. */
export async function getBudgetDocs() {
  return q<BudgetDoc>(
    `SELECT source_id, value->>'label' AS label, value->>'url' AS url, (value->>'doc_year')::int AS doc_year,
            jsonb_array_length(value->'figures')::int AS figures, updated_at::text
       FROM source_state WHERE town_slug=$1 AND key LIKE 'doc:%' AND value ? 'figures'
      ORDER BY (value->>'doc_year')::int NULLS LAST, value->>'label'`,
    [TOWN],
  );
}

// ---------------- document reader ----------------

export type DocumentPage = { n: number; text: string; ocr: boolean };
export type DocumentRead = {
  /** false for posts we summarize but don't republish (school newsletters); mask_names: student names to hide */
  republish: boolean | null; mask_names: string[] | null;
  id: number; title: string | null; kind: string; url: string; meeting_id: number | null; meeting_date: string | null;
  board: string | null; pages: DocumentPage[];
  /** The file is Word or PowerPoint, read as a PDF: its own link can't open at a page. */
  converted: boolean;
  /** School newsletters: whose it is ("district" for the Superintendent's letter), when, and the parents' copy. */
  school: string | null; posted_on: string | null; parentsquare_url: string | null;
};

const PAGE_RE = /^--- page (\d+)(?: \(([^)\n]*)\))? ---[ \t]*$/gm;   // same markers as worker split_pages

/** A document's extracted text, split into its pages ("--- page N ---" markers; text without markers is page 1). */
export async function getDocumentRead(id: number): Promise<DocumentRead | null> {
  const [d] = await q<Omit<DocumentRead, "pages"> & { body: string | null }>(
    `SELECT d.id, d.title, d.kind, d.url, d.meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, b.name AS board, d.body,
            (d.meta->>'republish')::boolean AS republish, d.meta->'mask_names' AS mask_names,
            d.meta->>'converted_from' IS NOT NULL AS converted, d.meta->>'school' AS school,
            to_char(d.published_at,'YYYY-MM-DD') AS posted_on, d.meta->>'parentsquare_url' AS parentsquare_url
       FROM documents d LEFT JOIN meetings m ON m.id = d.meeting_id LEFT JOIN boards b ON b.id = m.board_id
      WHERE d.town_slug=$1 AND d.id=$2`, [TOWN, id]);
  if (!d) return null;
  const { body, ...rest } = d;
  const text = body ?? "";
  const marks = [...text.matchAll(PAGE_RE)];
  const pages: DocumentPage[] = marks.length
    ? marks.map((m, i) => ({
        n: Number(m[1]), ocr: /ocr|scan/i.test(m[2] ?? ""),
        text: text.slice((m.index ?? 0) + m[0].length, i + 1 < marks.length ? marks[i + 1].index : undefined).replace(/^\n+|\s+$/g, ""),
      }))
    : [{ n: 1, ocr: false, text }];
  return { ...rest, pages };
}
