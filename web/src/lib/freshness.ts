import "server-only";
/**
 * What AI-written text is behind the record (docs/freshness-and-connections-design.md §6): the `ai_freshness` view
 * (migration 0051) plus board profiles from the board files. Same rules as worker/towndigest/freshness.py; keep in step
 * (FIVE, ALERT_AFTER_DAYS, ALERT_DECISION_DAYS, PROFILE_AFTER_MEETINGS).
 */
import { getBoardDefsLive } from "./boards";
import { q, TOWN } from "./db";

export type Behind = {
  kind: "summary" | "preview" | "dossier" | "story" | "roadmap" | "board_profile";
  key: string; title: string; href: string; written_at: string | null; behind: number; since: string | null;
  detail: string; rank: number | null; next_date: string | null;
  /** Matters now and behind for over a week: a Five topic, or a decision within 7 days. */
  urgent: boolean; why: string | null;
};

const FIVE = 5, ALERT_AFTER_DAYS = 7, ALERT_DECISION_DAYS = 7, PROFILE_AFTER_MEETINGS = 3;

export const KIND_LABEL: Record<Behind["kind"], string> = {
  summary: "Meeting summary", preview: "Meeting preview", dossier: "Topic page", story: "Topic story",
  roadmap: "Decision path", board_profile: "Board profile",
};

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

export async function getBehind(): Promise<Behind[]> {
  const rows = await q<Omit<Behind, "urgent" | "why">>(
    `SELECT kind, key, title, href, written_at::text, behind, since::text, detail, rank, next_date
       FROM ai_freshness WHERE town_slug=$1 ORDER BY rank NULLS LAST, since`, [TOWN]);
  const boards = (await getBoardDefsLive()).filter((b) => b.profile && b.profile.by !== "human" && b.profile.as_of && b.meeting_boards.length);
  const counts = boards.length ? await q<{ slug: string; n: number; since: string | null }>(
    `SELECT x.slug, count(*)::int AS n, to_char(min(m.meeting_date),'YYYY-MM-DD') AS since
       FROM unnest($2::text[], $3::text[], $4::date[]) AS x(slug, boards, as_of)
       JOIN boards bo ON bo.town_slug=$1 AND bo.slug = ANY(string_to_array(x.boards, ','))
       JOIN meetings m ON m.board_id=bo.id AND m.meeting_date > x.as_of
       LEFT JOIN joint_meetings jm ON jm.meeting_id=m.id
       JOIN meeting_summaries s ON s.meeting_id=coalesce(jm.held_with, m.id)
      GROUP BY x.slug`,
    [TOWN, boards.map((b) => b.slug), boards.map((b) => b.meeting_boards.join(",")), boards.map((b) => b.profile!.as_of!)]) : [];
  const n = new Map(counts.map((c) => [c.slug, c]));
  const profiles: Omit<Behind, "urgent" | "why">[] = boards.flatMap((b) => {
    const c = n.get(b.slug);
    return c && c.n >= PROFILE_AFTER_MEETINGS ? [{ kind: "board_profile" as const, key: b.slug, title: b.name, href: `/boards/${b.slug}`,
      written_at: b.profile!.as_of!, behind: c.n, since: c.since, detail: `${c.n} summarized meetings since`, rank: null, next_date: null }] : [];
  });
  const today = day(0), soon = day(ALERT_DECISION_DAYS), weekAgo = Date.now() - ALERT_AFTER_DAYS * 86400000;
  return [...rows, ...profiles].map((r) => {
    const topic = r.kind === "dossier" || r.kind === "story" || r.kind === "roadmap";
    const five = r.rank != null && r.rank <= FIVE;
    const deciding = !!r.next_date && r.next_date.slice(0, 10) >= today && r.next_date.slice(0, 10) <= soon;
    const urgent = topic && (five || deciding) && !!r.since && new Date(r.since).getTime() < weekAgo;
    return { ...r, urgent, why: urgent ? (five ? `in the Five (#${r.rank})` : `decision due ${r.next_date!.slice(0, 10)}`) : null };
  });
}

export type SliceTopic = {
  topic_id: string; title: string; rank: number | null; tier: string; layers: string[]; jump: string[];
  tokens: number; why: string[]; wait?: string;
};
export type Tonight = {
  date: string; allowance: { daily_tokens: number; auto_tiers: string[] }; tokens: number; queue: number;
  topics: SliceTopic[]; ask: SliceTopic[]; waiting: SliceTopic[];
};

/** Tonight's slice of topic rewrites, as the nightly `freshness` step stored it (worker freshness.tonight). */
export async function getTonight(): Promise<Tonight | null> {
  const [r] = await q<{ value: Tonight }>(`SELECT value FROM app_settings WHERE town_slug=$1 AND key='freshness_tonight'`, [TOWN]);
  return r?.value ?? null;
}
