import { ENRICH_STEPS } from "./sources";

/** The schedule settings (app_settings key `schedules`) and how to read them. Twin of worker/towndigest/schedules.py. */
export type ScheduleKind = "collect" | "enrich" | "digest";
export type Schedule = {
  id: string;
  name: string;
  kind: ScheduleKind;
  enabled: boolean;
  mode: "daily" | "cron" | "after";
  /** With mode "after": the id of the schedule it follows. */
  after: string | null;
  time: string;           // HH:MM, town time
  days: number[];         // 0 = Sunday
  cron: string;
  next_at: string | null; // one-time next run, ISO with offset
  steps?: string[];       // enrich
  sources?: string[];     // collect; empty = every source
};

export const KINDS: { key: ScheduleKind; label: string; icon: "Download" | "Sparkles" | "Newspaper"; note: string }[] = [
  { key: "collect", label: "Collection", icon: "Download", note: "Checks the town's sources: agendas, minutes, videos, documents." },
  { key: "enrich", label: "Enrichment", icon: "Sparkles", note: "Chosen steps over what is already collected: AI writing, matching, ranking." },
  { key: "digest", label: "Digest", icon: "Newspaper", note: "The weekly roll-up of what happened." },
];

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const NAMES: Record<ScheduleKind, string> = { collect: "Daily collection", enrich: "Enrichment", digest: "Weekly digest" };

type OldJob = Partial<Omit<Schedule, "mode">> & { mode?: string };
export type SavedSchedules = { runs_on?: string; paused?: boolean; schedules?: Schedule[]; jobs?: Partial<Record<ScheduleKind, OldJob>> };

/** The saved schedules, or null when nothing is saved (the worker's defaults apply). Reads the shape from before
 *  2026-12-23 too (three fixed jobs), which stays in the database until the next save. */
export function readSchedules(v: SavedSchedules | null | undefined): Schedule[] | null {
  if (Array.isArray(v?.schedules)) return v.schedules;
  if (!v?.jobs) return null;
  return (Object.keys(NAMES) as ScheduleKind[]).flatMap((kind) => {
    const { mode, ...j } = v.jobs![kind] ?? {};
    if (!v.jobs![kind]) return [];
    const after = mode === "after_collect";
    return [{ id: kind, name: NAMES[kind], kind, enabled: true, time: "06:00", days: ALL_DAYS, cron: "", next_at: null, ...j,
      mode: after ? "after" as const : mode === "cron" ? "cron" as const : "daily" as const, after: after ? "collect" : null }];
  });
}

/** Will it ever run? A schedule that follows one that is off, or that never runs itself, doesn't. */
export function runs(s: Schedule, all: Schedule[], seen: string[] = []): boolean {
  if (!s.enabled || seen.includes(s.id)) return false;
  if (s.mode !== "after") return true;
  const before = all.find((x) => x.id === s.after);
  return !!before && runs(before, all, [...seen, s.id]);
}

/** Every enrichment step some working schedule runs, in the worker's order. */
export const scheduledSteps = (all: Schedule[]): string[] => {
  const on = new Set(all.filter((s) => s.kind === "enrich" && runs(s, all)).flatMap((s) => s.steps ?? []));
  return ENRICH_STEPS.map((s) => s.id).filter((id) => on.has(id));
};

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const fmtTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

/** "Every day at 4:15 am", "Mon, Wed at 1:00 pm", "Right after Daily collection". */
export function when(s: Schedule, all: Schedule[]): string {
  if (s.mode === "after") return `Right after ${all.find((x) => x.id === s.after)?.name ?? "a schedule that no longer exists"}`;
  if (s.mode === "cron") return `Cron ${s.cron}`;
  const d = [...s.days].sort();
  const days = d.length === 7 ? "Every day" : d.join() === "1,2,3,4,5" ? "Weekdays" : d.map((x) => DAY[x]).join(", ");
  return `${days} at ${fmtTime(s.time)}`;
}
