import type { Story } from "@/lib/story";
import type { Roadmap } from "./decision-path";
import type { TopicSource } from "./sentence-cites";
import "server-only";
import { q, TOWN } from "./db";
import type { Decision, SummaryItem, TaxImpact } from "./data";
import type { NumberSource } from "./source";

/** A summary item with the meeting it came from. */
export type ItemRow = { meeting_id: number; meeting_date: string; board: string; priority: number; item: SummaryItem;
  /** The item's place in its meeting summary (the meeting page's #item-N). */ idx?: number;
  /** topic_mentions.ref of this item ('mi:<meeting>:<index>'), on topic pages only */ ref?: string };

const ITEM_SELECT = `
  SELECT s.meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, b.name AS board, b.priority, it AS item,
         (x.ord - 1)::int AS idx
    FROM meeting_summaries s
    JOIN meetings m ON m.id = s.meeting_id
    JOIN boards b ON b.id = m.board_id
    CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, ord)
   WHERE s.town_slug = $1 AND it->'editor_removed' IS NULL`;

/** Decisions still ahead: scheduled/discussed items from the last N days, soonest deadline first. */
export async function getOpenDecisions(days = 60) {
  return q<ItemRow>(
    `${ITEM_SELECT}
       AND m.meeting_date >= current_date - $2::int
       AND it->'decision'->>'status' IN ('scheduled','discussed')
       AND (it->'decision'->>'next_step' IS NOT NULL OR it->'decision'->>'decide_by' IS NOT NULL)
       AND coalesce(nullif(it->'decision'->>'decide_by','')::date, current_date) >= current_date
     ORDER BY nullif(it->'decision'->>'decide_by','')::date NULLS LAST, b.priority, m.meeting_date DESC`,
    [TOWN, days],
  );
}

export async function getRecentVotes(days = 45) {
  return q<ItemRow>(
    `${ITEM_SELECT} AND m.meeting_date >= current_date - $2::int AND it->'decision'->>'status' = 'voted'
     ORDER BY m.meeting_date DESC, b.priority`,
    [TOWN, days],
  );
}

export async function getMoneyItems(days = 90) {
  return q<ItemRow>(
    `${ITEM_SELECT} AND m.meeting_date >= current_date - $2::int
       AND (jsonb_array_length(it->'amounts') > 0 OR it->>'category' = 'money'
            OR it->'tax_impact'->>'level' IN ('medium','high'))
     ORDER BY CASE it->'tax_impact'->>'level' WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, m.meeting_date DESC`,
    [TOWN, days],
  );
}

export type DeadlineRow = { meeting_id: number; board: string; date: string | null; what: string; body: string | null };

export async function getDeadlines() {
  return q<DeadlineRow>(
    `SELECT DISTINCT ON (d->>'date', d->>'what') s.meeting_id, b.name AS board, d->>'date' AS date, d->>'what' AS what, d->>'body' AS body
       FROM meeting_summaries s JOIN meetings m ON m.id = s.meeting_id JOIN boards b ON b.id = m.board_id
       CROSS JOIN LATERAL jsonb_array_elements(s.summary->'deadlines') d
      WHERE s.town_slug = $1 AND d->>'date' ~ '^\\d{4}-\\d{2}-\\d{2}$' AND (d->>'date')::date >= current_date
      ORDER BY d->>'date', d->>'what'`,
    [TOWN],
  );
}

export type RiskRow = { text: string; meeting_id: number; board: string; meeting_date: string; topic: string };

export async function getRisksAndOpportunities(days = 60) {
  const rows = await q<{ kind: string } & RiskRow>(
    `SELECT k.kind, x AS text, s.meeting_id, b.name AS board, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, it->>'topic' AS topic
       FROM meeting_summaries s JOIN meetings m ON m.id = s.meeting_id JOIN boards b ON b.id = m.board_id
       CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') it
       CROSS JOIN LATERAL (VALUES ('risks'), ('opportunities')) k(kind)
       CROSS JOIN LATERAL jsonb_array_elements_text(it->k.kind) x
      WHERE s.town_slug = $1 AND m.meeting_date >= current_date - $2::int AND it->'editor_removed' IS NULL
      ORDER BY b.priority, m.meeting_date DESC`,
    [TOWN, days],
  );
  return { risks: rows.filter((r) => r.kind === "risks"), opportunities: rows.filter((r) => r.kind === "opportunities") };
}

