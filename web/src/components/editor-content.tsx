"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { Icon } from "@/components/visual";
import { archiveContent, type CurateState, saveContent } from "@/app/topics/[id]/actions";

type Kind = "summary" | "note" | "key_number" | "timeline_event";

/** Values for editing an existing item (citations as text lines, built on the server). */
export type ContentValues = {
  id?: number; kind: Kind; title?: string | null; body?: string | null; citations?: string; feeds_ai?: boolean;
  label?: string; value?: number; unit?: string; as_of?: string | null; is_estimate?: boolean; date?: string; board?: string | null;
};

const input = "mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-sm";
const lab = "block text-xs font-medium text-stone-600";

const ADD_LABEL: Record<Kind, string> = {
  summary: "Add a summary or note", note: "Add a summary or note", key_number: "Add a key number", timeline_event: "Add a timeline event",
};

const SOURCES_HELP = "One per line: paste the link of a document page or meeting on this site, or write “doc 12 p 4” / “meeting 45”.";

function Fields({ v, topicId }: { v: ContentValues; topicId: string }) {
  const text = v.kind === "summary" || v.kind === "note";
  return (
    <>
      <input type="hidden" name="topic_id" value={topicId} />
      {v.id && <input type="hidden" name="id" value={v.id} />}
      {text ? (
        <>
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-1.5"><input type="radio" name="kind" value="summary" defaultChecked={v.kind === "summary"} />
              Summary from sources <span className="text-xs text-stone-500">(every $ figure checked against a cited page)</span></label>
            <label className="inline-flex items-center gap-1.5"><input type="radio" name="kind" value="note" defaultChecked={v.kind === "note"} />
              Editor&apos;s note <span className="text-xs text-stone-500">(your own analysis, shown as such)</span></label>
          </fieldset>
          <label className={lab}>Title (optional)<input name="title" defaultValue={v.title ?? ""} maxLength={200} className={input} /></label>
          <label className={lab}>Text<textarea name="body" defaultValue={v.body ?? ""} rows={7} className={input}
            placeholder={"Paragraphs separated by a blank line. Lines starting with “- ” become a list.\nGlossary words: {{circuit-breaker}}"} /></label>
        </>
      ) : (
        <input type="hidden" name="kind" value={v.kind} />
      )}
      {v.kind === "key_number" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={`${lab} sm:col-span-2`}>Label<input name="label" required defaultValue={v.label ?? ""} maxLength={200} className={input}
            placeholder="e.g. FY28 school budget increase requested" /></label>
          <label className={lab}>Value (as printed)<input name="value" required defaultValue={v.value ?? ""} className={input} placeholder="1,412,000" /></label>
          <label className={lab}>Unit
            <select name="unit" defaultValue={v.unit ?? "usd"} className={input}>
              <option value="usd">Dollars</option><option value="pct">Percent</option><option value="count">Count</option>
              <option value="usd_per_1000">$ per $1,000 (tax rate)</option><option value="other">Other</option>
            </select>
          </label>
          <label className={lab}>As of (optional)<input type="date" name="as_of" defaultValue={v.as_of ?? ""} className={input} /></label>
          <label className="mt-5 inline-flex items-center gap-1.5 text-sm"><input type="checkbox" name="is_estimate" defaultChecked={v.is_estimate} />Estimate</label>
        </div>
      )}
      {v.kind === "timeline_event" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={lab}>Date<input type="date" name="date" required defaultValue={v.date ?? ""} className={input} /></label>
          <label className={lab}>Board (optional)<input name="board" defaultValue={v.board ?? ""} className={input} placeholder="School Committee" /></label>
          <label className={`${lab} sm:col-span-2`}>What happened<textarea name="body" required defaultValue={v.body ?? ""} rows={2} className={input} /></label>
        </div>
      )}
      <label className={lab}>Sources{v.kind === "note" ? " (optional)" : ""}
        <textarea name="citations" defaultValue={v.citations ?? ""} rows={2} className={`${input} font-mono text-xs`} placeholder={SOURCES_HELP} />
        <span className="mt-0.5 block font-normal text-stone-500">{SOURCES_HELP}</span>
      </label>
      <label className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" name="feeds_ai" defaultChecked={v.feeds_ai ?? true} />
        Use in future AI summaries of this topic</label>
    </>
  );
}

function ContentForm({ v, topicId, onSaved }: { v: ContentValues; topicId: string; onSaved?: () => void }) {
  const [state, action, pending] = useActionState(saveContent, null as CurateState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      if (!v.id) ref.current?.reset();
      onSaved?.();
    }
  }, [state, v.id, onSaved]);
  return (
    // Submitted by hand, not through the form's action prop: React resets a form after its action runs, which would wipe
    // what the editor typed when the worker refuses it (a figure not on the cited page). A new item is cleared on success.
    <form ref={ref} onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)); }}
      className="mt-2 space-y-3 rounded-lg border border-stone-200 bg-stone-50 p-3">
      <Fields v={v} topicId={topicId} />
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          <Icon name="Check" size={14} />{pending ? "Checking…" : v.id ? "Save" : "Add"}
        </button>
        {state && <p role="status" className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</p>}
      </div>
    </form>
  );
}

/** "+ Add …" under a section, for signed-in editors in edit mode. */
export function AddContent({ kind, topicId }: { kind: Kind; topicId: string }) {
  return (
    <details className="group mt-4 text-sm">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md border border-dashed border-stone-400 px-2.5 py-1 font-medium text-stone-700 hover:bg-stone-50 [&::-webkit-details-marker]:hidden">
        <Icon name="NotebookPen" size={14} />{ADD_LABEL[kind]}
      </summary>
      <ContentForm v={{ kind }} topicId={topicId} />
    </details>
  );
}

/** Edit / Take down on one editor item. */
export function ContentActions({ v, topicId }: { v: ContentValues & { id: number }; topicId: string }) {
  const [state, action, pending] = useActionState(archiveContent, null as CurateState);
  return (
    <div className="mt-2 flex flex-wrap items-start gap-2 text-xs">
      <details className="group w-full">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded border border-dashed border-stone-300 px-1.5 py-0.5 text-stone-600 hover:text-stone-900 [&::-webkit-details-marker]:hidden">
          <Icon name="PencilLine" size={12} />Edit
        </summary>
        <ContentForm v={v} topicId={topicId} />
      </details>
      <form action={action}>
        <input type="hidden" name="id" value={v.id} />
        <button disabled={pending} className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-1.5 py-0.5 font-medium text-red-800 disabled:opacity-50">
          <Icon name="Trash2" size={12} />Take down
        </button>
      </form>
      {state && !state.ok && <p role="status" className="text-red-700">{state.message}</p>}
    </div>
  );
}
