"use client";

import { startTransition, useActionState } from "react";
import { Icon } from "@/components/visual";
import { revokeCorrection, saveCorrection } from "@/lib/correction-actions";

type Target = { meeting_id: number; item_idx: number } | { meeting_id: number; deadline_idx: number } | { document_id: number; page: number };

const input = "mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1 text-sm";
const lab = "block text-xs font-medium text-stone-700";

/**
 * The editor's Correct control on a meeting summary item, one of its deadlines or a document page. Correct = replace wrong words or a figure
 * with what the cited source prints; Remove (meeting items only) = the item is wrong or not real. Either applies
 * everywhere the source is used and outlives the AI summarizing it again.
 */
export function CorrectSource({ target, label = "Correct" }: { target: Target; label?: string }) {
  const [state, action, pending] = useActionState(saveCorrection, null);
  const meeting = "meeting_id" in target, item = "item_idx" in target;
  return (
    <details className="text-xs">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded border border-dashed border-stone-300 px-1.5 py-0.5 text-stone-500 hover:border-stone-400 hover:text-stone-800 [&::-webkit-details-marker]:hidden">
        <Icon name="PencilLine" size={12} />{label}
      </summary>
      {/* Submitted by hand so a refused correction keeps what was typed (React resets a form after its action). */}
      <form onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(fd));
      }} className="mt-2 max-w-xl space-y-2 rounded-md border border-stone-200 bg-stone-50 p-3 text-stone-700">
        {Object.entries(target).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label className={lab}>Wrong, exactly as shown<input name="wrong" className={input} placeholder="e.g. $2.61M, or a phrase" /></label>
        <label className={lab}>Should say<input name="right" className={input} placeholder="e.g. $2,850,000" /></label>
        <label className={lab}>Where the right version is printed
          <input name="cite" className={`${input} font-mono text-xs`} placeholder="Paste a document page link from this site, or “doc 12 p 4”" />
        </label>
        <label className={lab}>Why (kept in the log)<input name="reason" maxLength={500} className={input} /></label>
        <div className="flex flex-wrap gap-2">
          <button name="correction_action" value="correct" disabled={pending}
            className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 font-medium disabled:opacity-50">
            <Icon name="Check" size={12} />{pending ? "Checking…" : "Correct"}
          </button>
          {item && (
            <button name="correction_action" value="remove" disabled={pending}
              title="The item is wrong or not real: off every page, out of the AI's evidence, kept out after a re-summary."
              className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2 py-1 font-medium text-red-800 disabled:opacity-50">
              <Icon name="Trash2" size={12} />Remove this item
            </button>
          )}
        </div>
        <p className="text-[11px] leading-snug text-stone-500">
          Applies everywhere this {meeting ? "meeting" : "document"} is used (topic pages, money, search, the AI&apos;s evidence) and
          is kept when the AI {meeting ? "summarizes the meeting" : "reads the document"} again. Figures must be printed on the cited page.
          {item && <> <strong>Remove this item</strong> needs only a reason.</>}
        </p>
        {state && <p role="status" className={`text-xs ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</p>}
      </form>
    </details>
  );
}

export function UndoCorrection({ id, label = "Undo" }: { id: number; label?: string }) {
  const [state, action, pending] = useActionState(revokeCorrection, null);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-0.5 text-xs font-medium disabled:opacity-50">
        <Icon name="Undo2" size={12} />{label}
      </button>
      {state && !state.ok && <p role="status" className="text-xs text-red-700">{state.message}</p>}
    </form>
  );
}
