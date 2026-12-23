"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";
import { DATED_TYPES, ENRICH_STEPS, GROUPS, INBOX_TYPES, type SourceInfo } from "@/lib/sources";
import { startCustomRun, startEnrich, startRun, stopRun, type RunState } from "./actions";

/** After the worker accepts a run its row appears a moment later: refresh once so the live panel picks it up. */
function useRefreshAfter(state: RunState) {
  const router = useRouter();
  useEffect(() => {
    if (!state?.ok) return;
    const t = setTimeout(() => router.refresh(), 2500);
    return () => clearTimeout(t);
  }, [state, router]);
}

function Message({ state }: { state: RunState }) {
  return state ? <p className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</p> : null;
}

export function RunNowButton({ busy, main = false }: { busy: boolean; /** The solid button, where starting a run is the page's point. */ main?: boolean }) {
  const [state, action, pending] = useActionState<RunState, FormData>(startRun, null);
  useRefreshAfter(state);
  return (
    <form action={action} className="space-y-2">
      <button disabled={pending || busy}
        className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${main ? "bg-[var(--brand)] text-white hover:bg-[var(--brand-ink)]" : "border border-stone-300 bg-white hover:bg-stone-50"}`}>
        {busy ? "A run is going" : pending ? "Starting…" : "Run now"}
      </button>
      <Message state={state} />
    </form>
  );
}

export function StopButton({ run, requested }: { run: number; requested: boolean }) {
  const [state, action, pending] = useActionState<RunState, FormData>(stopRun, null);
  return (
    <form action={action} className="text-right">
      <input type="hidden" name="run" value={run} />
      <button disabled={pending || requested} title="Ends the run after the step it is on; what it collected is kept"
        className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-50">
        {requested || state?.ok ? "Stopping…" : "Stop"}
      </button>
      {state && !state.ok && <Message state={state} />}
    </form>
  );
}

/** YYYY-MM-DD in local time (toISOString would give tomorrow's date on a US evening). */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86400000));

const PRESETS: { label: string; since: () => string; until: () => string }[] = [
  { label: "Last 30 days", since: () => daysAgo(30), until: () => daysAgo(0) },
  { label: "Last 90 days", since: () => daysAgo(90), until: () => daysAgo(0) },
  { label: "Last 6 months", since: () => daysAgo(182), until: () => daysAgo(0) },
  { label: "Last year", since: () => daysAgo(365), until: () => daysAgo(0) },
  { label: "Next 30 days", since: () => daysAgo(0), until: () => daysAgo(-30) },
];

/** Pick dates and sources, then start. Meeting sources keep to the dates; the rest check everything. */
export function CustomRunForm({ sources, busy }: { sources: SourceInfo[]; busy: boolean }) {
  const [state, action, pending] = useActionState<RunState, FormData>(startCustomRun, null);
  useRefreshAfter(state);
  const [since, setSince] = useState(daysAgo(30));
  const [until, setUntil] = useState(daysAgo(0));
  const usable = useMemo(() => sources.filter((s) => s.enabled), [sources]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(usable.filter((s) => s.group === "meetings").map((s) => s.id)));
  const toggle = (ids: string[], on: boolean) =>
    setPicked((p) => { const n = new Set(p); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });
  const days = Math.round((new Date(until).getTime() - new Date(since).getTime()) / 86400000) + 1;
  const pickedSources = usable.filter((s) => picked.has(s.id));
  const dated = pickedSources.filter((s) => DATED_TYPES.has(s.type)).length;
  const yt = pickedSources.filter((s) => s.type === "youtube_channel").length;

  return (
    <form action={action} className="space-y-4">
      <fieldset>
        <legend className="text-sm font-medium">1. Dates</legend>
        <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">From
            <input type="date" name="since" value={since} max={until} onChange={(e) => setSince(e.target.value)} required
              className="rounded border border-stone-300 px-2 py-1" />
          </label>
          <label className="flex flex-col gap-1">To
            <input type="date" name="until" value={until} min={since} onChange={(e) => setUntil(e.target.value)} required
              className="rounded border border-stone-300 px-2 py-1" />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => { setSince(p.since()); setUntil(p.until()); }}
                className="rounded-full border border-stone-300 bg-white px-2.5 py-1 text-xs hover:bg-stone-100">{p.label}</button>
            ))}
          </div>
        </div>
        <p className="mt-1 text-xs text-stone-500">
          {days > 0 ? `${days.toLocaleString()} days. ` : ""}Meetings dated in this range are checked for new or changed
          agendas, packets, minutes, videos and captions. Files already collected and unchanged are skipped.
        </p>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-medium">2. Sources <span className="font-normal text-stone-500">· {picked.size} of {usable.length} chosen</span></legend>
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          {GROUPS.map((g) => {
            const list = usable.filter((s) => s.group === g.key);
            if (!list.length) return null;
            const all = list.every((s) => picked.has(s.id));
            return (
              <div key={g.key} className="rounded-md border border-stone-200 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{g.label}</span>
                  <button type="button" onClick={() => toggle(list.map((s) => s.id), !all)}
                    className="text-xs text-[var(--brand)] hover:underline">{all ? "None" : "All"}</button>
                </div>
                <p className="mt-0.5 text-xs text-stone-500">{g.note}</p>
                <ul className="mt-2 space-y-1">
                  {list.map((s) => (
                    <li key={s.id}>
                      <label className="flex items-start gap-2 text-sm">
                        <input type="checkbox" name="source" value={s.id} checked={picked.has(s.id)}
                          onChange={(e) => toggle([s.id], e.target.checked)} className="mt-0.5" />
                        <span>
                          {s.label}
                          {INBOX_TYPES.has(s.type) && <span className="ml-1 text-xs text-stone-400">(reads uploaded files)</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-medium">3. Note <span className="font-normal text-stone-500">(optional, shown in the run history)</span></legend>
        <input name="label" maxLength={120} placeholder="e.g. fill in spring 2025 school committee meetings"
          className="mt-2 w-full max-w-xl rounded border border-stone-300 px-2 py-1 text-sm" />
      </fieldset>

      <div className="space-y-1 text-xs text-stone-500">
        {dated > 0 && days > 120 && (
          <p className="text-amber-800">
            Long ranges are slow: every meeting in range is one or more requests at the town site&apos;s 3-second pace, and each
            long YouTube window only fills the queue; the videos are fetched over the next hours (Admin → YouTube).
          </p>
        )}
        {yt > 0 && <p>If YouTube asks us to slow down, all YouTube sources pause for a few hours on their own.</p>}
        <p>Runs in the worker beside the document catalog; one collection run at a time. You can stop it from the progress panel.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending || busy || picked.size === 0}
          className="rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "A run is going" : pending ? "Starting…" : `Start custom run`}
        </button>
        <Message state={state} />
      </div>
    </form>
  );
}

/** Start an enrichment run: pick any steps (presets: nightly set, none, AI only), then run just those, in the worker's order. */
export function EnrichForm({ busy, provider }: { busy: boolean; provider: string | null }) {
  const [state, action, pending] = useActionState<RunState, FormData>(startEnrich, null);
  useRefreshAfter(state);
  const nightly = useMemo(() => ENRICH_STEPS.filter((s) => s.nightly).map((s) => s.id), []);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(nightly));
  const set = (ids: string[]) => setPicked(new Set(ids));
  const toggle = (id: string, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
  const preset = "text-xs text-[var(--brand)] hover:underline";
  const usesAi = ENRICH_STEPS.some((s) => s.ai && picked.has(s.id));
  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-medium">Steps to run</span>
        <button type="button" className={preset} onClick={() => set(nightly)}>Nightly set</button>
        <button type="button" className={preset} onClick={() => set(ENRICH_STEPS.map((s) => s.id))}>All</button>
        <button type="button" className={preset} onClick={() => set(ENRICH_STEPS.filter((s) => !s.ai).map((s) => s.id))}>No-AI only</button>
        <button type="button" className={preset} onClick={() => set([])}>None</button>
      </div>
      <ul className="space-y-1.5">
        {ENRICH_STEPS.map((s) => (
          <li key={s.id}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="step" value={s.id} checked={picked.has(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} className="mt-1" />
              <span>
                <span className="font-medium">{s.label}</span>
                {s.ai && <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600">uses AI</span>}
                {!s.nightly && <span className="ml-1.5 text-xs text-stone-500">(not in the nightly run)</span>}
                <span className="block text-xs text-stone-500">{s.note}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-stone-500">
        Steps run in the order listed. {usesAi && <>AI steps use {provider ? <>the <strong>{provider}</strong> API key{provider.startsWith("fallback") ? "s" : ""} in .env</> : "the API provider in .env (none is set, so they will be skipped)"}. </>}
        Reconciling the review queue and rewriting topic pages stay with Claude (&ldquo;refresh the town data&rdquo;).
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending || busy || picked.size === 0}
          className="rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Enrichment is running" : pending ? "Starting…" : picked.size === 0 ? "Choose a step" : `Run ${picked.size} step${picked.size > 1 ? "s" : ""}`}
        </button>
        <Message state={state} />
      </div>
    </form>
  );
}
