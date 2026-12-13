/**
 * The meeting page by stage (docs/meeting-page-design.md): before the meeting it helps you prepare (agenda item by
 * item, the packet pages behind each, the topics and what happened last time), after it says what happened.
 * The stage is worked out at render time from today and the documents the meeting has.
 */
import { q, TOWN } from "./db";
import type { IconName, StatusKind } from "./visual";

// ---------------- the preview (worker/towndigest/ai/preview.py, MeetingPreview) ----------------

export type PrepKind = "hearing" | "vote" | "discussion" | "presentation" | "report" | "appointment" | "minutes" | "routine" | "other";
export type PrepItem = {
  time: string | null; title: string; agenda_quote: string; kind: PrepKind; what: string; ask: string | null;
  history: string | null; public_input: boolean; decision_due: string | null; topic_id: string | null;
  packet: { page: number; what: string; quote: string }[];
};
export type MeetingPreview = {
  meeting_id: number; headline: string; start_time: string | null; location: string | null; remote: string | null;
  items: PrepItem[]; caveats: string[];
};

/** The preview, and whether it was written from the agenda and packet the meeting has now. */
export async function getMeetingPreview(meetingId: number) {
  const rows = await q<{ preview: MeetingPreview; source: string; provider: string | null; model: string | null; created_at: string }>(
    "SELECT preview, source, provider, model, created_at::text FROM meeting_previews WHERE meeting_id=$1", [meetingId]);
  return rows[0] ?? null;
}

/** Identity of an agenda item's kind: icon + word, never a status color (docs/visual-language.md). */
export const PREP_KIND: Record<PrepKind, { label: string; icon: IconName }> = {
  hearing: { label: "Public hearing", icon: "Megaphone" },
  vote: { label: "Vote", icon: "Gavel" },
  discussion: { label: "Discussion", icon: "MessagesSquare" },
  presentation: { label: "Presentation", icon: "Presentation" },
  report: { label: "Report", icon: "FileText" },
  appointment: { label: "Appointment", icon: "UserPlus" },
  minutes: { label: "Minutes", icon: "NotebookPen" },
  routine: { label: "Routine", icon: "ClipboardList" },
  other: { label: "Item", icon: "Circle" },
};

// ---------------- stage ----------------

export type Stage = "canceled" | "planning" | "agenda" | "packet" | "today" | "held" | "summarized";
export type StageStep = { key: string; label: string; state: "done" | "current" | "ahead" | "missed"; note?: string };

export const STAGE: Record<Stage, { label: string; kind: StatusKind; icon?: IconName; before: boolean; line: string }> = {
  canceled: { label: "Canceled", kind: "quiet", icon: "X", before: false, line: "This meeting was canceled." },
  planning: { label: "Scheduled", kind: "active", icon: "CalendarClock", before: true,
    line: "On the calendar, agenda not posted yet. Boards post it at least 48 hours ahead, not counting weekends and holidays (the state Open Meeting Law)." },
  agenda: { label: "Agenda posted", kind: "active", icon: "ListChecks", before: true, line: "The agenda is posted. A packet of supporting documents may follow." },
  packet: { label: "Agenda and packet posted", kind: "active", icon: "Files", before: true, line: "The agenda and the packet of supporting documents are posted." },
  today: { label: "Today", kind: "attention", icon: "Clock", before: true, line: "This meeting is today." },
  held: { label: "Summary coming", kind: "quiet", icon: "Hourglass", before: false,
    line: "The meeting has taken place. The summary follows once the video's captions are out, usually within a few days." },
  summarized: { label: "Summarized", kind: "done", before: false, line: "What happened, from the meeting video and documents." },
};

