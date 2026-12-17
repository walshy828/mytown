import "server-only";
import { connection } from "next/server";
import { q, TOWN } from "./db";
import { ENRICH_STEPS } from "./sources";

/** The worker's timed jobs (worker/towndigest/schedules.py): read and saved through the worker, which checks them. */
export type JobKey = "collect" | "enrich" | "digest";
export type JobSettings = {
  enabled: boolean;
  mode: "daily" | "cron" | "after_collect";
  time: string;          // HH:MM, town time
  days: number[];        // 0 = Sunday
  cron: string;
  next_at: string | null; // one-time next run, ISO with offset
  steps?: string[];
};
export type ScheduleSettings = { runs_on: string; paused: boolean; jobs: Record<JobKey, JobSettings> };
export type ScheduleStatus = {
  settings: ScheduleSettings;
  instance: string;
  instance_named: boolean;
  env_off: boolean;
  scheduler: boolean;
  active: boolean;
  why: string;
  timezone: string;
  jobs: Record<JobKey, { next: string | null; one_time: boolean }>;
  enrich_steps: string[];
};

export const JOBS: { key: JobKey; label: string; icon: "Download" | "Sparkles" | "Newspaper"; note: string }[] = [
  { key: "collect", label: "Daily collection", icon: "Download", note: "Checks every source: agendas, minutes, videos, documents." },
  { key: "enrich", label: "Enrichment", icon: "Sparkles", note: "AI summaries and previews, topic matching, ranking and the weekly picks." },
  { key: "digest", label: "Weekly digest", icon: "Newspaper", note: "The weekly roll-up of what happened." },
];

const EXTRA_STEPS: Record<string, string> = {
  projects: "Development projects", radar: "Under the radar picks", "school-five": "Each school's Five",
  budget: "AI work budget (no AI)", roles: "Speaker roles (no AI)",
};
export const stepLabel = (id: string) => ENRICH_STEPS.find((s) => s.id === id)?.label ?? EXTRA_STEPS[id] ?? id;

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const WORKER = () => process.env.WORKER_URL ?? "http://localhost:8077";

/** Null when the worker can't be reached (the page says so). */
export async function getScheduleStatus(): Promise<ScheduleStatus | null> {
  await connection();
  try {
    const res = await fetch(`${WORKER()}/schedules?town=${encodeURIComponent(TOWN)}`, {
      cache: "no-store", signal: AbortSignal.timeout(4000), headers: { "x-api-token": process.env.WORKER_API_TOKEN ?? "" },
    });
    if (!res.ok) return null;
    return (await res.json()) as ScheduleStatus;
  } catch {
    return null;
  }
}

export async function saveScheduleSettings(s: ScheduleSettings): Promise<{ ok: true; status: ScheduleStatus } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${WORKER()}/schedules?town=${encodeURIComponent(TOWN)}`, {
      method: "POST", cache: "no-store",
      headers: { "x-api-token": process.env.WORKER_API_TOKEN ?? "", "content-type": "application/json" },
      body: JSON.stringify(s),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: out.error ?? `Worker returned HTTP ${res.status}` };
    return { ok: true, status: out as ScheduleStatus };
  } catch {
    return { ok: false, error: "Couldn't reach the worker. Is `towndigest serve` running?" };
  }
}

/** The last run each timed job started on its own (digest keeps no run row). */
export async function getLastScheduled(): Promise<Partial<Record<JobKey, { id: number; started_at: string; status: string }>>> {
  const rows = await q<{ job: JobKey; id: number; started_at: string; status: string }>(
    `SELECT DISTINCT ON (job) job, id, started_at::text, status FROM (
       SELECT CASE WHEN trigger='schedule' THEN 'collect' ELSE 'enrich' END AS job, id, started_at, status
         FROM runs WHERE town_slug=$1 AND (trigger='schedule' OR (trigger='enrich' AND options->>'started_by'='schedule'))
     ) r ORDER BY job, started_at DESC`, [TOWN]);
  return Object.fromEntries(rows.map((r) => [r.job, r]));
}

/** "2026-12-20T07:00-05:00" → "2026-12-20T07:00" in the town's time, for a datetime-local field. */
export function localInput(iso: string | null, tz: string): string {
  if (!iso) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
