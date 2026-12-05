"use client";

import { useActionState } from "react";
import { startRun, uploadDatabank, type RunState } from "./actions";

const msg = (s: RunState) => s && <span className={`text-sm ${s.ok ? "text-green-700" : "text-red-700"}`}>{s.message}</span>;

export function DatabankUpload({ report }: { report: string }) {
  const [state, action, pending] = useActionState<RunState, FormData>(uploadDatabank, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="report" value={report} />
      <input type="file" name="file" accept=".xlsx,.xlsm,.csv" required aria-label="Exported report file"
        className="max-w-[16rem] text-sm file:mr-2 file:rounded file:border file:border-stone-300 file:bg-white file:px-2 file:py-1 file:text-sm" />
      <button disabled={pending}
        className="rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
        {pending ? "Uploading…" : "Upload"}
      </button>
      {msg(state)}
    </form>
  );
}

export function ReimportButton({ sources, label }: { sources: string; label: string }) {
  const [state, action, pending] = useActionState<RunState, FormData>(startRun, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="sources" value={sources} />
      <button name="mode" value="manual" disabled={pending}
        className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium disabled:opacity-50">
        {label}
      </button>
      {msg(state)}
    </form>
  );
}