export function meetingStage(m: { meeting_date: string; status: string; docs: { kind: string }[] }, hasSummary: boolean, today: string) {
  const has = (k: string) => m.docs.some((d) => d.kind === k);
  const past = m.meeting_date < today;
  const stage: Stage = m.status === "canceled" ? "canceled"
    : hasSummary ? "summarized"
    : past ? "held"
    : m.meeting_date === today ? "today"
    : has("packet") ? "packet" : has("agenda") ? "agenda" : "planning";
  const steps: StageStep[] = [
    { key: "scheduled", label: "Scheduled", state: "done" },
    { key: "agenda", label: "Agenda", state: has("agenda") ? "done" : past ? "missed" : "ahead", note: has("agenda") ? undefined : past ? "none on file" : undefined },
    { key: "packet", label: "Packet", state: has("packet") ? "done" : past ? "missed" : "ahead", note: has("packet") || !past ? undefined : "none posted" },
    { key: "meeting", label: "Meeting", state: past ? "done" : "ahead" },
    { key: "summary", label: "Summary", state: hasSummary ? "done" : "ahead" },
    { key: "minutes", label: "Minutes", state: has("minutes") ? "done" : "ahead", note: has("minutes") ? undefined : past ? "approved at a later meeting" : undefined },
  ];
  if (stage !== "canceled") {
    const cur = stage === "today" ? steps.find((s) => s.key === "meeting") : steps.find((s) => s.state === "ahead");
    if (cur) cur.state = "current";
  }
  return { stage, steps };
}

// ---------------- context: topics, last time, the board's other meetings ----------------

export type LastTime = { meeting_id: number; date: string; board: string; idx: number; title: string; summary: string; outcome: string | null; next_step: string | null };
export type MeetingTopic = {
  topic_id: string; title: string; area_id: string | null; what_it_is: string | null;
  next_deadline: { date: string | null; what: string; body: string | null } | null;
  last: LastTime | null;
};

/** The topics on this meeting's agenda, packet or summary (aliases resolved), each with the latest meeting item on it
 *  before this meeting: "last time this came up" (this board's own last session on it first). */
export async function getMeetingTopics(meetingId: number, date: string, ids: (string | null | undefined)[], board: string): Promise<MeetingTopic[]> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = await q<MeetingTopic & { ord: number }>(
    `WITH asked AS (
       SELECT x.id, x.ord FROM unnest($3::text[]) WITH ORDINALITY AS x(id, ord)
       UNION ALL
       SELECT tm.topic_id, 1000 FROM topic_mentions tm
        WHERE tm.town_slug=$1 AND tm.status='accepted' AND tm.relevance='about'
          AND (tm.meeting_id=$2 OR tm.document_id IN (SELECT id FROM documents WHERE meeting_id=$2 AND kind IN ('agenda','packet')))),
     resolved AS (
       SELECT coalesce(a.topic_id, asked.id) AS topic_id, min(asked.ord) AS ord FROM asked
         LEFT JOIN topic_aliases a ON a.town_slug=$1 AND a.alias_id=asked.id GROUP BY 1)
     SELECT t.topic_id, t.title, t.area_id, t.data->>'what_it_is' AS what_it_is, t.data->'next_deadline' AS next_deadline, r.ord,
            (SELECT json_build_object('meeting_id', s.meeting_id, 'date', to_char(m.meeting_date,'YYYY-MM-DD'), 'board', b.name,
                    'idx', (x.n - 1)::int, 'title', it->>'title', 'summary', it->>'summary',
                    'outcome', it->'decision'->>'outcome', 'next_step', it->'decision'->>'next_step')
               FROM meeting_summaries s JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id
               CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
              WHERE s.town_slug=$1 AND m.meeting_date < $4::date AND s.meeting_id <> $2 AND it->'editor_removed' IS NULL
                AND (it->>'topic_id'=t.topic_id OR it->>'topic_id' IN (SELECT alias_id FROM topic_aliases WHERE town_slug=$1 AND topic_id=t.topic_id))
              -- This board's own last session on it (within six months) first: that is what continues tonight.
              ORDER BY (b.name = $5 AND m.meeting_date >= $4::date - 183) DESC, m.meeting_date DESC, x.n LIMIT 1) AS last
       FROM resolved r JOIN topics t ON t.town_slug=$1 AND t.topic_id=r.topic_id
      WHERE NOT t.hidden AND t.topic_id !~ '-general$'
      ORDER BY r.ord, t.title`,
    [TOWN, meetingId, wanted, date, board]);
  return rows.map(({ ord: _ord, ...t }) => t);
}

