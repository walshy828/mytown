"use client";

import { useActionState } from "react";
import { Icon } from "@/components/visual";
import { cleanupOutputs } from "@/lib/transcript-actions";

export function fmtBytes(n: number): string {
  return n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
}

/** Delete the Mac run's working files of imported transcripts (one, or all). The site keeps the full output and the
 *  transcript, so corrections and voice matching don't need them; the worker re-checks that before deleting. */
export function CleanupTranscript({ file, bytes, count }: { file?: string; bytes: number; count?: number }) {
  const [state, action, pending] = useActionState(cleanupOutputs, null);
  const all = !file;
  return (
    <form action={action} className="inline-flex flex-wrap items-center gap-2"
      onSubmit={(e) => { if (!confirm(all ? `Delete the working files of ${count} imported transcripts (${fmtBytes(bytes)})? The imported transcripts stay.`
        : `Delete the working files (${fmtBytes(bytes)})? The imported transcript stays.`)) e.preventDefault(); }}>
      {all ? <input type="hidden" name="all" value="1" /> : <input type="hidden" name="file" value={file} />}
      <button disabled={pending} className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium hover:bg-stone-50 disabled:opacity-50">
        <Icon name="Trash2" size={14} />{pending ? "Deleting…" : all ? `Clean up all (${fmtBytes(bytes)})` : `Delete working files (${fmtBytes(bytes)})`}
      </button>
      {state && <span role="status" className={`text-xs ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</span>}
    </form>
  );
}