// ---------------- topics ----------------

export type TopicListRow = {
  topic_id: string; title: string; status: string; what_it_is: string | null;
  mentions: number; meetings: number; last_date: string | null; from_digest: boolean;
};

/** Every visible topic with its meeting evidence (meeting items create their topic when they are stored). */
export async function getTopics() {
  return q<TopicListRow>(
    `WITH agg AS (
       SELECT topic_id, count(*)::int AS mentions, count(DISTINCT meeting_id)::int AS meetings, max(event_date) AS last_date
         FROM topic_mentions WHERE town_slug = $1 AND source = 'meeting_item' AND status = 'accepted' GROUP BY topic_id)
     SELECT t.topic_id, t.title, t.status, coalesce(t.data->>'what_it_is', t.brief) AS what_it_is,
            coalesce(a.mentions, 0) AS mentions, coalesce(a.meetings, 0) AS meetings,
            to_char(greatest(a.last_date, (SELECT max(event_date) FROM topic_events e WHERE e.town_slug=$1 AND e.topic_id=t.topic_id)),'YYYY-MM-DD') AS last_date,
            t.data <> '{}'::jsonb AS from_digest
       FROM topics t LEFT JOIN agg a ON a.topic_id = t.topic_id
      WHERE t.town_slug = $1 AND NOT t.hidden
      ORDER BY t.status = 'closed', last_date DESC NULLS LAST, mentions DESC`,
    [TOWN],
  );
}

export type TopicDetail = {
  topic_id: string; title: string; status: string; brief?: string | null;
  /** When the topic page (dossier) was last written, YYYY-MM-DD. */ dossier_at?: string | null;
  data: {
    what_it_is?: string; why_it_matters?: string; who_decides?: string | null;
    next_deadline?: { date: string | null; what: string; body: string | null } | null;
    key_numbers?: { label: string; value: number; unit: string; as_of: string | null; is_estimate: boolean; source?: NumberSource | null; scope?: "whole" | "part" | "related" | null;
      /** gap, offset, request, cost, revenue, total, other (worker schemas.DossierKeyNumber) */ role?: string | null }[];
    open_questions?: string[]; risks?: string[]; opportunities?: string[];
    /** Where each sentence comes from (dossier pass `sources`). */ sources?: TopicSource[];
    /** The stages to its decision (roadmap pass); Home's Five card and the topic page draw it. */ roadmap?: Roadmap | null;
    /** The story told forwards (story pass, lib/story.ts): latest, drivers, choices, stances, chapters. */ story?: Story | null;
  };
};

export type DocEvidence = {
  source: "card" | "sweep"; relevance: "about" | "mention"; title: string | null; quote: string | null; page: number | null;
  date: string | null; document_id: number; doc_title: string | null; url: string; ref: string;
};

