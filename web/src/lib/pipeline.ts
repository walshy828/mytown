import "server-only";
import { q, TOWN } from "./db";
import { getCatalogProgress, getOcrQueue } from "./catalog";

/** The steps the worker runs nightly by default (worker/towndigest/enrich.py NIGHTLY); keep in step. */
export const NIGHTLY_DEFAULT = ["roles", "summaries", "headlines", "previews", "agenda-links", "links", "projects", "match", "rank", "radar", "school-five", "budget", "freshness"];

type RunRow = { id: number; started_at: string; finished_at: string | null; status: string; err: number; counts: Record<string, number> | null };

export type Stage = {
  id: string;
  label: string;
  /** Plain words: what is done and when it last ran. */
  done: string;
  last: string | null;
  /** How many are waiting (null = not a queue). */
  waiting: number | null;
  waitingNote?: string;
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
  lastEnrich: RunRow | null;
  scheduleSteps: string[];
  missingSteps: string[];
  digest: { enabled: boolean; last: string | null };
  schedule: { collect: boolean; enrich: boolean };
};

const one = async (sql: string, args: unknown[] = []) => Number((await q<{ n: string }>(sql, [TOWN, ...args]))[0]?.n ?? 0);

export async function getPipeline(): Promise<Pipeline> {
  const [cat, ocr, lastCollect, lastEnrich, sched, digest, ingest] = await Promise.all([
    getCatalogProgress(), getOcrQueue(),
    q<RunRow>(`SELECT id, started_at::text, finished_at::text, status, jsonb_array_length(coalesce(errors,'[]'::jsonb)) AS err, counts
                 FROM runs WHERE town_slug=$1 AND coalesce(options->>'kind','') <> 'enrich' AND trigger IN ('schedule','manual')
                  AND status <> 'running' ORDER BY id DESC LIMIT 1`, [TOWN]),
    q<RunRow>(`SELECT id, started_at::text, finished_at::text, status, jsonb_array_length(coalesce(errors,'[]'::jsonb)) AS err, counts
                 FROM runs WHERE town_slug=$1 AND options->>'kind'='enrich' AND status <> 'running' ORDER BY id DESC LIMIT 1`, [TOWN]),
    q<{ value: { jobs?: Record<string, { enabled?: boolean; steps?: string[] }> } }>(
      `SELECT value FROM app_settings WHERE town_slug=$1 AND key='schedules'`, [TOWN]),
    q<{ last: string | null }>(`SELECT max(created_at)::text AS last FROM digests WHERE town_slug=$1`, [TOWN]),
    q<{ last: string | null; h24: number; d7: number }>(
      `SELECT max(fetched_at)::text AS last, count(*) FILTER (WHERE fetched_at > now() - interval '24 hours')::int AS h24,
              count(*) FILTER (WHERE fetched_at > now() - interval '7 days')::int AS d7 FROM documents WHERE town_slug=$1`, [TOWN]),
  ]);

  const [needIndex, needCards, toJudge, needPage, noText, noSummary, proposals, ocrDone] = await Promise.all([
    one(`SELECT count(*) AS n FROM documents d LEFT JOIN doc_chunk_state s ON s.document_id=d.id
          WHERE d.town_slug=$1 AND length(coalesce(d.body,'')) >= 40 AND (s.document_id IS NULL OR s.body_md5 <> md5(d.body))`),
    one(`SELECT count(*) AS n FROM doc_catalog c JOIN documents d ON d.id=c.document_id
          WHERE c.town_slug=$1 AND c.keep AND length(coalesce(d.body,'')) > 200
            AND NOT EXISTS (SELECT 1 FROM document_cards k WHERE k.document_id=d.id)`),   // includes skipped listings; tiers below
    one(`SELECT count(*) AS n FROM topic_candidates WHERE town_slug=$1 AND status='pending'`),
    one(`SELECT count(*) AS n FROM topics t WHERE t.town_slug=$1 AND NOT t.hidden AND EXISTS (
           SELECT 1 FROM topic_mentions m WHERE m.town_slug=t.town_slug AND m.topic_id=t.topic_id AND m.status='accepted'
             AND m.material AND m.created_at > coalesce(t.dossier_at, '-infinity'::timestamptz))`),
    one(`SELECT count(*) AS n FROM documents WHERE town_slug=$1 AND length(coalesce(body,'')) < 40`),
    one(`SELECT count(*) AS n FROM meetings m WHERE m.town_slug=$1 AND m.status='held'
           AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind IN ('transcript','minutes'))
           AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)`),
    one(`SELECT count(*) AS n FROM topic_proposals WHERE town_slug=$1 AND status='pending'`),
    one(`SELECT count(*) AS n FROM document_cards WHERE town_slug=$1`),
  ]);

  const jobs = sched[0]?.value?.jobs ?? {};
  const scheduleSteps = jobs.enrich?.steps ?? NIGHTLY_DEFAULT;
  const missingSteps = NIGHTLY_DEFAULT.filter((s) => !scheduleSteps.includes(s));
  const on = (s: string) => scheduleSteps.includes(s) && jobs.enrich?.enabled !== false;
  const ago = lastEnrich[0]?.started_at ?? null;

  const stages: Stage[] = [
    { id: "list", label: "List titles", done: `${cat.listed.toLocaleString()} files listed, ${cat.gone.toLocaleString()} gone`, last: cat.last_listed,
      waiting: cat.floor != null && cat.next_id != null ? Math.max(0, cat.next_id - cat.floor) : null, waitingNote: "older IDs not yet listed",
      who: "nightly", how: "The daily collection checks for new files. Older IDs: Document catalog → List.", href: "/admin/documents" },
    { id: "sort", label: "Sort titles", done: `${(cat.listed - cat.untriaged).toLocaleString()} sorted, ${cat.keep.toLocaleString()} worth reading`, last: null,
      waiting: cat.untriaged, who: "claude", how: "Rules sort the obvious ones. The rest go to a Haiku triage agent.",
      prompt: "Sort the untriaged document catalog titles with town-triage (Haiku), spot-check, then import.", href: "/documents?type=untriaged" },
    { id: "download", label: "Download", done: `${(cat.read + cat.linked + cat.queued).toLocaleString()} downloaded`, last: cat.last_read,
      waiting: cat.to_read, who: "nightly", how: "Nightly collection, or Document catalog → download N files.", href: "/admin/documents",
      problem: cat.errors ? `${cat.errors} download errors` : undefined },
    { id: "ocr", label: "Read (OCR)", done: `${ocr.done_hour} read in the last hour, ${ocr.workers.length} worker${ocr.workers.length === 1 ? "" : "s"} alive`, last: ocr.workers[0]?.heartbeat ?? null,
      waiting: ocr.queued + ocr.running, who: "auto", how: "The ocr service reads the queue on its own.",
      problem: ocr.queued > 0 && ocr.workers.length === 0 ? "No OCR worker is running: docker compose up -d ocr"
        : ocr.failed ? `${ocr.failed} failed job${ocr.failed === 1 ? "" : "s"}` : noText ? `${noText} documents have no text` : undefined },
    { id: "index", label: "Index and match to topics", done: "Passages matched to every topic's search terms", last: ago, waiting: needIndex,
      waitingNote: "documents not indexed", who: on("match") ? "nightly" : "app", how: "Nightly step: match." },
    { id: "summaries", label: "Meeting summaries", done: `Last enrichment: ${lastEnrich[0]?.counts?.summaries ?? 0} new`, last: ago, waiting: noSummary,
      waitingNote: "held meetings with no summary", who: on("summaries") ? "nightly" : "claude", how: "Nightly step: summaries (API). Or Haiku agents.",
      prompt: "Refresh the town data: run the meeting summaries step." },
    { id: "judge", label: "Judge topic matches", done: "Candidate passages become evidence", last: null, waiting: toJudge, waitingNote: "passages",
      who: on("judge") ? "nightly" : "claude", how: "Off nightly. Run the judge step on Admin → Topics → Enrichment, or Claude Code.",
      prompt: "Refresh the town data: judge the pending topic passages.", href: "/admin/topics#enrichment" },
    { id: "cards", label: "Document cards", done: `${ocrDone.toLocaleString()} card parts`, last: null, waiting: needCards,
      waitingNote: "kept documents with no card", who: "claude", how: "Claude Code only (Haiku town-reader).",
      prompt: "Refresh the town data: write document cards for the high-impact tier first (cards --export DIR --tier high; see the AI work section below)." },
    { id: "topics", label: "Topic pages", done: "Dossiers and roadmaps", last: null, waiting: needPage + proposals,
      waitingNote: `${needPage} pages older than their evidence, ${proposals} in the review queue`, who: "claude",
      how: "Claude Code (Sonnet town-writer); you decide the review queue in Admin → Topics.", href: "/admin/topics",
      prompt: "Refresh the town data: reconcile new topic ids and rewrite the topic pages that are due (the export leaves out pages with only minor new evidence), Five topics first." },
    { id: "rank", label: "Ranking, radar, school Fives", done: `${lastEnrich[0]?.counts?.topics_ranked ?? 0} topics ranked`, last: ago, waiting: null,
      who: on("rank") ? "nightly" : "app", how: "Nightly steps: rank, radar, school-five, projects.",
      problem: missingSteps.length ? `Not in your nightly list: ${missingSteps.join(", ")}` : undefined },
  ];

  return {
    stages, ingested: ingest[0] ?? { last: null, h24: 0, d7: 0 }, lastCollect: lastCollect[0] ?? null, lastEnrich: lastEnrich[0] ?? null,
    scheduleSteps, missingSteps, digest: { enabled: !!jobs.digest?.enabled, last: digest[0]?.last ?? null },
    schedule: { collect: jobs.collect?.enabled !== false, enrich: jobs.enrich?.enabled !== false },
  };
}