/** Resolve an alias to the topic id it now goes by (so an item's topic links to the live page). */
export function topicFor(topics: MeetingTopic[], id: string | null | undefined, aliases: Map<string, string>) {
  if (!id) return null;
  const real = aliases.get(id) ?? id;
  return topics.find((t) => t.topic_id === real) ?? null;
}

export async function getAliases(ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map<string, string>();
  const rows = await q<{ alias_id: string; topic_id: string }>(
    "SELECT alias_id, topic_id FROM topic_aliases WHERE town_slug=$1 AND alias_id = ANY($2::text[])", [TOWN, wanted]);
  return new Map(rows.map((r) => [r.alias_id, r.topic_id]));
}

export type BoardMeeting = { id: number; date: string; status: string; headline: string | null };

/** The board's meeting before and after this one (skipping canceled ones). */
export async function getBoardNeighbors(meetingId: number, board: string, date: string) {
  const rows = await q<BoardMeeting & { side: "prev" | "next" }>(
    `(SELECT 'prev' AS side, m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, m.status, s.summary->>'headline' AS headline
        FROM meetings m JOIN boards b ON b.id=m.board_id LEFT JOIN meeting_summaries s ON s.meeting_id=m.id
       WHERE m.town_slug=$1 AND b.name=$2 AND m.id<>$3 AND m.status<>'canceled' AND m.meeting_date < $4::date
       ORDER BY m.meeting_date DESC LIMIT 1)
     UNION ALL
     (SELECT 'next', m.id, to_char(m.meeting_date,'YYYY-MM-DD'), m.status, NULL
        FROM meetings m JOIN boards b ON b.id=m.board_id
       WHERE m.town_slug=$1 AND b.name=$2 AND m.id<>$3 AND m.status<>'canceled' AND m.meeting_date > $4::date
       ORDER BY m.meeting_date LIMIT 1)`,
    [TOWN, board, meetingId, date]);
  return { prev: rows.find((r) => r.side === "prev") ?? null, next: rows.find((r) => r.side === "next") ?? null };
}

export type OpenItem = { meeting_id: number; date: string; idx: number; title: string; next_step: string; decide_by: string | null };

/** Matters this board left open at its recent meetings (a next step, not yet voted): what may come back next. */
export async function getBoardOpenItems(board: string, before: string, days = 120) {
  return q<OpenItem>(
    `SELECT DISTINCT ON (coalesce(it->>'topic_id', it->>'title')) s.meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS date,
            (x.n - 1)::int AS idx, it->>'title' AS title, it->'decision'->>'next_step' AS next_step, it->'decision'->>'decide_by' AS decide_by
       FROM meeting_summaries s JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id
       CROSS JOIN LATERAL jsonb_array_elements(s.summary->'items') WITH ORDINALITY AS x(it, n)
      WHERE s.town_slug=$1 AND b.name=$2 AND m.meeting_date < $3::date AND m.meeting_date >= $3::date - $4::int
        AND it->'editor_removed' IS NULL AND it->'decision'->>'status' IN ('scheduled','discussed','deferred')
        AND coalesce(it->'decision'->>'next_step', '') <> ''
        AND coalesce(it->'decision'->>'decide_by', '9999') >= to_char($3::date - 14, 'YYYY-MM-DD')   -- not long past due
      ORDER BY coalesce(it->>'topic_id', it->>'title'), m.meeting_date DESC`,
    [TOWN, board, before, days]).then((r) => r.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8));
}

/** The agenda as posted, readable: layout runs of spaces folded, page markers and blank runs dropped. */
export function agendaLines(body: string | null | undefined): string[] {
  return (body ?? "").split("\n")
    .filter((l) => !/^--- page \d+/.test(l))
    .map((l) => l.replace(/\s{3,}/g, "  ·  ").replace(/^\s*·\s*/, "").trim())
    .filter((l, i, all) => l || (i > 0 && all[i - 1]));
}
