"use client";

import { useActionState, useState } from "react";
import type { Schedule, ScheduleKind } from "@/lib/schedule-shape";
import { saveSchedule, scheduleAction, type ScheduleState, setPaused, setRunsOn } from "./actions";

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

export type StepInfo = { id: string; label: string; note: string; ai: boolean };
export type FormOptions = {
  steps: StepInfo[]; sources: { id: string; label: string }[]; others: { id: string; name: string }[]; minLocal: string; tz: string;
};

const field = "rounded border border-stone-300 bg-white px-2 py-1";
const link = "text-xs text-[var(--brand)] hover:underline";

/** One schedule's settings. Without an id it adds a new one. */
export function ScheduleForm({ s, nextAtLocal = "", opts, onDone }: { s: Schedule; nextAtLocal?: string; opts: FormOptions; onDone?: () => void }) {
  const [state, action, pending] = useActionState<ScheduleState, FormData>(async (prev, form) => {
    const out = await saveSchedule(prev, form);
    if (out?.ok) onDone?.();
    return out;
  }, null);
  const [mode, setMode] = useState(s.mode);
  const [picked, setPicked] = useState(() => new Set(s.steps ?? []));
  const [some, setSome] = useState(!!s.sources?.length);
  const others = opts.others.filter((o) => o.id !== s.id);
  const pick = (ids: string[]) => setPicked(new Set(ids));
  return (
    <form action={action} className="space-y-4 text-sm">
      <input type="hidden" name="id" value={s.id} />
      <input type="hidden" name="kind" value={s.kind} />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 font-medium">Name
          <input name="name" defaultValue={s.name} required maxLength={60} className={`${field} w-64 font-normal`} />
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={s.enabled} />On</label>
      </div>

      <fieldset className="space-y-3">
        <legend className="font-medium">When</legend>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
          {([["daily", "At a time of day"], ...(others.length ? [["after", "Right after another schedule"]] : []), ["cron", "Custom (cron)"]] as [Schedule["mode"], string][]).map(([v, label]) => (
            <label key={v} className="flex items-center gap-1.5">
              <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} />{label}
            </label>
          ))}
        </div>
        {/* All rendered (and sent) whatever the choice, so switching back finds the old values. */}
        <div className={mode === "daily" ? "flex flex-wrap items-center gap-3" : "hidden"}>
          <label className="flex items-center gap-2">Time <input type="time" name="time" defaultValue={s.time} required className={field} /></label>
          <span className="flex flex-wrap gap-1" role="group" aria-label="Days">
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1 rounded border border-stone-200 px-2 py-1 has-[:checked]:border-[var(--brand)] has-[:checked]:bg-stone-50">
                <input type="checkbox" name="day" value={i} defaultChecked={s.days.includes(i)} />{d}
              </label>
            ))}
          </span>
        </div>
        {others.length > 0 && (
          <label className={mode === "after" ? "flex flex-wrap items-center gap-2" : "hidden"}>Starts when this one finishes
            <select name="after" defaultValue={s.after ?? others[0].id} className={field}>
              {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
        )}
        <div className={mode === "cron" ? "" : "hidden"}>
          <label className="flex flex-wrap items-center gap-2">Cron <input name="cron" defaultValue={s.cron} className={`${field} w-48 font-mono`} /></label>
          <p className="mt-1 text-xs text-stone-500">minute hour day-of-month month day-of-week, e.g. <code>0 */6 * * *</code> = every 6 hours.</p>
        </div>
        {mode !== "after" && (
          <label className="block">Next run at <span className="text-stone-500">(optional, once, {opts.tz} time)</span>
            <input type="datetime-local" name="next_at" defaultValue={nextAtLocal} min={opts.minLocal} className={`${field} ml-2`} />
            <span className="mt-1 block text-xs text-stone-500">Replaces any regular time before it: earlier brings the run forward, later puts it off.</span>
          </label>
        )}
      </fieldset>

      {s.kind === "enrich" && (
        <fieldset>
          <legend className="font-medium">Steps</legend>
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-stone-500">
            They run in this order.
            <button type="button" className={link} onClick={() => pick(opts.steps.filter((x) => x.ai).map((x) => x.id))}>AI only</button>
            <button type="button" className={link} onClick={() => pick(opts.steps.filter((x) => !x.ai).map((x) => x.id))}>No-AI only</button>
            <button type="button" className={link} onClick={() => pick([])}>None</button>
          </p>
          <div className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2 xl:grid-cols-3">
            {/* Saved steps the worker doesn't know: listed so they are sent back, and so they can be unticked. */}
            {(s.steps ?? []).filter((id) => !opts.steps.some((x) => x.id === id)).map((id) => (
              <label key={id} className="flex items-start gap-2">
                <input type="checkbox" name="step" value={id} checked={picked.has(id)} className="mt-1"
                  onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(id); else n.delete(id); setPicked(n); }} />
                <span>{id}<span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600">unknown to the worker: skipped</span></span>
              </label>
            ))}
            {opts.steps.map((x) => (
              <label key={x.id} className="flex items-start gap-2" title={x.note}>
                <input type="checkbox" name="step" value={x.id} checked={picked.has(x.id)} className="mt-1"
                  onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(x.id); else n.delete(x.id); setPicked(n); }} />
                <span>{x.label}{x.ai && <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600">uses AI</span>}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {s.kind === "collect" && (
        <fieldset>
          <legend className="font-medium">Sources</legend>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            <label className="flex items-center gap-1.5"><input type="radio" name="which" value="all" checked={!some} onChange={() => setSome(false)} />Every source, new ones included</label>
            <label className="flex items-center gap-1.5"><input type="radio" name="which" value="some" checked={some} onChange={() => setSome(true)} />Only these</label>
          </div>
          <div className={some ? "mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-3" : "hidden"}>
            {opts.sources.map((x) => (
              <label key={x.id} className="flex items-center gap-2"><input type="checkbox" name="source" value={x.id} defaultChecked={s.sources?.includes(x.id)} />{x.label}</label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={primary}>{pending ? "Saving…" : s.id ? "Save" : "Add schedule"}</button>
        {onDone && <button type="button" onClick={onDone} className={btn}>Cancel</button>}
        <Message state={state} />
      </div>
    </form>
  );
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** Add a schedule: start from a ready-made one or a blank of each kind, then change what you like before saving. */
export function AddSchedule({ opts, collectId }: { opts: FormOptions; collectId: string | null }) {
  const [draft, setDraft] = useState<{ s: Schedule; n: number } | null>(null);
  const [n, setN] = useState(0);
  const make = (name: string, kind: ScheduleKind, more: Partial<Schedule> = {}) => {
    setDraft({ n, s: { id: "", name, kind, enabled: true, mode: "daily", after: null, time: "13:00", days: EVERY_DAY, cron: "", next_at: null,
      ...(kind === "enrich" ? { steps: [] } : {}), ...(kind === "collect" ? { sources: [] } : {}), ...more } });
    setN(n + 1);
  };
  const templates: { label: string; note: string; go: () => void }[] = [
    { label: "Sort and download", note: "New titles sorted by AI and the kept files fetched, right after the collection",
      go: () => make("Sort and download", "enrich", { steps: ["sort-titles", "download"], ...(collectId ? { mode: "after" as const, after: collectId } : { time: "05:30" }) }) },
    { label: "AI catch-up", note: "A second try later in the day for summaries, headlines and previews",
      go: () => make("AI catch-up", "enrich", { steps: ["summaries", "headlines", "previews", "match", "rank"] }) },
    { label: "Another collection", note: "All or some sources at another time", go: () => make("Afternoon collection", "collect") },
    { label: "Blank enrichment", note: "Choose the steps yourself", go: () => make("New enrichment", "enrich") },
    { label: "Digest", note: "The weekly roll-up", go: () => make("Weekly digest", "digest", { time: "08:00", days: [6] }) },
  ];
  if (draft) {
    return (
      <div className="rounded-lg border border-[var(--brand)] bg-white p-4">
        <h3 className="mb-3 font-medium">New schedule</h3>
        <ScheduleForm key={draft.n} s={draft.s} opts={opts} onDone={() => setDraft(null)} />
      </div>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      {templates.map((t) => (
        <button key={t.label} type="button" onClick={t.go} className="rounded-lg border border-dashed border-stone-300 bg-white p-3 text-left text-sm hover:border-[var(--brand)]">
          <span className="font-medium text-[var(--brand)]">+ {t.label}</span>
          <span className="mt-0.5 block text-xs text-stone-600">{t.note}</span>
        </button>
      ))}
    </div>
  );
}

/** Turn on or off, copy, delete, drop the one-time run. */
export function ScheduleButtons({ id, name, enabled, oneTime }: { id: string; name: string; enabled: boolean; oneTime: boolean }) {
  const [state, action, pending] = useActionState<ScheduleState, FormData>(scheduleAction, null);
  const small = "rounded border border-stone-300 bg-white px-2 py-1 text-xs hover:bg-stone-100 disabled:opacity-50";
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-1.5">
      <input type="hidden" name="id" value={id} />
      {oneTime && <button name="act" value="clear" disabled={pending} className={small}>Drop the one-time run</button>}
      <button name="act" value="toggle" disabled={pending} className={small} aria-label={`Turn ${enabled ? "off" : "on"} ${name}`}>{enabled ? "Turn off" : "Turn on"}</button>
      <button name="act" value="copy" disabled={pending} className={small} aria-label={`Copy ${name}`}>Copy</button>
      <button name="act" value="delete" disabled={pending} className={small} aria-label={`Delete ${name}`}
        onClick={(e) => { if (!confirm(`Delete the schedule "${name}"?`)) e.preventDefault(); }}>Delete</button>
      {state && !state.ok && <span className="w-full text-right"><Message state={state} /></span>}
    </form>
  );
}
