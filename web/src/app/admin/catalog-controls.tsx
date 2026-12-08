"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { startCatalog, stopCatalog, type RunState } from "./actions";

/** Start or stop a document catalog run from the admin page. */
export function CatalogControls({ running, listLeft, toRead }: { running: boolean; listLeft: number; toRead: number }) {
  const [started, start, starting] = useActionState<RunState, FormData>(startCatalog, null);
  const [stopped, stop, stopping] = useActionState<RunState>(stopCatalog, null);
  const [msg, setMsg] = useState<RunState>(null);   // the result of whichever button was pressed last
  useEffect(() => setMsg(started), [started]);
  useEffect(() => setMsg(stopped), [stopped]);
  const router = useRouter();
  // The run's row appears a moment after the worker accepts it: refresh once it has, so live updates start.
  useEffect(() => {
    if (!msg?.ok) return;
    const t = setTimeout(() => router.refresh(), 3000);
    return () => clearTimeout(t);
  }, [msg, router]);
  const input = "w-24 rounded border border-stone-300 px-2 py-1 text-right";
  return (
    <div className="mt-3 rounded-lg border border-stone-200 bg-white p-4 text-sm">
      {running ? (
        <form action={stop} className="flex flex-wrap items-center gap-3">
          <button disabled={stopping} className="rounded-md border border-red-300 bg-white px-4 py-2 font-medium text-red-800 hover:bg-red-50 disabled:opacity-50">
            Stop
          </button>
          <span className="text-stone-600">Stops before the next request. Listing and downloading pick up where they left off next time; the OCR workers keep reading what is queued.</span>
        </form>
      ) : (
        <form action={start} className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">List <input name="list" type="number" min={0} max={20000} defaultValue={Math.min(listLeft, 20000)} className={input} /> IDs</label>
          <label className="flex items-center gap-2">then download <input name="read" type="number" min={0} max={5000} defaultValue={0} className={input} /> files</label>
          <button disabled={starting} className="rounded-md bg-[var(--brand)] px-4 py-2 font-medium text-white disabled:opacity-50">Start</button>
          <button name="mode" value="new" disabled={starting} formNoValidate
            className="rounded-md border border-stone-300 bg-white px-4 py-2 font-medium hover:bg-stone-100 disabled:opacity-50">
            Check for new files
          </button>
          <span className="w-full text-xs text-stone-500">
            {listLeft.toLocaleString()} IDs left to list, {toRead.toLocaleString()} files waiting to be downloaded. Downloads go into the read queue, where the OCR workers read them. Check for new files looks only
            above the highest ID listed (plus a 50-file recheck and the Archive Center lists); the nightly run does the same. Runs in the worker at the
            3-second pace, beside the nightly collection. A worker rebuild or restart ends a run; start it again to resume.
          </span>
        </form>
      )}
      {msg && <p className={`mt-2 ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.message}</p>}
    </div>
  );
}
