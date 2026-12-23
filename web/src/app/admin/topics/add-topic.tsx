"use client";

import { useState } from "react";
import { Modal } from "@/components/modal";
import { TopicForm } from "./forms";

/**
 * "Add a topic" as a button and a modal instead of a form sitting on the page. Above the form, a live check against
 * the existing topics: type what you have in mind and see whether it is already there under another name.
 */
export function AddTopicButton({ options, areas }: { options: { id: string; title: string }[]; areas: { area_id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const similar = words.length ? options.filter((o) => words.every((w) => `${o.title} ${o.id}`.toLowerCase().includes(w))).slice(0, 6) : [];
  const close = () => { setOpen(false); setQ(""); setDone(null); };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white hover:bg-[var(--brand-ink)]">
        <span aria-hidden className="text-base leading-none">+</span> Add a topic
      </button>
      <Modal open={open} onClose={close} size="lg" tone="bg-violet-50" title="Add a topic"
        subtitle="For something residents follow that the AI hasn't picked out yet. From now on every new meeting summary and document card is offered it.">
        {done ? (
          <div className="space-y-3 py-6 text-center">
            <p role="status" className="text-emerald-800">✓ {done}</p>
            <div className="flex justify-center gap-2">
              <button type="button" onClick={() => { setDone(null); setQ(""); }} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm">Add another</button>
              <button type="button" onClick={close} className="rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white">Done</button>
            </div>
            <p className="text-xs text-stone-500">To pull in what is already stored, ask Claude to &ldquo;find everything on &lt;topic&gt;&rdquo; (the town-refresh skill).</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/60 p-3">
              <label className="block text-xs font-semibold text-violet-900">Step 1 · Is it already a topic?
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a word or two: a project, a place, a name…"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm font-normal" />
              </label>
              {words.length > 0 && (similar.length ? (
                <ul className="space-y-1 text-sm">
                  {similar.map((o) => <li key={o.id}><a href={`/topics/${o.id}`} target="_blank" rel="noreferrer" className="text-[var(--brand)] hover:underline">{o.title} ↗</a> <code className="text-xs text-stone-500">{o.id}</code></li>)}
                  <li className="text-xs text-stone-500">If one of these is the same matter, add search terms to it instead of making a second topic.</li>
                </ul>
              ) : <p className="text-xs text-emerald-800">✓ Nothing like it yet.</p>)}
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold text-violet-900">Step 2 · Describe it</p>
              <TopicForm areas={areas} onDone={setDone} />
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
