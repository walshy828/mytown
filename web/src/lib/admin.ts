import "server-only";
import { connection } from "next/server";
import { q, TOWN } from "./db";
import { type RunKind, type SourceInfo, groupOf, runKindSql } from "./sources";

export type { RunKind, SourceInfo } from "./sources";

/** The town's configured sources (from the yaml, as the worker last synced it), with label and group. */
export async function getSources(): Promise<SourceInfo[]> {
  const rows = await q<{ s: Record<string, unknown> }>(
    `SELECT jsonb_array_elements(config->'sources') AS s FROM towns WHERE slug=$1`, [TOWN]);
  return rows.map(({ s }) => {
    const type = String(s.type);
    const id = String(s.id);
    return {
      id, type, enabled: s.enabled !== false,
      label: typeof s.label === "string" ? s.label : typeof s.title === "string" ? s.title : id,
      group: groupOf(type),
      lookback: typeof s.lookback_days === "number" ? s.lookback_days : null,
      lookahead: typeof s.lookahead_days === "number" ? s.lookahead_days : null,
    };
  });
}

export type RunError = { source: string; error: string; url?: string | null; level?: "notice" };
export type RunItem = { source: string; type: string; status: string; title: string | null; url: string; meeting_date: string | null; board: string | null };
export type SourceProgress = {
  id: string; status: "waiting" | "running" | "ok" | "notice" | "error" | "paused" | "stopped" | "skipped";
  started_at?: string; finished_at?: string; new?: number; errors?: number; notices?: number; note?: string;
  /** Enrichment steps: how many things this run does (queue), how many are done, what is being worked on now. */
  queue?: number; processed?: number; unit?: string; more?: number; item?: string | null; item_started_at?: string; item_errors?: number;
};
export type LogLine = { t: string; level: "info" | "warn" | "error"; msg: string };
export type Progress = {
  current?: string | null; detail?: string | null; done?: number; total?: number; updated_at?: string;
  sources?: SourceProgress[];
  log?: LogLine[];
  wait?: { until: string; why: string } | null;
  /** The model request in flight: who it went to, when, how big, which try, and the timeout in seconds. */
  call?: { started_at: string; who?: string; size?: number; attempt?: number; attempts?: number; timeout?: number } | null;
  stats?: { retries: number; quota: number; waits: number };
};
export type RunSummary = {
  id: number; trigger: string; status: string; kind: RunKind; started_at: string; finished_at: string | null;
  sources: string[]; window_since: string | null; window_until: string | null;
  options: { since?: string; until?: string; explicit_window?: boolean; label?: string; started_by?: string };
  new_items: number; error_count: number; notice_count: number; stop_requested: boolean; progress: Progress;
};
export type RunDetail = RunSummary & { items: RunItem[]; errors: RunError[]; counts: Record<string, number> };

const SUMMARY_COLS = (kind: string) => `
  id, trigger, status, ${kind} AS kind, started_at::text, finished_at::text, sources,
  to_char(window_since, 'YYYY-MM-DD') AS window_since, to_char(window_until, 'YYYY-MM-DD') AS window_until, options,
  jsonb_array_length(items)::int AS new_items, stop_requested, progress,
  (SELECT count(*) FROM jsonb_array_elements(errors) e WHERE coalesce(e->>'level', 'error') <> 'notice')::int AS error_count,
  (SELECT count(*) FROM jsonb_array_elements(errors) e WHERE e->>'level' = 'notice')::int AS notice_count`;

export type RunFilter = { kind?: RunKind; /** A source or enrichment step id the run covered. */ source?: string; /** Only runs that didn't end cleanly. */ problems?: boolean };
const RUN_WHERE = (kind: string) => `town_slug=$1 AND ($2::text IS NULL OR ${kind} = $2) AND ($3::text IS NULL OR $3 = ANY(sources))
  AND (NOT $4::boolean OR status NOT IN ('ok','running') OR EXISTS (SELECT 1 FROM jsonb_array_elements(errors) e WHERE coalesce(e->>'level','error') <> 'notice'))`;
const runArgs = (f: RunFilter) => [TOWN, f.kind ?? null, f.source ?? null, !!f.problems];

/** Run history, newest first, optionally narrowed. */
export async function getRunHistory(sources: SourceInfo[], { limit = 40, offset = 0, ...f }: RunFilter & { limit?: number; offset?: number } = {}) {
  const k = runKindSql(sources);
  return q<RunSummary>(`SELECT ${SUMMARY_COLS(k)} FROM runs WHERE ${RUN_WHERE(k)} ORDER BY started_at DESC LIMIT $5 OFFSET $6`,
    [...runArgs(f), limit, offset]);
}

