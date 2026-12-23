"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { checkSorted, type RunState, sortTitles } from "../actions";

const btn = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-50";
const note = (s: RunState) => (s ? <span role="status" className={`text-sm ${s.ok ? "text-green-700" : "text-red-700"}`}>{s.message}</span> : null);

export function SortNow({ waiting, busy }: { waiting: number; busy: boolean }) {
  const [state, action, pending] = useActionState<RunState, FormData>(sortTitles, null);
  const router = useRouter();
  useEffect(() => {
    if (!state?.ok) return;
    const t = setTimeout(() => router.refresh(), 15000);
    return () => clearTimeout(t);
  }, [state, router]);
  const off = pending || busy || waiting === 0;
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button disabled={off} className="rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {busy ? "Enrichment is running" : pending ? "Starting…" : waiting ? `Sort ${waiting.toLocaleString()} now` : "Nothing to sort"}
      </button>
      <button name="download" value="1" disabled={off} className={btn}>Sort, then download what is kept</button>
      {!(state?.ok && waiting === 0) && note(state)}
    </form>
  );
}

const CHOICES = [["read", "Read"], ["search", "Search only"], ["out", "Leave out"]] as const;

/** One sorted title: its answer is marked; "Right" keeps it, another button changes it. */
export function CheckSorted({ id, now, title }: { id: string; now: "read" | "search" | "out"; title: string }) {
  const [state, action, pending] = useActionState<RunState, FormData>(checkSorted, null);
  const small = "rounded border px-2 py-1 text-xs disabled:opacity-50";
  return (
    <form action={action} className="flex flex-wrap items-center gap-1.5 lg:justify-end">
      <input type="hidden" name="key" value={id} />
      <button name="choice" value="accept" disabled={pending} aria-label={`Right: ${title}`}
        className={`${small} border-[var(--brand)] bg-[var(--brand)] font-medium text-white`}>Right</button>
      {CHOICES.filter(([v]) => v !== now).map(([v, label]) => (
        <button key={v} name="choice" value={v} disabled={pending} aria-label={`${label}: ${title}`} className={`${small} border-stone-300 bg-white hover:bg-stone-100`}>{label}</button>
      ))}
      {state && !state.ok && note(state)}
    </form>
  );
}

export function AcceptAll({ keys }: { keys: string[] }) {
  const [state, action, pending] = useActionState<RunState, FormData>(checkSorted, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="choice" value="accept" />
      {keys.map((k) => <input key={k} type="hidden" name="key" value={k} />)}
      <button disabled={pending} className={btn} onClick={(e) => { if (!confirm(`Mark ${keys.length === 1 ? "it" : `all ${keys.length}`} as right?`)) e.preventDefault(); }}>{keys.length === 1 ? "It is right" : `All ${keys.length} are right`}</button>
      {note(state)}
    </form>
  );
}
