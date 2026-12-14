"use client";

import { useActionState, useState } from "react";
import type { JobKey, JobSettings } from "@/lib/schedules";
import { clearNextAt, saveJob, type ScheduleState, setPaused, setRunsOn } from "./actions";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const btn = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-50";
const primary = "rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50";

function Message({ state }: { state: ScheduleState }) {
  return state ? <p role="status" className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</p> : null;
}

export function PauseButton({ paused }: { paused: boolean }) {
  const [state, action, pending] = useActionState<ScheduleState, FormData>(setPaused, null);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="paused" value={String(!paused)} />
      <button disabled={pending} className={paused ? primary : btn}>
        {paused ? "Resume every schedule" : "Pause every schedule"}
      </button>
      <Message state={state} />
    </form>
  );
}

export function RunsOnForm({ runsOn, instance }: { runsOn: string; instance: string }) {
  const [state, action, pending] = useActionState<ScheduleState, FormData>(setRunsOn, null);
  const [choice, setChoice] = useState(runsOn === "*" ? "*" : runsOn === instance ? "me" : "other");
  const [other, setOther] = useState(runsOn !== "*" && runsOn !== instance ? runsOn : "");
  const value = choice === "*" ? "*" : choice === "me" ? instance : other;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="runs_on" value={value} />
      <fieldset className="space-y-2 text-sm">
        <legend className="sr-only">Which instance runs the schedules</legend>
        <label className="flex items-start gap-2">
          <input type="radio" checked={choice === "me"} onChange={() => setChoice("me")} className="mt-1" />
          <span><strong>Only this instance ({instance})</strong>: it is the system of record. Other copies of the site
            (restored from its backup) stay quiet.</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" checked={choice === "other"} onChange={() => setChoice("other")} className="mt-1" />
          <span><strong>Only another instance</strong>, named
            <input value={other} onChange={(e) => { setOther(e.target.value); setChoice("other"); }} placeholder="e.g. nas"
              className="ml-2 w-36 rounded border border-stone-300 px-2 py-0.5 text-sm" aria-label="Other instance name" />
            {" "}(this one never runs timed jobs)</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" checked={choice === "*"} onChange={() => setChoice("*")} className="mt-1" />
          <span><strong>Every instance</strong> runs them (how it worked before; both copies collect).</span>
        </label>
      </fieldset>
      <button disabled={pending || (choice === "other" && !other.trim()) || value === runsOn} className={btn}>Save</button>
      <Message state={state} />
    </form>
  );
}

export function JobForm({ job, settings, nextAtLocal, minLocal, steps, stepLabels, tz }: {
  job: JobKey; settings: JobSettings; nextAtLocal: string; minLocal: string; steps: string[];
  stepLabels: Record<string, string>; tz: string;
}) {
  const [state, action, pending] = useActionState<ScheduleState, FormData>(saveJob, null);
  const [mode, setMode] = useState(settings.mode);
  const [enabled, setEnabled] = useState(settings.enabled);
  const modes: { v: JobSettings["mode"]; label: string }[] = [
    ...(job === "enrich" ? [{ v: "after_collect" as const, label: "Right after each scheduled collection" }] : []),
    { v: "daily", label: "At a time of day" },
    { v: "cron", label: "Custom (cron)" },
  ];
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="job" value={job} />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="enabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Runs on a schedule
      </label>
      <fieldset disabled={!enabled} className="space-y-4 disabled:opacity-60">
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {modes.map((m) => (
            <label key={m.v} className="flex items-center gap-1.5">
              <input type="radio" name="mode" value={m.v} checked={mode === m.v} onChange={() => setMode(m.v)} />{m.label}
            </label>
          ))}
        </div>
        {/* Rendered (and sent) whatever the mode, so switching back finds the old values. */}
        <div className={mode === "daily" ? "flex flex-wrap items-center gap-3 text-sm" : "hidden"}>
          <label className="flex items-center gap-2">Time
            <input type="time" name="time" defaultValue={settings.time} required
              className="rounded border border-stone-300 px-2 py-1" />
          </label>
          <span className="flex flex-wrap gap-1" role="group" aria-label="Days">
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1 rounded border border-stone-200 px-2 py-1 has-[:checked]:border-[var(--brand)] has-[:checked]:bg-stone-50">
                <input type="checkbox" name="day" value={i} defaultChecked={settings.days.includes(i)} />{d}
              </label>
            ))}
          </span>
        </div>
        <div className={mode === "cron" ? "text-sm" : "hidden"}>
          <label className="flex flex-wrap items-center gap-2">Cron
            <input name="cron" defaultValue={settings.cron} className="w-48 rounded border border-stone-300 px-2 py-1 font-mono text-sm" />
          </label>
          <p className="mt-1 text-xs text-stone-500">minute hour day-of-month month day-of-week, e.g. <code>0 */6 * * *</code> = every 6 hours.</p>
        </div>
        {job === "enrich" && (
          <div className="text-sm">
            <p className="font-medium">Steps</p>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {steps.map((s) => (
                <label key={s} className="flex items-center gap-2">
                  <input type="checkbox" name="step" value={s} defaultChecked={settings.steps?.includes(s)} />{stepLabels[s] ?? s}
                </label>
              ))}
            </div>
          </div>
        )}
        {mode !== "after_collect" && (
          <label className="block text-sm">
            <span className="font-medium">Next run at</span> <span className="text-stone-500">(optional, {tz} time)</span>
            <input type="datetime-local" name="next_at" defaultValue={nextAtLocal} min={minLocal}
              className="ml-2 rounded border border-stone-300 px-2 py-1" />
            <span className="mt-1 block text-xs text-stone-500">Runs once then, in place of any regular time before it (earlier
              brings the run forward, later puts it off). The regular schedule picks up after it.</span>
          </label>
        )}
      </fieldset>
      <div className="flex items-center gap-3">
        <button disabled={pending} className={primary}>{pending ? "Saving…" : "Save"}</button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function ClearNextAt({ job }: { job: JobKey }) {
  const [state, action, pending] = useActionState<ScheduleState, FormData>(clearNextAt, null);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="job" value={job} />
      <button disabled={pending} className="text-sm text-[var(--brand)] underline disabled:opacity-50">Drop the one-time run</button>
      {state && !state.ok && <Message state={state} />}
    </form>
  );
}