export async function countRuns(sources: SourceInfo[], f: RunFilter = {}): Promise<number> {
  const [r] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM runs WHERE ${RUN_WHERE(runKindSql(sources))}`, runArgs(f));
  return r.n;
}

/** How many runs of each kind there are (for the history filter). */
export async function getRunKindCounts(sources: SourceInfo[]) {
  const k = runKindSql(sources);
  const rows = await q<{ kind: RunKind; n: number }>(
    `SELECT ${k} AS kind, count(*)::int AS n FROM runs WHERE town_slug=$1 GROUP BY 1`, [TOWN]);
  return Object.fromEntries(rows.map((r) => [r.kind, r.n])) as Partial<Record<RunKind, number>>;
}

export async function getRun(sources: SourceInfo[], id: number): Promise<RunDetail | null> {
  const rows = await q<RunDetail>(
    `SELECT ${SUMMARY_COLS(runKindSql(sources))}, items, errors, counts FROM runs WHERE town_slug=$1 AND id=$2`, [TOWN, id]);
  return rows[0] ?? null;
}

/** Runs going now (any kind). A worker restart leaves a row 'running' until the worker starts again. */
export async function getLiveRuns(sources: SourceInfo[]) {
  return q<RunSummary>(
    `SELECT ${SUMMARY_COLS(runKindSql(sources))} FROM runs
      WHERE town_slug=$1 AND status='running' AND started_at > now() - interval '24 hours' ORDER BY started_at`, [TOWN]);
}

export type SourceStatus = {
  id: string; run_id: number; at: string; status: string; failed: boolean; new: number; new_30d: number;
};

/** Each source's most recent finished run: when, how it went, what it found; plus new items in the last 30 days. */
export async function getSourceStatus(): Promise<Map<string, SourceStatus>> {
  const [last, recent] = await Promise.all([
    q<Omit<SourceStatus, "new_30d">>(
      `SELECT DISTINCT ON (src) src AS id, r.id::int AS run_id, coalesce(r.finished_at, r.started_at)::text AS at,
              coalesce((SELECT p->>'status' FROM jsonb_array_elements(r.progress->'sources') p WHERE p->>'id' = src), '') AS status,
              EXISTS (SELECT 1 FROM jsonb_array_elements(r.errors) e
                       WHERE e->>'source' = src AND coalesce(e->>'level', 'error') <> 'notice') AS failed,
              (SELECT count(*) FROM jsonb_array_elements(r.items) i WHERE i->>'source' = src)::int AS new
         FROM runs r, unnest(r.sources) src
        WHERE r.town_slug=$1 AND r.status <> 'running'
          AND NOT coalesce((SELECT p->>'status' FROM jsonb_array_elements(r.progress->'sources') p WHERE p->>'id' = src), '')
                  IN ('stopped', 'waiting')
        ORDER BY src, r.started_at DESC`, [TOWN]),
    q<{ id: string; n: number }>(
      `SELECT i->>'source' AS id, count(*)::int AS n FROM runs r, jsonb_array_elements(r.items) i
        WHERE r.town_slug=$1 AND r.started_at > now() - interval '30 days' GROUP BY 1`, [TOWN]),
  ]);
  const n30 = new Map(recent.map((r) => [r.id, r.n]));
  return new Map(last.map((r) => [r.id, { ...r, new_30d: n30.get(r.id) ?? 0 }]));
}

export type Hold = { source_id: string; kind: "paused" | "youtube_cooldown"; until: string; reason: string };
export type TooLarge = { source_id: string; key: string; url: string; title: string; bytes: number | null; limit_mb: number; meeting_date: string | null; first_seen: string };

/** YouTube videos found but not fetched yet; the worker takes a few every 20 minutes. */
export async function getYouTubeQueue(): Promise<number> {
  const rows = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM source_state WHERE town_slug=$1 AND key LIKE 'yt:%' AND value->>'status' = 'queued'`, [TOWN]);
  return rows[0]?.n ?? 0;
}

/** Things the worker is waiting out (a source paused after a block, the YouTube cool-down) and files it won't fetch. */
export async function getHolds(): Promise<{ holds: Hold[]; tooLarge: TooLarge[] }> {
  const rows = await q<{ source_id: string; key: string; value: Record<string, unknown> }>(
    `SELECT source_id, key, value FROM source_state
      WHERE town_slug=$1 AND (key IN ('paused_until', 'rate_limited') OR key LIKE 'too_large:%')`, [TOWN]);
  const now = Date.now();
  const holds: Hold[] = [];
  const tooLarge: TooLarge[] = [];
  for (const r of rows) {
    const v = r.value ?? {};
    if (r.key === "paused_until" || r.key === "rate_limited") {
      const until = String(v.until ?? "");
      if (until && new Date(until).getTime() > now) {
        holds.push({ source_id: r.source_id, kind: r.key === "rate_limited" ? "youtube_cooldown" : "paused", until, reason: String(v.reason ?? "") });
      }
    } else {
      tooLarge.push({
        source_id: r.source_id, key: r.key.slice("too_large:".length), url: String(v.url ?? ""), title: String(v.title ?? ""),
        bytes: typeof v.bytes === "number" ? v.bytes : null, limit_mb: Number(v.limit_mb ?? 0),
        meeting_date: typeof v.meeting_date === "string" ? v.meeting_date : null, first_seen: String(v.first_seen ?? ""),
      });
    }
  }
  tooLarge.sort((a, b) => (b.meeting_date ?? "").localeCompare(a.meeting_date ?? ""));
  return { holds, tooLarge };
}

/** When the scheduled collection runs next on this instance (asks the worker). `next` is null when the worker
 * can't be reached (`reachable` false) or nothing is scheduled here (off, paused, or another instance runs it). */
export async function getNextRun(): Promise<{ reachable: boolean; next: string | null }> {
  await connection();
  try {
    const res = await fetch(`${process.env.WORKER_URL ?? "http://localhost:8077"}/health`,
      { cache: "no-store", signal: AbortSignal.timeout(2000) });
    const body = (await res.json()) as { next_runs?: Record<string, string> };
    return { reachable: true, next: body.next_runs?.[TOWN] ?? null };
  } catch {
    return { reachable: false, next: null };
  }
}

/** The daily run's schedule and window, from the town config. */
export async function getSchedule() {
  const rows = await q<{ cron: string | null; tz: string }>(
    `SELECT config->'schedule'->>'ingest_cron' AS cron, timezone AS tz FROM towns WHERE slug=$1`, [TOWN]);
  return rows[0] ?? { cron: null, tz: "America/New_York" };
}
