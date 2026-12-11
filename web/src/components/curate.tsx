"use client";

import { startTransition, useActionState } from "react";
import { Icon } from "@/components/visual";
import { curate, uncurate, type CurateState } from "@/app/topics/[id]/actions";

/** What a remove/hide points at (see worker/towndigest/curation.py). */
export type CurateTarget =
  | { target_kind: "key_number"; topic_id: string; unit: string; value: number; label: string }
  | { target_kind: "timeline"; topic_id: string; date: string; meeting_id: number | null; entry: string }
  | { target_kind: "mention"; topic_id: string; ref: string; label: string };

const msg = (s: CurateState) => s && (
  <p role="status" className={`mt-1.5 text-xs ${s.ok ? "text-green-700" : "text-red-700"}`}>{s.message}</p>
);

/**
 * The editor's menu on one item of a topic page: Hide (off this page; the AI still uses it) or Remove (wrong or
 * off-topic: off the page, out of the AI's evidence, and future AI rewrites may not restate it).
 */
export function CurateMenu({ target, className = "" }: { target: CurateTarget; className?: string }) {
  const [state, action, pending] = useActionState(curate, null);
  return (
    <details className={`group text-xs ${className}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded border border-dashed border-stone-300 px-1.5 py-0.5 text-stone-500 hover:border-stone-400 hover:text-stone-800 [&::-webkit-details-marker]:hidden">
        <Icon name="PencilLine" size={12} />Edit
      </summary>
      {/* Submitted by hand so a refused remove (no reason) keeps the form as typed; the clicked button names the action. */}
      <form onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(fd));
      }} className="mt-2 space-y-2 rounded-md border border-stone-200 bg-stone-50 p-2.5 text-stone-700">
        <input type="hidden" name="target" value={JSON.stringify(target)} />
        <label className="block">Why (one line; needed to remove)
          <input name="reason" maxLength={300} className="mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs"
            placeholder="e.g. figure is from FY24, not this project" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button name="action" value="hide" disabled={pending}
            className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 font-medium disabled:opacity-50"
            title="Take it off this page. The AI still uses it in summaries.">
            <Icon name="EyeOff" size={12} />Hide
          </button>
          <button name="action" value="remove" disabled={pending}
            className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2 py-1 font-medium text-red-800 disabled:opacity-50"
            title="Wrong or off-topic: off this page, out of the AI's evidence, and future AI rewrites won't add it back.">
            <Icon name="Trash2" size={12} />Remove
          </button>
        </div>
        <p className="text-[11px] leading-snug text-stone-500"><strong>Hide</strong>: off this page, the AI still uses it.{" "}
          <strong>Remove</strong>: wrong or off-topic; the AI won&apos;t use it or bring it back.</p>
        {msg(state)}
      </form>
    </details>
  );
}

export function UndoCuration({ id }: { id: number }) {
  const [state, action, pending] = useActionState(uncurate, null);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-0.5 text-xs font-medium disabled:opacity-50">
        <Icon name="Undo2" size={12} />Undo
      </button>
      {state && !state.ok && msg(state)}
    </form>
  );
}
