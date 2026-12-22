/**
 * The Headlines page (/headlines): meetings as stories, newest first, plus a Today card built from the day's agendas
 * and previews. Headlines come from `summary.news_headline` (worker/towndigest/ai/headlines.py), falling back to the
 * summary's sentence headline. Design: docs/headlines-and-navigation-design.md §3.
 */
import { shortBoardName } from "./board-order";
import { q, TOWN } from "./db";
import type { Decision, MeetingSummary, SummaryItem } from "./data";
import type { MeetingPreview, PrepItem } from "./meeting-page";

export type StoryItem = Pick<SummaryItem, "title" | "category" | "topic_id" | "kind" | "amounts"> & {
  decision: Pick<Decision, "status" | "vote" | "outcome" | "decide_by">;
};

export type StoryRow = {
  id: number; meeting_date: string; status: string; board: string; board_slug: string; priority: number;
  has_video: boolean; kinds: string[];
  /** Null: held, no summary yet. */
  summary: (Pick<MeetingSummary, "headline" | "summary" | "importance" | "deadlines" | "public_comment"> & {
    news_headline?: string; items: StoryItem[];
  }) | null;
};

export type When = "week" | "month" | "all";
export const WHEN_DAYS: Record<When, number | null> = { week: 7, month: 31, all: null };

/**
 * Held meetings, newest first. Summarized ones always; ones still waiting for a summary only from the last 14 days
 * (older ones may never get one: no minutes or video), never today's (the Today card has them), and not when
 * searching or filtering to votes.
 */
export async function getStories(opts: { board?: string | null; query?: string | null; days?: number | null; votes?: boolean;
  limit: number; offset: number }) {
  const query = opts.query?.trim() || null;
  return q<StoryRow>(
    `SELECT m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, m.status, b.name AS board, b.slug AS board_slug, b.priority,
            coalesce(array_length(m.video_urls, 1), 0) > 0 AS has_video,
            coalesce((SELECT array_agg(DISTINCT d.kind) FROM documents d WHERE d.meeting_id = m.id), '{}') AS kinds,
            CASE WHEN s.meeting_id IS NULL THEN NULL ELSE jsonb_build_object(
              'headline', s.summary->'headline', 'news_headline', s.summary->'news_headline', 'summary', s.summary->'summary',
              'importance', s.summary->'importance', 'deadlines', s.summary->'deadlines', 'public_comment', s.summary->'public_comment',
              'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
                  'title', it->'title', 'category', it->'category', 'topic_id', it->'topic_id', 'kind', it->'kind',
                  'amounts', it->'amounts', 'decision', jsonb_build_object('status', it->'decision'->'status', 'vote', it->'decision'->'vote',
                    'outcome', it->'decision'->'outcome', 'decide_by', it->'decision'->'decide_by')) ORDER BY o)
                FROM jsonb_array_elements(s.summary->'items') WITH ORDINALITY x(it, o) WHERE it->'editor_removed' IS NULL), '[]'::jsonb))
            END AS summary
       FROM meetings m JOIN boards b ON b.id = m.board_id
       LEFT JOIN meeting_summaries s ON s.meeting_id = m.id
      WHERE m.town_slug = $1 AND m.meeting_date <= current_date AND m.status <> 'canceled'
        AND ($2::text IS NULL OR b.slug = $2)
        AND ($3::int IS NULL OR m.meeting_date >= current_date - $3::int)
        AND (s.meeting_id IS NOT NULL OR ($4::text IS NULL AND NOT $5 AND m.meeting_date >= current_date - 14 AND m.meeting_date < current_date
             AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = m.id)))
        AND (NOT $5 OR EXISTS (SELECT 1 FROM jsonb_array_elements(s.summary->'items') it
                                WHERE it->'decision'->>'status' = 'voted' AND it->'editor_removed' IS NULL))
        AND ($4::text IS NULL OR to_tsvector('english', b.name || ' ' || coalesce(s.summary->>'news_headline','') || ' ' ||
                coalesce(s.summary->>'headline','') || ' ' || coalesce(s.summary->>'summary','') || ' ' ||
                coalesce((SELECT string_agg(coalesce(it->>'title','') || ' ' || coalesce(it->>'summary',''), ' ')
                            FROM jsonb_array_elements(s.summary->'items') it WHERE it->'editor_removed' IS NULL), ''))
             @@ websearch_to_tsquery('english', $4))
      ORDER BY m.meeting_date DESC, b.priority, b.name
      LIMIT $6 OFFSET $7`,
    [TOWN, opts.board ?? null, opts.days ?? null, query, !!opts.votes, opts.limit, opts.offset],
  );
}

