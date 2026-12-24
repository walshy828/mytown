import "server-only";
/**
 * When one board's meeting names another (docs/board-mentions-design.md). Rows come from `board_mentions` (migration
 * 0055, rebuilt nightly by worker/towndigest/board_mentions.py); whether the named board took it up is worked out here,
 * live, from its own later meeting items and posted agendas on the same topic.
 */
import { cache } from "react";
import { getBoardDef, getBoardDefsLive, getJointMeetings } from "./boards";
import { q, TOWN } from "./db";
import type { IconName } from "./visual";

export type MentionKind = "handed" | "waiting" | "review" | "question" | "concern" | "info" | "member" | "mention";

/** Word and icon per kind, written from the named board's side. `asks` kinds expect the named board to act. */
export const MENTION_KIND: Record<MentionKind, { word: string; icon: IconName; asks: boolean; means: string }> = {
  handed: { word: "Sent to it", icon: "ArrowRight", asks: true, means: "The decision or next step goes to this board" },
  waiting: { word: "Waiting on it", icon: "Hourglass", asks: true, means: "Their work waits on something from this board" },
  review: { word: "Needs its review", icon: "Gavel", asks: true, means: "This board is to review, approve, vote or weigh in" },
  question: { word: "Question for it", icon: "CircleHelp", asks: true, means: "A question asked about or of this board" },
  concern: { word: "Concern raised", icon: "CircleAlert", asks: true, means: "A worry about coordination, information or process that involves this board" },
  member: { word: "Its member spoke there", icon: "Users", asks: false, means: "A member, chair or liaison of this board spoke at their meeting" },
  info: { word: "Shared information", icon: "FileText", asks: false, means: "A report, plan or figures from or about this board came up" },
  mention: { word: "Named", icon: "MessagesSquare", asks: false, means: "This board was named, with no ask" },
};
export const KIND_ORDER: MentionKind[] = ["handed", "waiting", "review", "question", "concern", "member", "info", "mention"];

export type Mention = {
  id: number; kind: MentionKind; source: "summary" | "agenda"; from: string; fromName: string; fromHref: string | null;
  meeting_id: number; item_idx: number | null; date: string; title: string | null; sentence: string;
  topic_id: string | null; topic_title: string | null; start_s: number | null; video: string | null;
  /** The named board's first meeting on the same topic after the mention (within 180 days), if any. */
  takenUp: { meeting_id: number; date: string; how: "discussed" | "agenda" } | null;
};

const bodyName = (slug: string) => slug === "town-meeting" ? "Town Meeting" : getBoardDef(slug)?.name ?? slug.replace(/-/g, " ");

