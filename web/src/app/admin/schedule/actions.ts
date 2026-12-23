"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { actionEditor, SIGNED_OUT } from "@/lib/auth";
import type { Schedule, ScheduleKind } from "@/lib/schedule-shape";
import { getScheduleStatus, type ScheduleSettings, saveScheduleSettings } from "@/lib/schedules";

export type ScheduleState = { ok: boolean; message: string } | null;

const KIND_KEYS: ScheduleKind[] = ["collect", "enrich", "digest"];
const MODES: Schedule["mode"][] = ["daily", "cron", "after"];
const newId = () => `s-${randomBytes(4).toString("hex")}`;

/** Read the saved settings, change part of them, save the whole through the worker (which checks them). */
async function change(edit: (s: ScheduleSettings) => ScheduleSettings | string, done: string): Promise<ScheduleState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const now = await getScheduleStatus();
  if (!now) return { ok: false, message: "Couldn't reach the worker, or it runs an older version. Is `towndigest serve` running?" };
  const next = edit(structuredClone(now.settings));
  if (typeof next === "string") return { ok: false, message: next };
  const out = await saveScheduleSettings(next);
  if (!out.ok) return { ok: false, message: out.error };
  refresh();
  return { ok: true, message: done };
}

/** Save one schedule from its form; without an id, add it. */
export async function saveSchedule(_prev: ScheduleState, form: FormData): Promise<ScheduleState> {
  const id = String(form.get("id") ?? ""), kind = String(form.get("kind")) as ScheduleKind, mode = String(form.get("mode")) as Schedule["mode"];
  if (!KIND_KEYS.includes(kind) || !MODES.includes(mode)) return { ok: false, message: "Unknown kind of schedule." };
  const name = String(form.get("name") ?? "").trim();
  if (!name) return { ok: false, message: "Give it a name." };
  const chosen = String(form.get("which") ?? "all") === "some";
  const sources = form.getAll("source").map(String);
  if (kind === "collect" && chosen && !sources.length) return { ok: false, message: "Choose at least one source." };
  const edited: Schedule = {
    id: id || newId(), name, kind, mode, enabled: form.get("enabled") === "on",
    after: mode === "after" ? String(form.get("after") ?? "") : null,
    time: String(form.get("time") || "06:00"),
    days: form.getAll("day").map(Number).filter((d) => d >= 0 && d <= 6),
    cron: String(form.get("cron") ?? "").trim(),
    next_at: String(form.get("next_at") ?? "").trim() || null,   // town time without an offset; the worker reads it in the town's time zone
    ...(kind === "enrich" ? { steps: form.getAll("step").map(String) } : {}),
    ...(kind === "collect" ? { sources: chosen ? sources : [] } : {}),
  };
  return change((s) => {
    if (!id) {   // followers of one schedule run in list order: a new one goes first (sorting before the enrichment already there)
      const at = edited.mode === "after" ? s.schedules.findIndex((x) => x.id === edited.after) + 1 : s.schedules.length;
      return { ...s, schedules: s.schedules.toSpliced(at, 0, edited) };
    }
    if (!s.schedules.some((x) => x.id === id)) return "That schedule is gone. Reload the page.";
    return { ...s, schedules: s.schedules.map((x) => (x.id === id ? edited : x)) };
  }, id ? "Saved. The worker picks it up within 30 seconds." : `Added ${name}.`);
}

/** The small buttons on a schedule: turn on or off, copy, delete, drop its one-time run. */
export async function scheduleAction(_prev: ScheduleState, form: FormData): Promise<ScheduleState> {
  const id = String(form.get("id")), act = String(form.get("act"));
  return change((s) => {
    const it = s.schedules.find((x) => x.id === id);
    if (!it) return "That schedule is gone. Reload the page.";
    if (act === "toggle") it.enabled = !it.enabled;
    else if (act === "clear") it.next_at = null;
    else if (act === "copy") s.schedules.splice(s.schedules.indexOf(it) + 1, 0, { ...it, id: newId(), name: `${it.name} (copy)`.slice(0, 60), enabled: false, next_at: null });
    else if (act === "delete") {
      const after = s.schedules.filter((x) => x.mode === "after" && x.after === id);
      if (after.length) return `${after.map((x) => x.name).join(" and ")} ${after.length > 1 ? "run" : "runs"} right after this one. Change when ${after.length > 1 ? "they run" : "it runs"} first.`;
      s.schedules = s.schedules.filter((x) => x.id !== id);
    } else return "Unknown action.";
    return s;
  }, { toggle: "Saved.", clear: "Back to the regular times.", copy: "Copied. The copy is off until you turn it on.", delete: "Deleted." }[act] ?? "Saved.");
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
