"use client";

import { useActionState } from "react";
import { startRun, type RunState } from "./actions";

export function RunButtons() {
  const [state, action, pending] = useActionState<RunState, FormData>(startRun, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button name="mode" value="manual" disabled={pending}
        className="rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        Run now
      </button>
      <button name="mode" value="backfill" disabled={pending}
        className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50">
        Backfill 180 days
      </button>
      {state && <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
    </form>
  );
}
