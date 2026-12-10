"use client";

import { useActionState, useState } from "react";
import { Modal } from "@/components/modal";
import { deleteArea, saveArea, type TopicState } from "./actions";

type AreaOpt = { area_id: string; title: string };

const msg = (s: TopicState) => s && <span role="status" className={`text-xs ${s.ok ? "text-green-700" : "text-red-700"}`}>{s.message}</span>;
const input = "rounded-md border border-stone-300 bg-white px-2 py-1 text-sm";
const btn2 = "rounded-md border border-stone-300 bg-white px-2.5 py-1 text-sm font-medium hover:bg-stone-50 disabled:opacity-50";

/** Pick the home area and any others; the "also" choices exclude the home area. */
export function AreaPicker({ areas, area, also, compact }: { areas: AreaOpt[]; area: string | null; also: string[]; compact?: boolean }) {
  const [home, setHome] = useState(area ?? "");
  const [others, setOthers] = useState(also);
  const shown = others.filter((a) => a !== home);
  return (
    <>
      <select name="area_id" value={home} onChange={(e) => setHome(e.target.value)} className={input} aria-label="Area">
        <option value="">No area</option>
        {areas.map((a) => <option key={a.area_id} value={a.area_id}>{a.title}</option>)}
      </select>
      <details className="relative">
        <summary className={`${input} cursor-pointer list-none text-stone-600`}>
          {shown.length ? `Also in ${shown.length}` : compact ? "Also in…" : "Also list under…"}
        </summary>
        <div className="absolute z-10 mt-1 w-64 space-y-1 rounded-md border border-stone-200 bg-white p-2 shadow-lg">
          {areas.filter((a) => a.area_id !== home).map((a) => (
            <label key={a.area_id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={others.includes(a.area_id)}
                onChange={(e) => setOthers(e.target.checked ? [...others, a.area_id] : others.filter((x) => x !== a.area_id))} />
              {a.title}
            </label>
          ))}
        </div>
      </details>
      {shown.map((a) => <input key={a} type="hidden" name="also_area_ids" value={a} />)}
    </>
  );
}

/** Create an area (no area_id) or edit one. */
export function AreaForm({ area }: { area?: { area_id: string; title: string; blurb: string | null; sort: number } }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(saveArea, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {area && <input type="hidden" name="area_id" value={area.area_id} />}
      <input name="title" required defaultValue={area?.title ?? ""} placeholder="Area title, e.g. Schools" className={`${input} w-56`} aria-label="Title" />
      <input name="blurb" defaultValue={area?.blurb ?? ""} placeholder="One line for readers: what is in it" className={`${input} min-w-0 flex-1`} aria-label="Description" />
      <input name="sort" type="number" defaultValue={area?.sort ?? ""} placeholder="order" className={`${input} w-20`} aria-label="Order" title="Order on the Topics page (lower first)" />
      <button disabled={pending} className={btn2}>{pending ? "Saving…" : area ? "Save" : "Add area"}</button>
      {msg(state)}
    </form>
  );
}

export function DeleteAreaForm({ areaId, areas, n }: { areaId: string; areas: AreaOpt[]; n: number }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(deleteArea, null);
  if (state?.ok) return msg(state);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="area_id" value={areaId} />
      <span className="text-sm text-stone-600">Delete this area{n ? `, moving its ${n} topic${n === 1 ? "" : "s"} to` : ""}</span>
      {n > 0 && (
        <select name="move_to" className={input} aria-label="Move topics to">
          <option value="">no area</option>
          {areas.filter((a) => a.area_id !== areaId).map((a) => <option key={a.area_id} value={a.area_id}>{a.title}</option>)}
        </select>
      )}
      <button disabled={pending} className="rounded-md px-2 py-1 text-sm text-red-700 hover:bg-red-50"
        onClick={(e) => { if (!confirm("Delete this area?")) e.preventDefault(); }}>Delete</button>
      {msg(state)}
    </form>
  );
}

/** "Manage" next to an area: edit its title, blurb and order, or delete it, in a modal. */
export function ManageAreaButton({ area, areas, n }: { area: { area_id: string; title: string; blurb: string | null; sort: number }; areas: AreaOpt[]; n: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-stone-500 hover:text-stone-900 hover:underline">Edit area</button>
      <Modal open={open} onClose={() => setOpen(false)} size="md" title={`Edit “${area.title}”`} tone="bg-sky-50">
        <div className="space-y-4"><AreaForm area={area} /><hr className="border-stone-200" /><DeleteAreaForm areaId={area.area_id} areas={areas} n={n} /></div>
      </Modal>
    </>
  );
}

export function AddAreaButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="w-full rounded-md border border-dashed border-stone-400 px-2 py-1 text-sm text-stone-700 hover:bg-stone-50">+ Add an area</button>
      <Modal open={open} onClose={() => setOpen(false)} size="md" title="Add an area" tone="bg-sky-50"
        subtitle="A broad group readers browse by, like Schools or Public works.">
        <AreaForm />
      </Modal>
    </>
  );
}
