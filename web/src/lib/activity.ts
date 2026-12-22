/**
 * Where else a topic is moving: every board's meetings and documents that touch it, in three kinds
 * (docs/meeting-page-design.md, "Connections"):
 *   discussed  an item in a meeting summary (it came up and was talked about or decided)
 *   agenda     an item on an upcoming meeting's agenda (meeting previews; before a preview, the agenda lines that
 *              agenda_links.py tied to the topic by rule), not yet held or summarized
 *   mentioned  a passage in a document or packet that refers to it (sweep / card evidence)
 * Used by the meeting page (Elsewhere line, Connections grid) and the topic page (Coming up on agendas).
 */
import { q, TOWN } from "./db";

export type ActivityKind = "discussed" | "agenda" | "mentioned";
export type Activity = {
  topic_id: string; kind: ActivityKind; board: string; date: string; meeting_id: number | null; href: string; title: string;
};

/** SQL for a readable board name from a stored one (name, slug, alias or 'planning-board' spelling). Same rule as
 *  boards.board_name in the worker and migration 0036. `col` is a trusted column expression. */
export const boardLabelSql = (col: string) => `coalesce(
  (SELECT b.name FROM boards b WHERE b.town_slug=$1 AND (b.name=${col} OR b.slug=${col} OR ${col} = ANY(b.aliases)
          OR lower(b.name) = replace(lower(${col}), '-', ' '))
    ORDER BY (b.name=${col}) DESC, b.configured DESC LIMIT 1),
  CASE WHEN ${col} ~ '^[a-z0-9-]+$' THEN initcap(replace(${col}, '-', ' ')) ELSE ${col} END)`;

/** Every board's activity on these topics between two dates (YYYY-MM-DD), aliases resolved. */
export async function getTopicActivity(topicIds: string[], from: string, to: string, excludeMeetingId?: number): Promise<Activity[]> {
  if (!topicIds.length) return [];
  const rows = await q<Activity & { document_id: number | null; page: number | null; quote: string | null }>(
    `WITH ids AS (
       SELECT x AS alias, x AS topic_id FROM unnest($2::text[]) x
       UNION SELECT a.alias_id, a.topic_id FROM topic_aliases a WHERE a.town_slug=$1 AND a.topic_id = ANY($2::text[])),
     discussed AS (
       SELECT ids.topic_id, 'discussed' AS kind, b.name AS board, to_char(m.meeting_date,'YYYY-MM-DD') AS date, m.id AS meeting_id,
              '/meetings/' || m.id || '#item-' || (x.n - 1) AS href, it->>'title' AS title,
              NULL::bigint AS document_id, NULL::int AS page, NULL::text AS quote
         FROM meeting_summaries s JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id
        CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
         JOIN ids ON ids.alias = it->>'topic_id'
        WHERE s.town_slug=$1 AND m.meeting_date BETWEEN $3::date AND $4::date AND m.id IS DISTINCT FROM $5::int
          AND it->'editor_removed' IS NULL),
     agenda (topic_id, kind, board, date, meeting_id, href, title, document_id, page, quote) AS (
       SELECT ids.topic_id, 'agenda', b.name, to_char(m.meeting_date,'YYYY-MM-DD'), m.id,
              '/meetings/' || m.id || '#agenda-' || (x.n - 1), it->>'title', NULL::bigint, NULL::int, NULL::text
         FROM meeting_previews p JOIN meetings m ON m.id=p.meeting_id JOIN boards b ON b.id=m.board_id
        CROSS JOIN LATERAL jsonb_array_elements(p.preview->'items') WITH ORDINALITY AS x(it, n)
         JOIN ids ON ids.alias = it->>'topic_id'
        WHERE p.town_slug=$1 AND m.meeting_date BETWEEN $3::date AND $4::date AND m.id IS DISTINCT FROM $5::int
          AND m.status <> 'canceled' AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)
       UNION ALL
       -- posted agendas linked by rule (worker agenda_links.py), until the meeting has a preview or a summary
       SELECT DISTINCT ON (ids.topic_id, m.id) ids.topic_id, 'agenda', b.name, to_char(m.meeting_date,'YYYY-MM-DD'), m.id,
              '/meetings/' || m.id || '#agenda', al.line, NULL::bigint, NULL::int, NULL::text
         FROM agenda_links al JOIN ids ON ids.alias = al.topic_id
         JOIN meetings m ON m.id=al.meeting_id JOIN boards b ON b.id=m.board_id
        WHERE al.town_slug=$1 AND m.meeting_date BETWEEN $3::date AND $4::date AND m.id IS DISTINCT FROM $5::int
          AND m.status <> 'canceled'
          AND NOT EXISTS (SELECT 1 FROM meeting_previews p WHERE p.meeting_id=m.id)
          AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)),
     mentioned (topic_id, kind, board, date, meeting_id, href, title, document_id, page, quote) AS (
       SELECT DISTINCT ON (ids.topic_id, coalesce(tm.meeting_id::text, tm.document_id::text))
              ids.topic_id, 'mentioned', coalesce(b.name, ${boardLabelSql("tm.board")}, 'Town documents'),
              to_char(coalesce(m.meeting_date, tm.event_date),'YYYY-MM-DD'), tm.meeting_id,
              CASE WHEN tm.document_id IS NULL THEN '/meetings/' || tm.meeting_id END,
              coalesce(tm.title, ''), tm.document_id, tm.page, left(tm.quote, 140)
         FROM topic_mentions tm JOIN ids ON ids.alias = tm.topic_id
         LEFT JOIN meetings m ON m.id=tm.meeting_id LEFT JOIN boards b ON b.id=m.board_id
        WHERE tm.town_slug=$1 AND tm.status='accepted' AND tm.source IN ('sweep','card')
          AND coalesce(m.meeting_date, tm.event_date) BETWEEN $3::date AND $4::date
          AND tm.meeting_id IS DISTINCT FROM $5::int
          -- a meeting whose summary or preview already lists the topic says it better than a passage does
          AND NOT EXISTS (SELECT 1 FROM discussed d WHERE d.meeting_id=tm.meeting_id AND d.topic_id=ids.topic_id)
          AND NOT EXISTS (SELECT 1 FROM agenda a WHERE a.meeting_id=tm.meeting_id AND a.topic_id=ids.topic_id)
        ORDER BY ids.topic_id, coalesce(tm.meeting_id::text, tm.document_id::text), tm.relevance, tm.page)
     SELECT * FROM discussed UNION ALL SELECT * FROM agenda UNION ALL SELECT * FROM mentioned
     ORDER BY 4 DESC`,
    [TOWN, topicIds, from, to, excludeMeetingId ?? null]);
  return rows.map(({ document_id, page, quote, ...a }) => ({
    ...a,
    href: a.href ?? `/documents/${document_id}?${new URLSearchParams({ ...(page ? { page: String(page) } : {}), ...(quote ? { q: quote } : {}) })}`,
  }));
}