/** Boards with summarized meetings in the last year, busiest first: the chips at the top of the page. */
export async function getStoryBoards() {
  return q<{ slug: string; name: string; priority: number; n: number }>(
    `SELECT b.slug, b.name, b.priority, count(*)::int AS n
       FROM meeting_summaries s JOIN meetings m ON m.id = s.meeting_id JOIN boards b ON b.id = m.board_id
      WHERE s.town_slug = $1 AND m.meeting_date >= current_date - 365
      GROUP BY b.slug, b.name, b.priority ORDER BY b.priority, count(*) DESC, b.name`,
    [TOWN],
  );
}

export type TodayMeeting = {
  id: number; meeting_date: string; status: string; board: string; board_slug: string; priority: number; zoom_time: string | null; zoom_url: string | null;
  preview: Pick<MeetingPreview, "headline" | "start_time" | "location"> & { items: Pick<PrepItem, "title" | "kind" | "public_input">[] } | null;
  has_agenda: boolean;
  /** What happened, once the meeting is summarized. */
  news: string | null;
};

/** Meetings on one day (the Today card), or from `date` to `until` (Home's week), with the preview's one-line "what
 *  it's about" and its votes and hearings. */
export async function getDayMeetings(date: string, until: string = date) {
  return q<TodayMeeting>(
    `SELECT m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date, m.status, b.name AS board, b.slug AS board_slug, b.priority,
            m.source_refs->'zoom'->>'time' AS zoom_time, m.source_refs->'zoom'->>'url' AS zoom_url,
            CASE WHEN p.meeting_id IS NULL THEN NULL ELSE jsonb_build_object(
              'headline', p.preview->'headline', 'start_time', p.preview->'start_time', 'location', p.preview->'location',
              'items', coalesce((SELECT jsonb_agg(jsonb_build_object('title', i->'title', 'kind', i->'kind', 'public_input', i->'public_input'))
                                   FROM jsonb_array_elements(p.preview->'items') i), '[]'::jsonb)) END AS preview,
            EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = m.id AND d.kind = 'agenda') AS has_agenda,
            coalesce(s.summary->>'news_headline', s.summary->>'headline') AS news
       FROM meetings m JOIN boards b ON b.id = m.board_id LEFT JOIN meeting_previews p ON p.meeting_id = m.id
       LEFT JOIN meeting_summaries s ON s.meeting_id = m.id
      WHERE m.town_slug = $1 AND m.meeting_date BETWEEN $2::date AND $3::date AND m.status <> 'canceled'
      ORDER BY m.meeting_date, b.priority, b.name`,
    [TOWN, date, until],
  );
}

/** The next day after `date` (within two weeks) with meetings, and which boards meet then. */
export async function getNextMeetingDay(date: string) {
  const rows = await q<{ d: string; boards: string[] }>(
    `SELECT to_char(m.meeting_date,'YYYY-MM-DD') AS d, array_agg(b.name ORDER BY b.priority, b.name) AS boards
       FROM meetings m JOIN boards b ON b.id = m.board_id
      WHERE m.town_slug = $1 AND m.meeting_date > $2::date AND m.meeting_date <= $2::date + 14 AND m.status <> 'canceled'
      GROUP BY m.meeting_date ORDER BY m.meeting_date LIMIT 1`,
    [TOWN, date],
  );
  return rows[0] ?? null;
}

// ---------------- the story's facts (no AI: read off the summary) ----------------

const voteCount = (v: string | null) => (v ? /^\s*(\d+\s*[-–]\s*\d+(?:\s*[-–]\s*\d+)?)/.exec(v)?.[1].replace(/\s+/g, "") ?? null : null);

