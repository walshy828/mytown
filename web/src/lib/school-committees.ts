import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";
import { routine } from "./headlines";
import type { IconName } from "./visual";

/**
 * What the school committees are doing (docs/visual-language.md §13): their summarized meetings, the presentations and
 * memos in their packets, and what other boards said about the schools. No AI: headlines and items are read off the
 * meeting summaries, papers off meeting previews and the packets' own title pages.
 */

/** Every board that is a school body: both committees, their joint meetings and subcommittees, the building committee. */
const SCHOOL_BODY = `(b.slug IN ('school-committee','regional-school-committee','combined-school-committees','esbc') OR b.slug LIKE 'ssc-%' OR b.slug LIKE 'rsc-%')`;
/** How far back the pages look. Long enough that a summer without meetings still shows the spring's last ones. */
const DAYS = 120;
export const isRegionalBody = (slug: string) => slug === "regional-school-committee" || slug.startsWith("rsc-");
export const isJointBody = (slug: string) => slug === "combined-school-committees";

export type CommitteeItem = {
  /** Its place in the summary, for `/meetings/<id>?item=N`. */ idx: number;
  title: string; topic_id: string | null; category: string | null; kind: string | null;
  status: string | null; vote: string | null; decide_by: string | null;
};
export type CommitteeStory = { id: number; date: string; board: string; board_slug: string; title: string; summary: string; items: CommitteeItem[] };

type Row = Omit<CommitteeStory, "title"> & { news: string | null; headline: string | null };

const ITEMS = `(SELECT coalesce(jsonb_agg(jsonb_build_object('idx', o - 1, 'title', it->'title', 'topic_id', it->'topic_id', 'category', it->'category',
    'kind', it->'kind', 'status', it->'decision'->'status', 'vote', it->'decision'->'vote', 'decide_by', it->'decision'->'decide_by') ORDER BY o), '[]'::jsonb)
  FROM jsonb_array_elements(s.summary->'items') WITH ORDINALITY x(it, o) WHERE it->'editor_removed' IS NULL)`;

/** Summarized meetings of the school bodies, newest first. Ones known only from their agenda have no news and stay out. */
export const getCommitteeStories = cache(async (): Promise<CommitteeStory[]> => {
  const rows = await q<Row>(
    `SELECT m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, b.slug AS board_slug,
            s.summary->>'news_headline' AS news, s.summary->>'headline' AS headline, coalesce(s.summary->>'summary','') AS summary, ${ITEMS} AS items
       FROM meetings m JOIN boards b ON b.id = m.board_id JOIN meeting_summaries s ON s.meeting_id = m.id
      WHERE m.town_slug = $1 AND m.status <> 'canceled' AND ${SCHOOL_BODY}
        AND m.meeting_date BETWEEN current_date - ${DAYS} AND current_date
      ORDER BY m.meeting_date DESC, b.priority, m.id DESC`,
    [TOWN],
  ).catch(() => []);
  return rows.flatMap(({ news, headline, ...r }) => {
    const title = (news || headline || "").trim();
    // Joint meetings carry Northborough's own votes too; those aren't ours.
    const items = r.items.filter((i) => !/not a southborough vote/i.test(i.title));
    const asSummary = { headline: headline ?? "", news_headline: news ?? "", summary: r.summary, items: r.items.map((i) => ({ ...i, decision: { status: i.status } })) };
    if (!title || !items.length || routine(asSummary as unknown as Parameters<typeof routine>[0])) return [];
    return [{ ...r, title, items }];
  });
});

export type OtherItem = CommitteeItem & { meeting_id: number; date: string; board: string; board_slug: string };

/** What the town's other boards said about a school topic (the Select Board on the school budget, the capital committee on Neary). */
export const getOtherBoardItems = cache(async (): Promise<OtherItem[]> => q<OtherItem>(
  `SELECT m.id AS meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, b.slug AS board_slug, (o - 1)::int AS idx,
          it->>'title' AS title, it->>'topic_id' AS topic_id, it->>'category' AS category, it->>'kind' AS kind,
          it->'decision'->>'status' AS status, it->'decision'->>'vote' AS vote, it->'decision'->>'decide_by' AS decide_by
     FROM meetings m JOIN boards b ON b.id = m.board_id JOIN meeting_summaries s ON s.meeting_id = m.id
     CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY x(it, o)
     JOIN topics t ON t.town_slug = m.town_slug AND t.topic_id = it->>'topic_id' AND NOT t.hidden
    WHERE m.town_slug = $1 AND m.status <> 'canceled' AND NOT ${SCHOOL_BODY} AND it->'editor_removed' IS NULL
      AND (t.area_id = 'schools' OR 'schools' = ANY(t.also_area_ids)) AND m.meeting_date BETWEEN current_date - ${DAYS} AND current_date
    ORDER BY m.meeting_date DESC, b.priority, o`,
  [TOWN],
).catch(() => []));

// ---------------- papers: the presentations, memos and plans in the packets ----------------

export type PaperKind = "slides" | "memo" | "plan" | "report";
export const PAPER: Record<PaperKind, { icon: IconName; word: string }> = {
  slides: { icon: "Presentation", word: "Slides" }, memo: { icon: "FileText", word: "Memo" },
  plan: { icon: "Milestone", word: "Plan" }, report: { icon: "BookOpen", word: "Report" },
};
export type Paper = { document_id: number; page: number; title: string; kind: PaperKind; date: string; board: string; board_slug: string };