export async function getTopic(topicId: string) {
  const [t] = await q<TopicDetail>(
    "SELECT topic_id, title, status, data, brief, to_char(dossier_at,'YYYY-MM-DD') AS dossier_at FROM topics WHERE town_slug=$1 AND topic_id=$2", [TOWN, topicId]);
  const events = await q<{ event_date: string; body: string | null; entry: string; meeting_id: number | null }>(
    `SELECT to_char(event_date,'YYYY-MM-DD') AS event_date, body, entry, meeting_id FROM topic_events
      WHERE town_slug=$1 AND topic_id=$2 ORDER BY event_date DESC, id DESC`, [TOWN, topicId]);
  // Items tagged with the topic's id or any id merged into it.
  const items = await q<ItemRow>(
    `SELECT s.meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, b.name AS board, b.priority, it AS item,
            'mi:' || s.meeting_id || ':' || (n - 1) AS ref
       FROM meeting_summaries s
       JOIN meetings m ON m.id = s.meeting_id
       JOIN boards b ON b.id = m.board_id
       CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
      WHERE s.town_slug = $1 AND it->'editor_removed' IS NULL
        AND (it->>'topic_id' = $2 OR it->>'topic_id' IN (SELECT alias_id FROM topic_aliases WHERE town_slug=$1 AND topic_id=$2))
      ORDER BY m.meeting_date DESC`, [TOWN, topicId]);
  if (!t && !items.length) return null;
  // Evidence found in documents (card initiatives and search matches judged relevant), most substantive first.
  const docs = await q<DocEvidence>(
    `SELECT m.ref, m.source, m.relevance, m.title, m.quote, m.page, to_char(m.event_date,'YYYY-MM-DD') AS date,
            d.id AS document_id, d.title AS doc_title, d.url
       FROM topic_mentions m JOIN documents d ON d.id = m.document_id
      WHERE m.town_slug=$1 AND m.topic_id=$2 AND m.status='accepted' AND m.source IN ('card', 'sweep')
      ORDER BY m.relevance = 'about' DESC, m.event_date DESC NULLS LAST, m.id DESC LIMIT 60`, [TOWN, topicId]);
  return { topic: t ?? null, events, items, docs };
}

// ---------------- meetings & boards ----------------

/** One posted file of a meeting, for the list's quick links: the first of its kind, and how many of that kind. */
export type MeetingDocLink = { id: number; url: string; body: boolean; n: number };

export type MeetingListRow = {
  id: number; meeting_date: string; status: string; board: string; board_slug: string; priority: number;
  kinds: string[]; has_video: boolean; video_url: string | null; headline: string | null; news_headline: string | null; importance: string | null;
  docs: Partial<Record<"agenda" | "packet" | "minutes", MeetingDocLink>>;
};

/** Meetings for the /meetings list. `when`: held ones newest first (past), coming ones soonest first (upcoming), or
 *  both (all). `days` limits past meetings to the last N days. `perBoard` keeps only each board's first N rows. */
export async function getMeetingList(opts: {
  board?: string; limit?: number; offset?: number; when?: "past" | "upcoming" | "all"; days?: number | null;
  order?: "newest" | "oldest"; perBoard?: number;
}) {
  const when = opts.when ?? "all";
  const asc = when === "upcoming" || opts.order === "oldest";
  return q<MeetingListRow>(
    `WITH base AS (
       SELECT m.id, m.meeting_date AS d, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, m.status, b.name AS board,
              b.slug AS board_slug, b.priority, m.video_urls,
              row_number() OVER (PARTITION BY b.id ORDER BY m.meeting_date ${asc ? "ASC" : "DESC"}, m.id) AS rn
         FROM meetings m JOIN boards b ON b.id = m.board_id
        WHERE m.town_slug = $1 AND ($2::text IS NULL OR b.slug = $2)
          AND ($5::text <> 'past' OR m.meeting_date <= current_date)
          AND ($5::text <> 'upcoming' OR m.meeting_date > current_date)
          AND ($6::int IS NULL OR m.meeting_date >= current_date - $6::int))
     SELECT x.id, x.meeting_date, x.status, x.board, x.board_slug, x.priority,
            coalesce((SELECT array_agg(DISTINCT d.kind) FROM documents d WHERE d.meeting_id=x.id), '{}') AS kinds,
            coalesce(array_length(x.video_urls, 1), 0) > 0 AS has_video, x.video_urls[1] AS video_url,
            coalesce((SELECT jsonb_object_agg(k.kind, k.j) FROM (
                SELECT DISTINCT ON (d.kind) d.kind,
                       jsonb_build_object('id', d.id, 'url', d.url, 'body', d.body IS NOT NULL,
                                          'n', count(*) OVER (PARTITION BY d.kind)) AS j
                  FROM documents d WHERE d.meeting_id = x.id AND d.kind IN ('agenda','packet','minutes')
                 ORDER BY d.kind, d.published_at NULLS LAST, d.id) k), '{}') AS docs,
            s.summary->>'headline' AS headline, s.summary->>'news_headline' AS news_headline, s.summary->>'importance' AS importance
       FROM base x LEFT JOIN meeting_summaries s ON s.meeting_id = x.id
      WHERE ($7::int IS NULL OR x.rn <= $7::int)
      ORDER BY x.d ${asc ? "ASC" : "DESC"}, x.priority, x.board
      LIMIT $3 OFFSET $4`,
    [TOWN, opts.board ?? null, opts.limit ?? 60, opts.offset ?? 0, when, opts.days ?? null, opts.perBoard ?? null],
  );
}

