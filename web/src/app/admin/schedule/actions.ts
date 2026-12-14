"use server";

import { refresh } from "next/cache";
import { actionEditor, SIGNED_OUT } from "@/lib/auth";
import { getScheduleStatus, type JobKey, type ScheduleSettings, saveScheduleSettings } from "@/lib/schedules";

export type ScheduleState = { ok: boolean; message: string } | null;

const JOB_KEYS: JobKey[] = ["collect", "enrich", "digest"];

/** Read the saved settings, change part of them, save the whole through the worker (which checks them). */
async function change(edit: (s: ScheduleSettings) => ScheduleSettings | string, done: string): Promise<ScheduleState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const now = await getScheduleStatus();
  if (!now) return { ok: false, message: "Couldn't reach the worker. Is `towndigest serve` running?" };
  const next = edit(structuredClone(now.settings));
  if (typeof next === "string") return { ok: false, message: next };
  const out = await saveScheduleSettings(next);
  if (!out.ok) return { ok: false, message: out.error };
  refresh();
  return { ok: true, message: done };
}

export async function saveJob(_prev: ScheduleState, form: FormData): Promise<ScheduleState> {
  const job = String(form.get("job")) as JobKey;
  if (!JOB_KEYS.includes(job)) return { ok: false, message: "Unknown job." };
  return change((s) => {
    const j = s.jobs[job];
    j.enabled = form.get("enabled") === "on";
    if (!j.enabled) return s;   // the rest of the form is disabled (not sent): keep the saved times for later
    j.mode = String(form.get("mode") ?? j.mode) as typeof j.mode;
    j.time = String(form.get("time") ?? j.time);
    j.days = form.getAll("day").map(Number).filter((d) => d >= 0 && d <= 6);
    j.cron = String(form.get("cron") ?? j.cron).trim();
    const at = String(form.get("next_at") ?? "").trim();
    j.next_at = at || null;   // town time without an offset; the worker reads it in the town's time zone
    if (job === "enrich") j.steps = form.getAll("step").map(String);
    if (j.mode === "daily" && !j.days.length) return "Choose at least one day.";
    return s;
  }, "Saved. The worker picks it up within 30 seconds.");
}

export async function clearNextAt(_prev: ScheduleState, form: FormData): Promise<ScheduleState> {
  const job = String(form.get("job")) as JobKey;
  if (!JOB_KEYS.includes(job)) return { ok: false, message: "Unknown job." };
  return change((s) => ({ ...s, jobs: { ...s.jobs, [job]: { ...s.jobs[job], next_at: null } } }), "Back to the regular times.");
}

export async function setPaused(_prev: ScheduleState, form: FormData): Promise<ScheduleState> {
  const paused = form.get("paused") === "true";
  return change((s) => ({ ...s, paused }), paused ? "Every schedule is paused." : "Schedules are running again.");
}

/** "*" = every instance; otherwise one instance's name (the system of record). */
export async function setRunsOn(_prev: ScheduleState, form: FormData): Promise<ScheduleState> {
  const runsOn = String(form.get("runs_on") ?? "").trim();
  if (runsOn !== "*" && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(runsOn)) return { ok: false, message: "Give an instance name (letters, digits, . _ -)." };
  return change((s) => ({ ...s, runs_on: runsOn }),
    runsOn === "*" ? "Every instance runs the schedules." : `Only ${runsOn} runs the schedules now.`);
}