export type StoryFacts = {
  title: string; dek: string; size: "lead" | "card" | "line";
  vote: { title: string; count: string | null; vote: string | null } | null; votes: number;
  money: { amount: number; label: string; estimate: boolean } | null;
  next: { date: string; what: string } | null;
  spoke: number;
  topics: string[];
};

/** What a story card shows: headline, the start of the summary, and up to four facts. */
export function storyFacts(r: StoryRow, today: string): StoryFacts | null {
  const s = r.summary;
  if (!s) return null;
  const items = s.items ?? [];
  const voted = items.filter((it) => it.decision?.status === "voted");
  const main = voted.find((it) => it.category !== "nice" && voteCount(it.decision.vote)) ?? voted.find((it) => it.category !== "nice") ?? null;
  // Money comes from the story the headline tells, never from a bigger figure elsewhere in the meeting: the item
  // whose title shares the most words with the headline (its lead item), else the main vote. Never small change.
  const title = (s.news_headline || s.headline || "").trim();
  const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []));
  const hw = words(title);
  const overlap = (it: StoryItem) => [...words(it.title ?? "")].filter((w) => hw.has(w)).length;
  const leadItem = items.filter((it) => it.category !== "nice").reduce<StoryItem | null>((best, it) =>
    overlap(it) >= 2 && (!best || overlap(it) > overlap(best)) ? it : best, null);
  const biggest = (it: StoryItem | null) => {
    const xs = (it?.amounts ?? []).filter((a) => a.amount_usd >= 10_000);
    return xs.length ? xs.reduce((p, x) => (x.amount_usd > p.amount_usd ? x : p)) : null;
  };
  const top = biggest(leadItem) ?? biggest(main);
  const money = top ? { amount: top.amount_usd, label: top.label, estimate: top.is_estimate } : null;
  // Next: the soonest decision this meeting set up; a deadline only when no item has one.
  const ahead = (d?: string | null) => !!d && d >= today;
  const decisions = items.filter((it) => ahead(it.decision?.decide_by)).map((it) => ({ date: it.decision.decide_by!, what: it.title }));
  const deadlines = (s.deadlines ?? []).filter((d) => ahead(d.date)).map((d) => ({ date: d.date!, what: d.what }));
  const dates = (decisions.length ? decisions : deadlines).sort((a, b) => a.date.localeCompare(b.date));
  const topics = [...new Set(items.filter((it) => it.category !== "nice" && it.topic_id).map((it) => it.topic_id))].slice(0, 3);
  const importance = s.importance ?? "low";
  return {
    title, dek: s.summary ?? "",
    size: routine(s) ? "line" : importance === "high" ? "lead" : importance === "medium" ? "card" : "line",
    vote: main ? { title: main.title, count: voteCount(main.decision.vote), vote: main.decision.vote } : null,
    votes: voted.length,
    money,
    next: dates[0] ?? null,
    spoke: s.public_comment?.count ?? 0,
    topics,
  };
}

/**
 * A meeting with nothing to report: talks held in closed session, or only an agenda on record. Its summary may still
 * be rated medium (the topic matters), but as a story it is one line, so a run of them doesn't fill the page.
 */
export function routine(s: NonNullable<StoryRow["summary"]>) {
  const text = `${s.news_headline ?? ""} ${s.headline ?? ""} ${s.summary ?? ""}`.toLowerCase();
  const hidden = /executive session|closed session|behind closed doors|closed-door/.test(text);
  const agendaOnly = /only (has |the )?(the )?agenda|no minutes|minutes (are|were) not (yet )?posted|has only an agenda/.test(text);
  const news = (s.items ?? []).some((it) => it.category !== "nice" && it.decision?.status === "voted"
    && !/executive session|closed session/i.test(it.title ?? ""));
  return (hidden || agendaOnly) && !news;
}

/** The first sentence or two of a summary, about `max` characters, ending on a sentence where possible. */
export function lede(text: string, max = 220) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

/** Does the headline open with the board's own name (full, short, or without "Southborough")? Then the page shows the
 *  board's icon beside the headline instead of its name above it. */
export function namesBoard(board: string, title: string) {
  const t = title.toLowerCase();
  return [board, shortBoardName(board), board.replace(/^southborough\s+/i, "")]
    .some((n) => n.length > 2 && t.startsWith(n.toLowerCase()));
}