export type BoardRow = {
  id: number; slug: string; name: string; priority: number; meetings: number; last_meeting: string | null;
  next_meeting: string | null; open_seats: number | null; recent: number;
};

export async function getBoards() {
  return q<BoardRow>(
    `WITH latest AS (SELECT id FROM vacancy_snapshots WHERE town_slug=$1 ORDER BY captured_at DESC LIMIT 1)
     SELECT b.id, b.slug, b.name, b.priority,
            count(m.id) FILTER (WHERE m.status <> 'canceled')::int AS meetings,
            count(m.id) FILTER (WHERE m.status <> 'canceled' AND m.meeting_date > current_date - 365)::int AS recent,
            to_char(max(m.meeting_date) FILTER (WHERE m.meeting_date <= current_date AND m.status <> 'canceled'),'YYYY-MM-DD') AS last_meeting,
            to_char(min(m.meeting_date) FILTER (WHERE m.meeting_date > current_date AND m.status <> 'canceled'),'YYYY-MM-DD') AS next_meeting,
            (SELECT sum(v.open_seats)::int FROM vacancies v WHERE v.snapshot_id = (SELECT id FROM latest) AND v.board_id = b.id) AS open_seats
       FROM boards b LEFT JOIN meetings m ON m.board_id = b.id
      WHERE b.town_slug = $1
      GROUP BY b.id
     HAVING count(m.id) > 0 OR b.configured
      ORDER BY b.priority, b.name`,
    [TOWN],
  );
}

export async function getVolunteerMentions(days = 90) {
  return q<{ text: string; meeting_id: number; board: string; meeting_date: string }>(
    `SELECT x AS text, s.meeting_id, b.name AS board, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date
       FROM meeting_summaries s JOIN meetings m ON m.id = s.meeting_id JOIN boards b ON b.id = m.board_id
       CROSS JOIN LATERAL jsonb_array_elements_text(s.summary->'volunteer_opportunities') x
      WHERE s.town_slug = $1 AND m.meeting_date >= current_date - $2::int ORDER BY m.meeting_date DESC`,
    [TOWN, days],
  );
}

// ---------------- money ----------------

export type FiscalPoint = { fiscal_year: number; value: number; unit: string; source: string };

export async function getFiscalMetrics() {
  return q<{ metric: string; fiscal_year: number; value: string; unit: string; source: string }>(
    // One point per metric and year. Requested-but-not-voted town figures (town_budget_proposed) stay out of the
    // trend lines; if both a Databank report and the town documents carry a metric name, the Databank wins.
    `SELECT DISTINCT ON (metric, fiscal_year) metric, fiscal_year, value::text, unit, source
       FROM fiscal_metrics WHERE town_slug=$1 AND source <> 'town_budget_proposed'
      ORDER BY metric, fiscal_year, (source LIKE 'dls_databank:%') DESC, source`,
    [TOWN],
  ).then((rows) => {
    const by = new Map<string, FiscalPoint[]>();
    for (const r of rows) {
      const list = by.get(r.metric) ?? [];
      list.push({ fiscal_year: r.fiscal_year, value: Number(r.value), unit: r.unit, source: r.source });
      by.set(r.metric, list);
    }
    return by;
  });
}

