"use client";

import { useActionState, useState } from "react";
import { confirmGrouping, deleteArea, saveArea, setGrouping, type TopicState } from "./actions";
import { TOPIC_LIST } from "./forms";

type AreaOpt = { area_id: string; title: string };
type Row = { topic_id: string; area_id: string | null; also_area_ids: string[]; parent_topic_id: string | null; grouping_by: string | null };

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

/** One topic's grouping: area, other areas, parent; Save, and Confirm while it is still a proposal. */
export function GroupingRow({ t, areas }: { t: Row; areas: AreaOpt[] }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(setGrouping, null);
  const [cState, confirm, confirming] = useActionState<TopicState, FormData>(confirmGrouping, null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="topic_id" value={t.topic_id} />
        <AreaPicker areas={areas} area={t.area_id} also={t.also_area_ids} compact />
        <input name="parent_topic_id" list={TOPIC_LIST} defaultValue={t.parent_topic_id ?? ""} placeholder="part of (topic id)…"
          className={`${input} w-44`} aria-label="Part of" />
        <button disabled={pending} className={btn2}>{pending ? "Saving…" : "Save"}</button>
      </form>
      {t.grouping_by === "proposed" && !cState?.ok && (
        <form action={confirm}>
          <input type="hidden" name="topic_id" value={t.topic_id} />
          <button disabled={confirming} className={btn2} title="Keep this grouping as it is">✓ Confirm</button>
        </form>
      )}
      {msg(state)}{msg(cState)}
    </div>
  );
}

export function ConfirmAreaButton({ areaId, n }: { areaId: string; n: number }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(confirmGrouping, null);
  if (state?.ok) return msg(state);
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="area_id" value={areaId} />
      <button disabled={pending} className={btn2}>Confirm all {n} proposed</button>
      {msg(state)}
    </form>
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