const fyWords = (s: string) => s.replace(/\bFY\s?'?(?:20)?(\d{2})\b/g, "FY$1");

/** What a packet page starts, read off its own words; null for a page in the middle of something, or routine paperwork. */
export function paperOf(text: string): { title: string; kind: PaperKind } | null {
  const flat = text.replace(/\s+/g, " ").trim();
  if (/^memorandum\s+to:/i.test(flat)) {
    const re = /^\s*Re:[ \t]*(\S.*)$/im.exec(text)?.[1].trim();
    return re && !/personnel|donation|transfer|warrant/i.test(re) ? { title: fyWords(re), kind: "memo" } : null;
  }
  const deck = text.length < 600 && /presentation to:/i.test(text) ? /FY\s?\d{4}\s+\w+\s+Budget/i.exec(flat)?.[0] : null;
  if (deck) return { title: fyWords(deck), kind: "slides" };
  const improve = text.length < 600 ? /^([A-Z][\w. ]{2,40}? School) (?:School )?Improvement Plan/.exec(flat)?.[1] : null;
  if (improve) return { title: `${improve} improvement plan`, kind: "plan" };
  if (text.length < 600 && /enrollment projection report/i.test(flat) && /copyright/i.test(flat)) return { title: "Enrollment projections, next ten years", kind: "report" };
  if (/^[A-Z -]+ FY ?\d{4} ?- ?FY ?\d{4} FACILITIES CAPITAL PLAN/.test(flat)) return { title: "Ten-year building and capital plan", kind: "plan" };
  const pri = /^(?:SOUTHBOROUGH SCHOOL COMMITTEE|NORTHBOROUGH-SOUTHBOROUGH REGIONAL SCHOOL DISTRICT) FY ?(\d{2,4})\b.{0,20}BUDGET PRIORITIES/i.exec(flat)?.[1];
  if (pri) return { title: `FY${pri.slice(-2)} budget priorities`, kind: "plan" };
  return null;
}

type PageRow = { document_id: number; page: number; text: string; date: string; board: string; board_slug: string };
type PreviewRow = { document_id: number; date: string; board: string; board_slug: string; items: { title: string; kind: string; topic_id: string | null; packet: { page: number }[] }[] };

/** Business every meeting has. Not something to sit down and read. */
const ROUTINE = /minutes|donation|line item|spending report|revenue|personnel|bills|payroll|principal.s report|student representative|budget calendar|enrollment, actual|agreement for/i;

/**
 * Papers worth opening, newest first, one row for each: the monthly roof memo shows once, at its latest. A packet whose
 * meeting has an agenda guide uses the guide's titles and pages; the others go by their title pages (`paperOf`).
 */
export const getCommitteePapers = cache(async (): Promise<Paper[]> => {
  const [pages, previews] = await Promise.all([
    q<PageRow>(
      `SELECT DISTINCT ON (d.id, c.page) d.id::int AS document_id, c.page, left(c.text, 700) AS text, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, b.slug AS board_slug
         FROM documents d JOIN meetings m ON m.id = d.meeting_id JOIN boards b ON b.id = m.board_id JOIN doc_chunks c ON c.document_id = d.id
        WHERE m.town_slug = $1 AND m.status <> 'canceled' AND ${SCHOOL_BODY} AND d.kind = 'packet' AND c.page IS NOT NULL
          AND m.meeting_date BETWEEN current_date - ${DAYS} AND current_date + 30
        ORDER BY d.id, c.page, c.seq`, [TOWN]).catch(() => []),
    q<PreviewRow>(
      `SELECT d.id::int AS document_id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, b.slug AS board_slug, p.preview->'items' AS items
         FROM meeting_previews p JOIN meetings m ON m.id = p.meeting_id JOIN boards b ON b.id = m.board_id
         JOIN LATERAL (SELECT id FROM documents WHERE meeting_id = m.id AND kind = 'packet' ORDER BY id DESC LIMIT 1) d ON true
        WHERE m.town_slug = $1 AND m.status <> 'canceled' AND ${SCHOOL_BODY} AND m.meeting_date BETWEEN current_date - ${DAYS} AND current_date + 30`,
      [TOWN]).catch(() => []),
  ]);
  const guided = previews.flatMap(({ items, ...m }) => items.flatMap((i): Paper[] => {
    const page = i.packet?.[0]?.page;
    if (!page || page < 3 || ROUTINE.test(i.title) || !["presentation", "report", "discussion", "vote"].includes(i.kind)) return [];
    return [{ ...m, page, title: i.title, kind: i.kind === "presentation" ? "slides" : /capital plan|budget priorities/i.test(i.title) ? "plan" : "report" }];
  }));
  const hasGuide = new Set(guided.map((p) => p.document_id));
  const read = pages.filter((p) => !hasGuide.has(p.document_id)).flatMap(({ text, ...p }): Paper[] => {
    const is = paperOf(text);
    return is ? [{ ...p, ...is }] : [];
  });
  // In one packet: the budget and the capital plan, then other slides and plans, then reports and memos.
  const rank: Record<PaperKind, number> = { slides: 1, plan: 1, report: 2, memo: 3 };
  const weight = (p: Paper) => (p.kind !== "memo" && /budget|capital/i.test(p.title) ? 0 : rank[p.kind]);
  const year = (p: Paper) => Number(/FY(\d{2})/.exec(p.title)?.[1] ?? 0);
  const seen = new Set<string>();
  return [...guided, ...read]
    .sort((a, b) => b.date.localeCompare(a.date) || weight(a) - weight(b) || year(b) - year(a) || a.page - b.page)
    .filter((p) => {
      // Without the year, so next year's priorities replace this year's.
      const key = `${isRegionalBody(p.board_slug)}|${p.title.toLowerCase().replace(/\bfy\d\d\b/g, "").replace(/[^a-z0-9]+/g, " ").trim()}`;
      return !seen.has(key) && !!seen.add(key);
    });
});
