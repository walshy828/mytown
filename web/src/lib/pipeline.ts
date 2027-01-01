import "server-only";
import { q, TOWN } from "./db";
import { getCatalogProgress, getOcrQueue } from "./catalog";
import { getAiBudget, sumBucket, TIERS } from "./ai-budget";
import { readSchedules, type SavedSchedules, scheduledSteps, runs } from "./schedule-shape";
import { fmtAgo } from "./sources";
import { getFlagged, getOutputs } from "./transcripts-admin";

/** The steps the worker runs nightly by default (worker/towndigest/enrich.py NIGHTLY); keep in step. */
export const NIGHTLY_DEFAULT = ["roles", "summaries", "headlines", "previews", "agenda-links", "links", "projects", "related", "match", "rank", "radar", "school-five", "budget", "freshness"];

type RunRow = { id: number; started_at: string; finished_at: string | null; status: string; err: number; counts: Record<string, number> | null };

export type Stage = {
  id: string;
  label: string;
  /** Ids of the stages to finish first for this one's result to be complete, and why. */
  needs: string[];
  note: string;
  /** Plain words: what is done and when it last ran. */
  done: string;
  last: string | null;
  /** How many are waiting (null = not a queue). */
  waiting: number | null;
  waitingNote?: string;
  /** Shown instead when nothing is waiting. */
  clearNote?: string;
  /** Low-impact items: not part of `waiting`, worth doing only with tokens to spare. */
  optional?: number;
  /** Who moves it forward: the app on its own, a button in the app, or Claude Code. */
  who: "auto" | "nightly" | "app" | "claude";
  how: string;
  /** Text to paste into Claude Code. */
  prompt?: string;
  href?: string;
  problem?: string;
};

export type Pipeline = {
  stages: Stage[];
  ingested: { last: string | null; h24: number; d7: number };
  lastCollect: RunRow | null;
  /** The last enrichment that ran the whole list (one that ranked), and any shorter run since. */
  lastEnrich: RunRow | null;
  laterEnrich: (RunRow & { sources: string[] }) | null;
  /** Collection runs since the last scheduled or Run now one: custom dates, backfills, command line. */
  otherRuns: { n: number; bad: number };
  scheduleSteps: string[];
  missingSteps: string[];
  digest: { enabled: boolean; last: string | null };
  schedule: { collect: boolean; enrich: boolean };
};

const one = async (sql: string, args: unknown[] = []) => Number((await q<{ n: string }>(sql, [TOWN, ...args]))[0]?.n ?? 0);

/** A meeting held with minutes or a transcript and no summary. */
const UNSUMMARIZED = `FROM meetings m WHERE m.town_slug=$1 AND m.status='held'
  AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind IN ('transcript','minutes'))
  AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)`;
/** The nightly summaries step looks back this far (worker ai/pipeline.summarize_step). */
const NIGHTLY_SUMMARY_DAYS = 21;

const RUN_COLS = `id, started_at::text, finished_at::text, status, jsonb_array_length(coalesce(errors,'[]'::jsonb)) AS err, counts`;