export type BoardActivity = {
  board: string;
  /** The one to show on a chip: the next agenda, else the latest discussion, else the latest mention. */
  lead: Activity;
  items: Activity[];
};

/** A topic's activity grouped by board, boards with something coming up first, then most recent. */
export function byBoard(list: Activity[], topicId: string, today: string, skipBoard?: string): BoardActivity[] {
  const groups = new Map<string, Activity[]>();
  for (const a of list) {
    if (a.topic_id !== topicId || a.board === skipBoard) continue;
    groups.set(a.board, [...(groups.get(a.board) ?? []), a]);
  }
  const rank = (g: Activity[]) => {
    const next = g.filter((a) => a.kind === "agenda" && a.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
    return next ?? g.find((a) => a.kind === "discussed") ?? g.find((a) => a.kind === "agenda") ?? g[0];
  };
  return [...groups.entries()]
    .map(([board, items]) => ({ board, items, lead: rank(items) }))
    .sort((a, b) => {
      const up = (x: BoardActivity) => (x.lead.kind === "agenda" && x.lead.date >= today ? 1 : 0);
      return up(b) - up(a) || (up(a) ? a.lead.date.localeCompare(b.lead.date) : b.lead.date.localeCompare(a.lead.date));
    });
}

/** A date n days from an ISO day. */
/** "What's next" for a topic with no step of its own: the soonest posted agenda it is on. */
export function agendaStep(activity: Activity[], today: string) {
  const a = activity.filter((x) => x.kind === "agenda" && x.date >= today).sort((x, y) => x.date.localeCompare(y.date))[0];
  return a ? { date: a.date, body: a.board, what: a.title ? `On the agenda: ${a.title}` : "On the agenda", past: false } : null;
}

export const shiftDay = (iso: string, days: number) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