/** Town figures that were requested at Town Meeting but not found in a voted document (kept out of the trend lines). */
export async function getProposedFiscal() {
  const rows = await q<{ metric: string; fiscal_year: number; value: string; unit: string; source: string }>(
    `SELECT metric, fiscal_year, value::text, unit, source FROM fiscal_metrics
      WHERE town_slug=$1 AND source = 'town_budget_proposed'
        AND (metric LIKE 'budget-by-function:%' OR metric LIKE 'budget-line:%' OR metric LIKE 'budget-recap:%')`,
    [TOWN],
  );
  const by = new Map<string, FiscalPoint[]>();
  for (const r of rows) by.set(r.metric, [...(by.get(r.metric) ?? []), { fiscal_year: r.fiscal_year, value: Number(r.value), unit: r.unit, source: r.source }]);
  return by;
}

export async function getCounts() {
  const [r] = await q<{ meetings_30d: number; summaries: number; transcripts: number; open_seats: number | null; boards_with_vacancies: number | null }>(
    `SELECT (SELECT count(*)::int FROM meetings WHERE town_slug=$1 AND status='held' AND meeting_date >= current_date - 30) AS meetings_30d,
            (SELECT count(*)::int FROM meeting_summaries WHERE town_slug=$1) AS summaries,
            (SELECT count(*)::int FROM documents WHERE town_slug=$1 AND kind='transcript') AS transcripts,
            (SELECT total_open FROM vacancy_snapshots WHERE town_slug=$1 ORDER BY captured_at DESC LIMIT 1) AS open_seats,
            (SELECT count(*)::int FROM vacancies WHERE snapshot_id=(SELECT id FROM vacancy_snapshots WHERE town_slug=$1 ORDER BY captured_at DESC LIMIT 1)) AS boards_with_vacancies`,
    [TOWN],
  );
  return r;
}

export type { Decision, TaxImpact };

// ---------------- school line items ----------------

export type SchoolLine = {
  entity: string; fiscal_year: number; account: string; description: string; function_code: string;
  function_name: string; location_code: string | null; location: string | null; value: number;
};

/**
 * Account-level school budgets (from the district budget books). One basis per entity and year, preferring the
 * approved figure, then the book's own recommended budget, then actual spending.
 */
export async function getSchoolLines() {
  const rows = await q<Omit<SchoolLine, "value"> & { value: string }>(
    `WITH pick AS (
       SELECT entity, fiscal_year, (array_agg(basis ORDER BY CASE basis WHEN 'approved' THEN 0 WHEN 'budget' THEN 1 ELSE 2 END))[1] AS basis
         FROM budget_lines WHERE town_slug=$1 GROUP BY entity, fiscal_year)
     SELECT DISTINCT ON (l.entity, l.fiscal_year, l.account)
            l.entity, l.fiscal_year, l.account, l.description, l.function_code, l.function_name, l.location_code, l.location, l.value::text
       FROM budget_lines l JOIN pick p ON p.entity=l.entity AND p.fiscal_year=l.fiscal_year AND p.basis=l.basis
      WHERE l.town_slug=$1
      ORDER BY l.entity, l.fiscal_year, l.account, l.doc_url DESC`,
    [TOWN],
  ).catch(() => []);   // table is created by the worker's migration; absent on an older database
  const by = new Map<string, SchoolLine[]>();
  for (const r of rows) {
    const k = `${r.entity}:${r.fiscal_year}`;
    by.set(k, [...(by.get(k) ?? []), { ...r, value: Number(r.value) }]);
  }
  return by;
}

export type SchoolStats = Map<string, number>;

/** Enrollment and staff FTE from the district budget books, keyed `kind|fiscalYear|school|category`. */
export async function getSchoolStats(): Promise<SchoolStats> {
  const rows = await q<{ fiscal_year: number; kind: string; school: string; category: string; value: string }>(
    "SELECT fiscal_year, kind, school, category, value::text FROM school_stats WHERE town_slug=$1 AND kind NOT LIKE 'dese\\_%'", [TOWN],
  ).catch(() => []);
  return new Map(rows.map((r) => [`${r.kind}|${r.fiscal_year}|${r.school}|${r.category}`, Number(r.value)]));
}
