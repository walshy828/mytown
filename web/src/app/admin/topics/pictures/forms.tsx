"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { Icon } from "@/components/visual";
import { PICTURE_KINDS, type PictureKind } from "@/lib/picture-kinds";
import { BTN, BTN_MAIN } from "../../admin-header";
import { addPicture, decidePicture } from "./actions";

const input = "mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-sm font-normal text-stone-900";
const lab = "block text-xs font-medium text-stone-600";
type Words = { kind?: PictureKind; caption?: string; alt?: string; credit?: string; is_lead?: boolean };

function WordFields({ v }: { v: Words }) {
  return (
    <>
      <label className={lab}>Caption
        <textarea name="caption" required minLength={10} maxLength={300} rows={2} defaultValue={v.caption} className={input} placeholder="What it shows, in one plain sentence" /></label>
      <label className={lab}>Description for people who can&apos;t see it
        <textarea name="alt" required minLength={20} rows={2} defaultValue={v.alt} className={input} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={lab}>What it is
          <select name="kind" defaultValue={v.kind ?? "rendering"} className={input}>
            {Object.entries(PICTURE_KINDS).map(([k, x]) => <option key={k} value={k}>{x.form}</option>)}
          </select></label>
        <label className={lab}>Whose it is
          <input name="credit" required minLength={3} maxLength={300} defaultValue={v.credit} className={input} placeholder="Drawing by the applicant's architect, August 2026" /></label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="lead" defaultChecked={v.is_lead} />
        Main picture: beside the topic&apos;s title and in lists</label>
    </>
  );
}

/** Sends the form without React's reset after an action, so a refused picture keeps the words that were typed. */
const keep = (act: (f: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
  startTransition(() => act(f));
};

const Said = ({ s }: { s: { ok: boolean; message: string } | null }) => s && <p role="status" className={`text-sm ${s.ok ? "text-stone-700" : "text-[var(--status-urgent)]"}`}>{s.message}</p>;

export function DecideForm({ id, v, live = false }: { id: number; v: Words; live?: boolean }) {
  const [state, act, busy] = useActionState(decidePicture, null);
  return (
    <form onSubmit={keep(act)} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <WordFields v={v} />
      <div className="flex flex-wrap items-center gap-2">
        <button name="status" value="approved" disabled={busy} className={BTN_MAIN}><Icon name="Check" size={15} />{live ? "Save" : "Approve"}</button>
        <button name="status" value="declined" formNoValidate disabled={busy} className={BTN}><Icon name="X" size={15} />{live ? "Take down" : "Decline"}</button>
        <Said s={state} />
      </div>
    </form>
  );
}

export function AddPicture({ topics, topicId }: { topics: { id: string; title: string }[]; topicId?: string }) {
  const [state, act, busy] = useActionState(addPicture, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} onSubmit={keep(act)} className="space-y-3">
      <label className={lab}>Topic
        <select name="topic_id" required defaultValue={topicId ?? ""} className={input}>
          <option value="" disabled>Choose a topic</option>
          {topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select></label>
      <div className="grid gap-3 md:grid-cols-2">
        <label className={lab}>A file
          <input type="file" name="file" accept="image/png,image/jpeg,image/webp" className={input} />
          <span className="mt-0.5 block font-normal text-stone-500">PNG, JPEG or WebP, up to 5 MB. Use one you may publish.</span></label>
        <div>
          <label className={lab}>Or a page of a document on this site
            <input name="page_link" className={input} placeholder="Paste its link (/documents/12?page=4)" /></label>
          <fieldset className="mt-2 flex flex-wrap items-end gap-2">
            <legend className={lab}>Trim off the edges, in percent</legend>
            {["left", "top", "right", "bottom"].map((k) => (
              <label key={k} className="text-xs capitalize text-stone-600">{k}<input name={k} type="number" min={0} max={80} step={0.5} defaultValue={0} className={`${input} w-20`} /></label>
            ))}
          </fieldset>
        </div>
      </div>
      <WordFields v={{}} />
      <div className="flex flex-wrap items-center gap-2"><button disabled={busy} className={BTN_MAIN}>{busy ? "Adding…" : "Add the picture"}</button><Said s={state} /></div>
    </form>
  );
}