export async function getPipeline(): Promise<Pipeline> {
  const [cat, ocr, lastCollect, lastEnrich, laterEnrich, stepRuns, sched, digest, ingest, ai, flagged, outputs] = await Promise.all([
    getCatalogProgress(), getOcrQueue(),
    q<RunRow>(`SELECT ${RUN_COLS} FROM runs WHERE town_slug=$1 AND trigger IN ('schedule','manual') AND status <> 'running'
                  AND sources <> ARRAY['documents']
                  AND coalesce(options->>'kind','') <> 'enrich' ORDER BY id DESC LIMIT 1`, [TOWN]),
    q<RunRow>(`SELECT ${RUN_COLS} FROM runs WHERE town_slug=$1 AND options->>'kind'='enrich' AND status <> 'running'
                  AND 'rank' = ANY(sources) ORDER BY id DESC LIMIT 1`, [TOWN]),
    q<RunRow & { sources: string[] }>(`SELECT ${RUN_COLS}, sources FROM runs WHERE town_slug=$1 AND options->>'kind'='enrich'
                  AND status <> 'running' ORDER BY id DESC LIMIT 1`, [TOWN]),
    q<{ step: string; at: string; counts: Record<string, number> | null }>(
      `SELECT DISTINCT ON (x.step) x.step, r.started_at::text AS at, r.counts FROM runs r, unnest(r.sources) AS x(step)
        WHERE r.town_slug=$1 AND r.options->>'kind'='enrich' AND r.status <> 'running' ORDER BY x.step, r.id DESC`, [TOWN]),
    q<{ value: SavedSchedules }>(
      `SELECT value FROM app_settings WHERE town_slug=$1 AND key='schedules'`, [TOWN]),
    q<{ last: string | null }>(`SELECT max(created_at)::text AS last FROM digests WHERE town_slug=$1`, [TOWN]),
    q<{ last: string | null; h24: number; d7: number }>(
      `SELECT max(fetched_at)::text AS last, count(*) FILTER (WHERE fetched_at > now() - interval '24 hours')::int AS h24,
              count(*) FILTER (WHERE fetched_at > now() - interval '7 days')::int AS d7 FROM documents WHERE town_slug=$1`, [TOWN]),
    getAiBudget(), getFlagged(), getOutputs(),
  ]);

  const [needIndex, needCards, toJudge, needPage, noText, oldNoSummary, noSummary, proposals, cards, noHeadline, noPreview,
    newPosts, linkCount] = await Promise.all([
    // school newsletters and replaced captions are never indexed (worker sweep.chunk_documents)
    one(`SELECT count(*) AS n FROM documents d LEFT JOIN doc_chunk_state s ON s.document_id=d.id
          WHERE d.town_slug=$1 AND length(coalesce(d.body,'')) >= 40 AND d.kind <> 'school_post' AND NOT (d.meta ? 'superseded_by')
            AND NOT (d.meta ? 'copy_of') AND (s.document_id IS NULL OR s.body_md5 <> md5(d.body) OR s.version < 2)`),
    one(`SELECT count(*) AS n FROM doc_catalog c JOIN documents d ON d.id=c.document_id
          WHERE c.town_slug=$1 AND c.keep AND NOT c.search_only AND length(coalesce(d.body,'')) > 200
            AND NOT EXISTS (SELECT 1 FROM document_cards k WHERE k.document_id=d.id)`),
    one(`SELECT count(*) AS n FROM topic_candidates WHERE town_slug=$1 AND status='pending'`),
    one(`SELECT count(*) AS n FROM ai_freshness WHERE town_slug=$1 AND kind='dossier'`),
    one(`SELECT count(*) AS n FROM documents WHERE town_slug=$1 AND length(coalesce(body,'')) < 40`),
    one(`SELECT count(*) AS n ${UNSUMMARIZED} AND m.meeting_date < current_date - $2::int`, [NIGHTLY_SUMMARY_DAYS]),
    one(`SELECT count(*) AS n ${UNSUMMARIZED}`),
    one(`SELECT count(*) AS n FROM topic_proposals WHERE town_slug=$1 AND status='pending'`),
    one(`SELECT count(*) AS n FROM document_cards WHERE town_slug=$1`),
    one(`SELECT count(*) AS n FROM meeting_summaries WHERE town_slug=$1 AND coalesce(summary->>'news_headline','') = ''`),
    one(`SELECT count(*) AS n FROM ai_freshness WHERE town_slug=$1 AND kind='preview'`),
    one(`SELECT count(*) AS n FROM documents d WHERE d.town_slug=$1 AND d.kind='school_post'
            AND NOT EXISTS (SELECT 1 FROM school_post_cards c WHERE c.document_id=d.id AND c.input_hash=d.content_hash)`),
    one(`SELECT count(*) AS n FROM links WHERE town_slug=$1`),
  ]);

  const schedules = readSchedules(sched[0]?.value);
  const scheduleSteps = schedules ? scheduledSteps(schedules) : NIGHTLY_DEFAULT;
  const missingSteps = NIGHTLY_DEFAULT.filter((s) => !scheduleSteps.includes(s));
  const on = (s: string) => scheduleSteps.includes(s);
  const ran = (s: string) => stepRuns.find((r) => r.step === s);
  const last = (s: string) => ran(s)?.at ?? null;
  const off = (...steps: string[]) => {
    const m = steps.filter((s) => !on(s));
    return m.length ? `Not in any schedule: ${m.join(", ")}` : undefined;
  };

  // queues only the worker can work out: from the last token count (null until it has run with them)
  const counted = ai.budget ? `counted ${fmtAgo(ai.budget.computed_at)}` : "not counted yet";
  const pass = (id: string) => ai.budget?.passes.find((x) => x.id === id);
  const queued = (id: string) => {
    const p = pass(id);
    return p ? sumBucket(TIERS.filter((t) => t !== "skip").map((t) => p.tiers[t])).items : null;
  };
  // high and medium are waiting; low is catch-up and never counts, so a row can reach zero
  const tiered = (id: string) => {
    const p = pass(id);
    return p ? { waiting: sumBucket([p.tiers.high, p.tiers.medium]).items, optional: p.tiers.low?.items ?? 0 } : { waiting: null };
  };
  const pages = tiered("dossiers");
  const onMacNotes = pass("discussion")?.on_mac ?? 0;
  const toReview = outputs.ok ? outputs.data.outputs.filter((o) => !o.error && o.meeting_id && o.state !== "imported") : [];
  const onMac = flagged.filter((f) => !toReview.some((o) => o.meeting_id === f.meeting_id)).length;

  const stages: Stage[] = [
    { id: "list", label: "List titles", needs: [], note: "The start.", done: `${cat.listed.toLocaleString()} files listed, ${cat.gone.toLocaleString()} gone`, last: cat.last_listed,
      waiting: cat.floor != null && cat.next_id != null ? Math.max(0, cat.next_id - cat.floor) : null, waitingNote: "older IDs not yet listed",
      who: "nightly", how: "The daily collection checks for new files. Older IDs: Document catalog → List.", href: "/admin/documents" },
    { id: "sort", label: "Sort titles", needs: ["list"], note: "Only listed titles can be sorted.", done: `${(cat.listed - cat.untriaged).toLocaleString()} sorted, ${cat.keep.toLocaleString()} worth reading`, last: last("sort-titles"),
      waiting: cat.untriaged, who: on("sort-titles") ? "nightly" : "app",
      how: on("sort-titles") ? "Rules sort the obvious ones; the scheduled Sort titles step (API) does the rest. Or hand a big batch to Claude Code."
        : "Rules sort the obvious ones. For the rest: Document catalog → Sort now (API), a schedule with the Sort titles step, or Claude Code.",
      problem: cat.to_check ? `${cat.to_check} to check` : undefined,
      prompt: "Sort the untriaged document catalog titles with town-triage (Haiku), spot-check, then import.", href: "/admin/documents#sorting" },
    { id: "download", label: "Download", needs: ["sort"], note: "Only titles worth reading are downloaded.", done: `${(cat.read + cat.linked + cat.queued).toLocaleString()} downloaded`, last: cat.last_read,
      waiting: cat.to_read, who: "nightly", how: "Nightly collection, or Document catalog → download N files.", href: "/admin/documents",
      problem: cat.errors ? `${cat.errors} download errors` : undefined },
    { id: "ocr", label: "Read (OCR)", needs: ["download"], note: "Reads what was downloaded.", done: `${ocr.done_hour} read in the last hour, ${ocr.workers.length} worker${ocr.workers.length === 1 ? "" : "s"} alive`, last: ocr.workers[0]?.heartbeat ?? null,
      waiting: ocr.queued + ocr.running, who: "auto", how: "The ocr service reads the queue on its own.",
      problem: ocr.queued > 0 && ocr.workers.length === 0 ? "No OCR worker is running: docker compose up -d ocr"
        : ocr.failed ? `${ocr.failed} failed job${ocr.failed === 1 ? "" : "s"}` : noText ? `${noText} documents have no text` : undefined },
    { id: "transcripts", label: "Enhanced transcripts", needs: [], note: "Optional. Do before summarizing that meeting.",
      done: "Chosen meetings only", last: null, waiting: onMac + toReview.length,
      waitingNote: `${onMac} flagged for the Mac, ${toReview.length} to review`, who: "app",
      how: "Flag a meeting, transcribe it on the Mac, review speakers and import.", href: "/admin/transcripts" },
    { id: "summaries", label: "Meeting summaries", needs: ["ocr", "transcripts"], note: "Speaker roles (nightly) go first.",
      done: `Last run: ${ran("summaries")?.counts?.summaries ?? 0} new`, last: last("summaries"), waiting: noSummary,
      waitingNote: `${noSummary - oldNoSummary} from the last ${NIGHTLY_SUMMARY_DAYS} days, ${oldNoSummary} older (the nightly step won't pick these up)`,
      who: on("summaries") && noSummary > oldNoSummary ? "nightly" : "claude",
      how: `Nightly step: the last ${NIGHTLY_SUMMARY_DAYS} days (API). Older meetings: Haiku agents. The token table also counts summaries to redo because documents changed.`,
      prompt: "Refresh the town data: summarize held meetings that have no summary, newest first. Report the token estimate before starting.",
      problem: off("roles", "summaries") },
    { id: "headlines", label: "Meeting headlines", needs: ["summaries"], note: "Written from the summary.",
      done: "Summarized meetings", last: last("headlines"), waiting: noHeadline, who: on("headlines") ? "nightly" : "claude",
      how: "Nightly step: headlines.", prompt: "Refresh the town data: write the missing meeting headlines.", problem: off("headlines") },
    { id: "previews", label: "Meeting previews", needs: ["ocr"], note: "Needs the agenda and packet text.",
      done: "Meetings in the next two weeks", last: last("previews"), waiting: noPreview, who: on("previews") ? "nightly" : "claude",
      how: "Nightly step: previews.", prompt: "Refresh the town data: write the pending meeting previews.", problem: off("previews") },
    { id: "links", label: "Links by rule", needs: ["ocr", "summaries"], note: "Agendas, referrals, board mentions.",
      done: `${linkCount.toLocaleString()} links`, last: last("links"), waiting: null, who: on("links") && on("agenda-links") ? "nightly" : "app",
      how: "Nightly steps: agenda-links, links. No AI.", href: "/admin/schedule", problem: off("agenda-links", "links") },
    { id: "index", label: "Index and match to topics", needs: ["ocr", "summaries"], note: "Text must be read first.",
      done: "Passages matched to every topic's search terms", last: last("match"), waiting: needIndex,
      waitingNote: "documents not indexed", who: on("match") ? "nightly" : "app", how: "Nightly step: match.", problem: off("match") },
    { id: "judge", label: "Judge topic matches", needs: ["index"], note: "Judges what matching found.", done: "Candidate passages become evidence", last: last("judge"), waiting: toJudge, waitingNote: "passages",
      who: on("judge") ? "nightly" : "claude", how: "Off nightly. Run the judge step on Start a run, or Claude Code.",
      prompt: "Refresh the town data: judge the pending topic passages.", href: "/admin/run#enrichment" },
    { id: "cards", label: "Document cards", needs: ["ocr", "index"], note: "Matching decides which documents are high impact.", done: `${cards.toLocaleString()} card parts`, last: null, waiting: needCards,
      waitingNote: "kept documents with no card, listings included", who: "claude", how: "Claude Code only (Haiku town-reader).",
      prompt: "Refresh the town data: write document cards for the high-impact tier first (cards --export DIR --tier high; see the AI work section below)." },
    { id: "posts", label: "School newsletters", needs: [], note: "Comes in with the daily collection.",
      done: "Posts summarized for each school's Five", last: null, waiting: newPosts, who: "claude", how: "Claude Code (Haiku), then nightly school-five.",
      prompt: "Refresh the town data: summarize the new school newsletter posts and rebuild each school's Five." },
    { id: "discussion", label: "Discussion notes", needs: ["summaries"], note: "Who argued what, from each item's transcript.",
      done: counted, last: null, ...tiered("discussion"),
      waitingNote: `meetings${onMacNotes ? `; ${onMacNotes} more only waiting on a Mac enhanced transcript` : "; none waiting on a Mac enhanced transcript"}`,
      clearNote: onMacNotes ? `${onMacNotes} meetings only waiting on a Mac enhanced transcript` : "None waiting on a Mac enhanced transcript",
      who: "claude", how: "Claude Code (Haiku).",
      prompt: "Refresh the town data: write discussion notes for the meetings that need them from the last year, newest first; skip meetings flagged for an enhanced transcript. Report the token estimate before starting." },
    { id: "rank", label: "Ranking, radar, school Fives", needs: ["summaries", "judge", "cards"], note: "Run again after judging or carding by hand.", done: `${ran("rank")?.counts?.topics_ranked ?? 0} topics ranked`, last: last("rank"), waiting: null,
      who: on("rank") ? "nightly" : "app", how: "Nightly steps: projects, rank, radar, school-five.",
      problem: off("projects", "rank", "radar", "school-five") },
    { id: "topics", label: "Topic pages", needs: ["summaries", "judge", "cards", "rank"], note: "Written last, so they include everything.", done: ai.budget ? `Dossiers, ${counted}` : "Dossiers", last: null,
      waiting: (pages.waiting ?? needPage) + proposals, optional: pages.optional,
      waitingNote: `${pages.waiting ?? needPage} pages ${pages.waiting === null ? "older than their evidence" : "due"}, ${proposals} in the review queue`, who: "claude",
      how: "Claude Code (Sonnet town-writer); you decide the review queue.", href: "/admin/topics/review",
      prompt: "Refresh the town data: reconcile new topic ids and rewrite the topic pages that are due (high and medium impact only), Five topics first." },
    { id: "roadmaps", label: "Decision paths", needs: ["topics"], note: "Follows the new page.", done: counted, last: null,
      ...tiered("roadmaps"), waitingNote: "topics", who: "claude", how: "Claude Code (Sonnet).",
      prompt: "Refresh the town data: write the topic decision paths that are due for the top 15 topics only. Report the token estimate before starting." },
    { id: "stories", label: "Topic stories", needs: ["discussion", "roadmaps"], note: "Reads the notes and the path.", done: counted, last: null,
      ...tiered("stories"), waitingNote: `topics with no story or newer evidence; latest-only updates: ${tiered("latest").waiting ?? 0}`, who: "claude",
      how: "Claude Code (Sonnet; latest-only updates Haiku).",
      prompt: "Refresh the town data: write topic stories for the top 15 topics only, Five topics first. Report the token estimate before starting." },
    { id: "boards", label: "Board profiles", needs: ["summaries"], note: "Due after 3 newly summarized meetings.", done: counted, last: null,
      waiting: queued("boards"), waitingNote: "charters and profiles", who: "claude", how: "Claude Code.",
      prompt: "Refresh the town data: rewrite the board profiles that are due." },
    { id: "check", label: "Token count and what's behind", needs: ["topics", "stories", "boards"], note: "Last, to count what's left.",
      done: "What's behind, and AI work and tokens", last: last("freshness"), waiting: null, who: on("budget") && on("freshness") ? "nightly" : "app",
      how: "Nightly steps: budget, freshness. No AI.", href: "/admin/schedule", problem: off("budget", "freshness") },
  ];

  const full = lastEnrich[0] ?? null;
  const later = laterEnrich[0] && laterEnrich[0].id !== full?.id ? laterEnrich[0] : null;
  const [other] = await q<{ n: number; bad: number }>(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE status <> 'ok')::int AS bad FROM runs
      WHERE town_slug=$1 AND id > $2 AND trigger NOT IN ('schedule','manual','enrich') AND status <> 'running'`,
    [TOWN, lastCollect[0]?.id ?? 0]);

  return {
    stages, ingested: ingest[0] ?? { last: null, h24: 0, d7: 0 }, lastCollect: lastCollect[0] ?? null, lastEnrich: full,
    laterEnrich: later, otherRuns: other ?? { n: 0, bad: 0 },
    scheduleSteps, missingSteps, digest: { enabled: !!schedules?.some((s) => s.kind === "digest" && runs(s, schedules)), last: digest[0]?.last ?? null },
    schedule: { collect: !schedules || schedules.some((s) => s.kind === "collect" && runs(s, schedules)), enrich: scheduleSteps.length > 0 },
  };
}