/** Every mention of a board in the last two years, newest first. A session it sat in with the other board is its own meeting, not a mention. */
export const getBoardMentions = cache(async (slug: string): Promise<Mention[]> => {
  const def = (await getBoardDefsLive()).find((b) => b.slug === slug);
  const meetingBoards = def?.meeting_boards ?? [slug];
  const own = (await getJointMeetings()).filter((j) => meetingBoards.includes(j.board)).map((j) => j.held_with);
  const rows = await q<Omit<Mention, "fromName" | "fromHref" | "takenUp" | "from"> & {
    from_board: string; up_meeting: number | null; up_date: string | null; up_how: "discussed" | "agenda" | null;
  }>(
    `SELECT bm.id, bm.kind, bm.source, bm.from_board, bm.meeting_id, bm.item_idx, to_char(bm.event_date,'YYYY-MM-DD') AS date,
            s.summary->'items'->bm.item_idx->>'title' AS title, bm.sentence, bm.topic_id, t.title AS topic_title, bm.start_s,
            (SELECT d.meta->>'video_id' FROM documents d WHERE d.meeting_id = bm.meeting_id AND d.kind = 'transcript'
                AND NOT (d.meta ? 'superseded_by') AND d.meta ? 'video_id' ORDER BY d.id LIMIT 1) AS video,
            up.meeting_id AS up_meeting, up.date AS up_date, up.how AS up_how
       FROM board_mentions bm
       LEFT JOIN meeting_summaries s ON s.meeting_id = bm.meeting_id
       LEFT JOIN topics t ON t.town_slug = bm.town_slug AND t.topic_id = bm.topic_id
       LEFT JOIN LATERAL (
         SELECT x.meeting_id, to_char(x.d,'YYYY-MM-DD') AS date, x.how FROM (
           SELECT tm.meeting_id, m.meeting_date AS d, 'discussed' AS how
             FROM topic_mentions tm JOIN meetings m ON m.id = tm.meeting_id JOIN boards b ON b.id = m.board_id
            WHERE tm.topic_id = bm.topic_id AND tm.source = 'meeting_item' AND tm.status = 'accepted' AND b.slug = ANY($3)
              AND m.meeting_date > bm.event_date AND m.meeting_date <= bm.event_date + 180
           UNION ALL
           SELECT al.meeting_id, m.meeting_date, 'agenda'
             FROM agenda_links al JOIN meetings m ON m.id = al.meeting_id JOIN boards b ON b.id = m.board_id
            WHERE al.topic_id = bm.topic_id AND b.slug = ANY($3) AND m.status <> 'canceled'
              AND m.meeting_date > bm.event_date AND m.meeting_date <= bm.event_date + 180
         ) x ORDER BY x.d, x.how LIMIT 1) up ON bm.topic_id IS NOT NULL
      WHERE bm.town_slug = $1 AND bm.board_slug = $2 AND bm.event_date >= current_date - 730
        AND bm.meeting_id <> ALL($4::int[])
      ORDER BY bm.event_date DESC, bm.id`, [TOWN, slug, meetingBoards, own]);
  return rows.map(({ from_board, up_meeting, up_date, up_how, ...r }) => ({
    ...r, from: from_board, fromName: bodyName(from_board),
    fromHref: from_board !== "town-meeting" && getBoardDef(from_board) ? `/boards/${from_board}` : null,
    takenUp: up_meeting && up_date && up_how ? { meeting_id: up_meeting, date: up_date, how: up_how } : null,
  }));
});

/** Where a mention lives: the summary item on the meeting page, or the posted agenda. */
export const mentionHref = (m: Mention) =>
  m.source === "summary" && m.item_idx != null ? `/meetings/${m.meeting_id}?item=${m.item_idx}` : `/meetings/${m.meeting_id}#agenda`;

/** A board gets this long to take something up before the page says there's no sign it did. */
export const GRACE_DAYS = 21;
const daysBefore = (today: string, n: number) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);

/** An ask whose follow-through can be tracked: it has a topic, and came from a board (Town Meeting's votes are not asks). */
export const tracked = (m: Mention) => MENTION_KIND[m.kind].asks && !!m.topic_id && m.from !== "town-meeting";

/** A tracked ask that wasn't taken up and is older than the grace period (and, with `within`, no older than that). */
export const noSignYet = (m: Mention, today: string, within?: number) =>
  tracked(m) && !m.takenUp && m.date < daysBefore(today, GRACE_DAYS) && (within == null || m.date >= daysBefore(today, within));

export type MentionCounts = { total: number; asks: number; takenUp: number; open: number; boards: number };

/** Past mentions (not upcoming agenda lines) in the last `days` days, counted. */
export function countMentions(list: Mention[], today: string, days = 365): MentionCounts {
  const since = daysBefore(today, days);
  const past = list.filter((m) => m.date >= since && m.date <= today);
  const asks = past.filter(tracked);
  return {
    total: past.length, asks: asks.length, takenUp: asks.filter((m) => m.takenUp).length,
    open: asks.filter((m) => noSignYet(m, today)).length, boards: new Set(past.map((m) => m.from)).size,
  };
}
