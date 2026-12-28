import "server-only";
import { cache } from "react";
import { shortBoardName } from "./board-order";
import { BOARD_NAMES } from "./board-names";
import { getBoardDates, getBoardDefsLive, getJointMeetings, getRosterSeats } from "./boards";
import { firstSentence } from "@/components/topic-bits";
import { q, TOWN } from "./db";

/** What a tile or a row on /boards says about one board. Plain values: the list is searched in the browser. */
export type BoardNews = {
  slug: string; name: string; area: string; key: number | null; /** The board it is a subcommittee of. */ parent: string | null;
  /** Newest meeting held, and the next one posted. */
  last: string | null; next: string | null;
  /** The newest summarized meeting's headline: older than `last` when that one has no summary yet. */
  headline: { text: string; date: string; meeting: number } | null;
  /** The next dated step of a topic this board has to act on. Not a posted meeting. */
  step: { date: string; what: string; topic: string } | null;
  seats: number; open: number;
  /** One line on what it is for: under its name in the groups, elsewhere when there is no headline. */
  about: string;
  /** Lowercase names, short names and the headline, for the search box. */
  find: string;
};

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();

/** Every board with its latest news and next step, in one round of queries (no AI). `today` is the town's date. */
export const getBoardNews = cache(async (today: string): Promise<BoardNews[]> => {
  const joint = await getJointMeetings();
  const [defs, dates, { seats }, heads, steps, names] = await Promise.all([
    getBoardDefsLive(), getBoardDates(), getRosterSeats(),
    q<{ slug: string; meeting: number; date: string; text: string }>(
      `SELECT DISTINCT ON (b.slug) b.slug, COALESCE(j.held_with, m.id) AS meeting, to_char(m.meeting_date,'YYYY-MM-DD') AS date,
              COALESCE(s.summary->>'news_headline', s.summary->>'headline') AS text
         FROM meetings m JOIN boards b ON b.id = m.board_id
         LEFT JOIN jsonb_to_recordset($3::jsonb) AS j(meeting_id int, held_with int) ON j.meeting_id = m.id
         JOIN meeting_summaries s ON s.meeting_id = COALESCE(j.held_with, m.id)
        WHERE m.town_slug=$1 AND m.status <> 'canceled' AND m.meeting_date <= $2
          AND COALESCE(s.summary->>'news_headline', s.summary->>'headline') IS NOT NULL
        ORDER BY b.slug, m.meeting_date DESC, m.id DESC`, [TOWN, today, JSON.stringify(joint)]),
    q<{ topic: string; date: string; body: string; what: string }>(
      `SELECT topic_id AS topic, data->'next_deadline'->>'date' AS date, data->'next_deadline'->>'body' AS body, data->'next_deadline'->>'what' AS what
         FROM topics WHERE town_slug=$1 AND NOT hidden AND status NOT IN ('closed','merged')
          AND data->'next_deadline'->>'date' >= $2 AND data->'next_deadline'->>'body' IS NOT NULL
        ORDER BY 2, 1`, [TOWN, today]),
    q<{ slug: string; name: string; aliases: string[] | null }>("SELECT slug, name, aliases FROM boards WHERE town_slug=$1", [TOWN]),
  ]);
  return defs.map((d) => {
    const mine = new Set(d.meeting_boards);
    const head = heads.filter((h) => mine.has(h.slug)).sort((a, b) => b.date.localeCompare(a.date))[0];
    const called = new Set([d.name, ...d.roster_names, ...names.filter((n) => mine.has(n.slug)).flatMap((n) => [n.name, ...(n.aliases ?? [])])].map(norm));
    const step = steps.find((s) => called.has(norm(s.body)));
    const at = dates.get(d.slug), on = seats.filter((s) => d.roster_names.includes(s.board_name));
    return {
      slug: d.slug, name: shortBoardName(d.name), area: d.area, key: d.key ?? null, parent: d.parent, last: at?.last ?? null, next: at?.next ?? null,
      headline: head ? { text: head.text, date: head.date, meeting: head.meeting } : null,
      step: step ? { date: step.date, what: step.what, topic: step.topic } : null,
      seats: on.length, open: on.filter((s) => s.vacant).length,
      about: firstSentence(d.charter?.charge ?? d.profile?.summary, 140) ?? "",
      find: norm([d.slug, ...called, ...(BOARD_NAMES[d.slug] ?? []), head?.text ?? ""].join(" ")),
    };
  });
});
