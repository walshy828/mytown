"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useMemo, useState, useTransition } from "react";
import { Icon } from "@/components/visual";
import { Modal } from "@/components/modal";
import { areaVisual } from "@/lib/visual";
import { confirmGrouping, setGrouping } from "./actions";
import { TOPIC_LIST } from "./forms";

export type WArea = { area_id: string; title: string; blurb: string | null; icon: string | null; tint: string | null };
export type WTopic = {
  topic_id: string; title: string; status: string; hidden: boolean; area_id: string | null; also_area_ids: string[];
  parent_topic_id: string | null; grouping_by: "proposed" | "human" | null; mentions: number;
  meta: ReactNode;          // freshness badge and dates, rendered on the server
};
/** Where to go when the last topic is filed: the next review queue that isn't empty. */
export type NextStep = { href: string; title: string } | null;
type Patch = Partial<Pick<WTopic, "area_id" | "also_area_ids" | "parent_topic_id" | "grouping_by">>;
type View = "all" | "unfiled" | "proposed" | "confirmed";

const stateOf = (t: WTopic): Exclude<View, "all"> => (!t.area_id ? "unfiled" : t.grouping_by === "proposed" ? "proposed" : "confirmed");

/** The three states of a grouping, each with its own glyph and color (status colors: never color alone). */
const STATE = {
  unfiled: { label: "No area", icon: "◌", chip: "border-dashed border-stone-400 bg-stone-50 text-stone-700", bar: "border-l-stone-400", on: "border-stone-500 bg-stone-100 text-stone-900" },
  proposed: { label: "Needs confirming", icon: "◔", chip: "border-amber-300 bg-amber-50 text-amber-900", bar: "border-l-amber-500", on: "border-amber-500 bg-amber-100 text-amber-950" },
  confirmed: { label: "Confirmed", icon: "✓", chip: "border-emerald-300 bg-emerald-50 text-emerald-900", bar: "border-l-emerald-500", on: "border-emerald-500 bg-emerald-100 text-emerald-950" },
} as const;

function AreaTag({ area, small }: { area: WArea | undefined; small?: boolean }) {
  if (!area) return <span className="rounded-full border border-dashed border-stone-400 px-2 py-0.5 text-xs text-stone-600">No area</span>;
  const v = areaVisual(area);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full ${small ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm"} text-stone-800`} style={{ background: v.tint }}>
      <Icon name={v.icon} size={small ? 12 : 15} className="text-stone-700" />{area.title}
    </span>
  );
}

export function GroupingWorkbench({ areas, topics, manage, addArea, autoStart = false, next = null }: {
  areas: WArea[]; topics: WTopic[]; manage: Record<string, ReactNode>; addArea: ReactNode; autoStart?: boolean; next?: NextStep;
}) {
  const [local, setLocal] = useState<Record<string, Patch>>({});
  const [view, setView] = useState<View>("all");
  const [areaFilter, setAreaFilter] = useState("");
  const [q, setQ] = useState("");
  // ?step=1 (the Overview's button) opens the step-through at once
  const [step, setStep] = useState<{ ids: string[]; title: string } | null>(() => {
    const ids = autoStart ? topics.filter((t) => !t.hidden && stateOf(t) !== "confirmed").map((t) => t.topic_id) : [];
    return ids.length ? { ids, title: "Topics that need an area" } : null;
  });
  const [open, setOpen] = useState<Set<string>>(new Set());   // areas showing all their rows
  const [, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const all = useMemo(() => topics.map((t) => ({ ...t, ...local[t.topic_id] })), [topics, local]);
  const byId = useMemo(() => new Map(all.map((t) => [t.topic_id, t])), [all]);
  const areaById = useMemo(() => new Map(areas.map((a) => [a.area_id, a])), [areas]);
  const counts = { all: all.length, unfiled: 0, proposed: 0, confirmed: 0 };
  for (const t of all) counts[stateOf(t)]++;

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = all.filter((t) => (view === "all" || stateOf(t) === view)
    && (!areaFilter || (areaFilter === "none" ? !t.area_id : t.area_id === areaFilter || t.also_area_ids.includes(areaFilter)))
    && words.every((w) => `${t.title} ${t.topic_id}`.toLowerCase().includes(w)));
  const todo = all.filter((t) => !t.hidden && stateOf(t) !== "confirmed");

  /** Apply to the screen at once, then to the server; on failure, say so and put it back. */
  const save = (id: string, patch: Patch, call: () => Promise<{ ok: boolean; message: string } | null>) => {
    const before = local[id];
    setLocal((l) => ({ ...l, [id]: { ...l[id], ...patch } }));
    setErr(null);
    start(async () => {
      const r = await call();
      if (r && !r.ok) {
        setErr(`${byId.get(id)?.title ?? id}: ${r.message}`);
        setLocal((l) => ({ ...l, [id]: before ?? {} }));
      }
    });
  };
  const confirmOne = (id: string) => save(id, { grouping_by: "human" }, () => { const f = new FormData(); f.set("topic_id", id); return confirmGrouping(null, f); });
  const confirmArea = (areaId: string) => {
    const ids = all.filter((t) => t.area_id === areaId && t.grouping_by === "proposed").map((t) => t.topic_id);
    for (const id of ids) setLocal((l) => ({ ...l, [id]: { ...l[id], grouping_by: "human" } }));
    start(async () => { const f = new FormData(); f.set("area_id", areaId); const r = await confirmGrouping(null, f); if (r && !r.ok) setErr(r.message); });
  };
  const assign = (id: string, p: { area_id: string | null; also_area_ids: string[]; parent_topic_id: string | null }) => {
    const t = byId.get(id);
    const same = t && t.area_id === p.area_id && t.parent_topic_id === p.parent_topic_id
      && [...t.also_area_ids].sort().join() === [...p.also_area_ids].sort().join();
    if (same && t?.grouping_by === "proposed") return confirmOne(id);
    if (same) return;
    save(id, { ...p, grouping_by: "human" }, () => {
      const f = new FormData();
      f.set("topic_id", id); f.set("area_id", p.area_id ?? ""); f.set("parent_topic_id", p.parent_topic_id ?? "");
      p.also_area_ids.forEach((a) => f.append("also_area_ids", a));
      return setGrouping(null, f);
    });
  };

  // Sections: topics with no area first, then each area; empty sections only when nothing is being filtered.
  const filtering = view !== "all" || !!areaFilter || words.length > 0;
  const sections = [{ id: "none", title: "No area yet", area: undefined as WArea | undefined },
    ...areas.map((a) => ({ id: a.area_id, title: a.title, area: a as WArea | undefined }))]
    .map((s) => ({ ...s, rows: visible.filter((t) => (s.id === "none" ? !t.area_id : t.area_id === s.id)) }))
    .filter((s) => s.rows.length || (!filtering && s.id !== "none"));
  const ordered = (rows: typeof all) => {
    const ids = new Set(rows.map((r) => r.topic_id));
    const tops = rows.filter((r) => !(r.parent_topic_id && ids.has(r.parent_topic_id))).sort((a, b) => b.mentions - a.mentions);
    return tops.flatMap((p) => [{ t: p, depth: 0 }, ...rows.filter((c) => c.parent_topic_id === p.topic_id).map((c) => ({ t: c, depth: 1 }))]);
  };

  const closeStep = () => {
    setStep(null);
    if (new URLSearchParams(window.location.search).has("step")) window.history.replaceState(null, "", window.location.pathname);
  };

  const tab = (v: View, label: string, n: number) => {
    const s = v === "all" ? null : STATE[v];
    const on = view === v;
    return (
      <button key={v} type="button" onClick={() => setView(v)} aria-pressed={on}
        className={`flex min-w-[8.5rem] flex-1 items-center gap-3 rounded-lg border-2 px-3 py-2 text-left ${on ? (s ? s.on : "border-stone-800 bg-stone-100") : `${s ? s.chip : "border-stone-200 bg-white"} hover:brightness-95`}`}>
        <span aria-hidden className="text-lg leading-none">{s ? s.icon : "≡"}</span>
        <span><span className="block text-xl font-semibold tabular-nums leading-tight">{n}</span><span className="text-xs">{label}</span></span>
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-stretch gap-2">
        {tab("all", "All topics", counts.all)}
        {tab("unfiled", "No area yet", counts.unfiled)}
        {tab("proposed", "Proposed: needs confirming", counts.proposed)}
        {tab("confirmed", "Confirmed", counts.confirmed)}
        <button type="button" disabled={!todo.length} onClick={() => setStep({ ids: todo.map((t) => t.topic_id), title: "Topics that need an area" })}
          className="flex min-w-[11rem] flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-ink)] disabled:bg-stone-200 disabled:text-stone-700 sm:flex-none">
          {todo.length ? <>Step through {todo.length} →</> : <>✓ All grouped</>}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search topics by name or id…" aria-label="Search topics"
          className="w-full max-w-xs rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm" />
        <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} aria-label="Filter by area" className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm">
          <option value="">Every area</option>
          <option value="none">No area</option>
          {areas.map((a) => <option key={a.area_id} value={a.area_id}>{a.title}</option>)}
        </select>
        {filtering && <button type="button" onClick={() => { setView("all"); setAreaFilter(""); setQ(""); }} className="text-sm text-[var(--brand)] hover:underline">Clear filters</button>}
        <span className="text-xs text-stone-500">{visible.length} of {all.length} shown</span>
        {err && <span role="alert" className="text-sm text-red-700">{err}</span>}
        <span className="ml-auto">{addArea}</span>
      </div>

      <div className="grid gap-6 xl:grid-cols-[13rem_minmax(0,1fr)]">
        <aside className="hidden xl:sticky xl:top-20 xl:block xl:max-h-[calc(100dvh-6rem)] xl:self-start xl:overflow-y-auto">
          <p className="mb-2 text-xs font-semibold text-stone-500">Jump to an area</p>
          <ul className="space-y-1">
            {[{ id: "none", a: undefined as WArea | undefined }, ...areas.map((a) => ({ id: a.area_id, a: a as WArea | undefined }))].map(({ id, a }) => {
              const rows = all.filter((t) => (id === "none" ? !t.area_id : t.area_id === id));
              const waiting = rows.filter((t) => stateOf(t) === "proposed").length;
              if (id === "none" && !rows.length) return null;
              return (
                <li key={id}>
                  <a href={`#area-${id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-sm hover:brightness-95" style={{ background: a ? areaVisual(a).tint : "#f5f5f4" }}>
                    <span className="flex items-center gap-1.5">{a ? <Icon name={areaVisual(a).icon} size={14} /> : <span aria-hidden>◌</span>}{a?.title ?? "No area yet"}</span>
                    <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-stone-600">
                      {waiting > 0 && <span title={`${waiting} to confirm`} className="whitespace-nowrap rounded-full bg-amber-500 px-1.5 text-white">◔ {waiting}</span>}{rows.length}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </aside>

        <div className="space-y-6">
          {sections.map((s) => {
            const waiting = s.rows.filter((t) => stateOf(t) === "proposed").length;
            const v = s.area ? areaVisual(s.area) : null;
            const cap = filtering ? 25 : waiting ? 8 : 4;   // rows before "Show N more"; short where nothing waits
            return (
              <section key={s.id} id={`area-${s.id}`} className="scroll-mt-32 space-y-2 lg:scroll-mt-20">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2" style={{ background: v?.tint ?? "#f5f5f4" }}>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    {v ? <Icon name={v.icon} size={18} /> : <span aria-hidden>◌</span>}{s.title}
                    <span className="text-sm font-normal text-stone-600">{s.rows.length} topic{s.rows.length === 1 ? "" : "s"}</span>
                  </h2>
                  <span className="flex flex-wrap items-center gap-2 text-sm">
                    {s.area && waiting > 0 && <button type="button" onClick={() => confirmArea(s.id)} className="rounded-md border border-emerald-500 bg-white px-2.5 py-1 font-medium text-emerald-900 hover:bg-emerald-50">✓ Confirm all {waiting}</button>}
                    {s.rows.some((t) => stateOf(t) !== "confirmed") && (
                      <button type="button" onClick={() => setStep({ ids: s.rows.filter((t) => stateOf(t) !== "confirmed").map((t) => t.topic_id), title: `Step through ${s.title}` })}
                        className="rounded-md border border-sky-600 bg-white px-2.5 py-1 font-medium text-sky-900 hover:bg-sky-50">Step through →</button>)}
                    {s.area && <Link href={`/topics?area=${s.id}`} target="_blank" className="text-[var(--brand)] hover:underline">On the site ↗</Link>}
                    {s.area && manage[s.id]}
                  </span>
                </div>
                {s.area?.blurb && <p className="px-1 text-xs text-stone-500">{s.area.blurb}</p>}
                {s.rows.length ? (
                  <ul className="divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
                    {ordered(s.rows).slice(0, open.has(s.id) ? undefined : cap).map(({ t, depth }) => {
                      const st = STATE[stateOf(t)];
                      return (
                        <li key={t.topic_id} className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-l-4 ${st.bar} px-3 py-2 ${depth ? "bg-stone-50/60 pl-8" : ""}`}>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              {depth > 0 && <span aria-hidden className="text-stone-400">↳</span>}
                              <Link href={`/topics/${t.topic_id}`} target="_blank" className="font-medium hover:underline">{t.title}</Link>
                              <span className={`rounded-full border px-2 text-xs ${st.chip}`}>{st.icon} {st.label}</span>
                              {t.hidden && <span className="rounded bg-stone-100 px-1.5 text-xs text-stone-500">hidden</span>}
                              {t.status === "closed" && <span className="rounded bg-stone-100 px-1.5 text-xs text-stone-500">closed</span>}
                            </div>
                            <p className="flex flex-wrap items-center gap-x-2 text-xs text-stone-500">
                              <code>{t.topic_id}</code><span>{t.mentions} mention{t.mentions === 1 ? "" : "s"}</span>{t.meta}
                              {t.parent_topic_id && !depth && <span>part of {byId.get(t.parent_topic_id)?.title ?? t.parent_topic_id}</span>}
                              {t.also_area_ids.length > 0 && <span className="inline-flex flex-wrap items-center gap-1">also in {t.also_area_ids.map((a) => <AreaTag key={a} area={areaById.get(a)} small />)}</span>}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {stateOf(t) === "proposed" && <button type="button" onClick={() => confirmOne(t.topic_id)} className="rounded-md border border-emerald-500 bg-emerald-50 px-2.5 py-1 text-sm font-medium text-emerald-900 hover:bg-emerald-100">✓ Confirm</button>}
                            <button type="button" onClick={() => setStep({ ids: [t.topic_id], title: "Change this grouping" })}
                              className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-sm hover:bg-stone-50">{stateOf(t) === "unfiled" ? "Choose area…" : "Change…"}</button>
                          </div>
                        </li>
                      );
                    })}
                    {s.rows.length > cap && (
                      <li><button type="button" aria-expanded={open.has(s.id)} onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })}
                        className="w-full px-3 py-2 text-left text-sm font-medium text-[var(--brand)] hover:bg-stone-50">
                        {open.has(s.id) ? "Show fewer" : `Show ${s.rows.length - cap} more in ${s.title}`}</button></li>
                    )}
                  </ul>
                ) : <p className="rounded-lg border border-dashed border-stone-300 p-3 text-sm text-stone-500">No topics yet.</p>}
              </section>
            );
          })}
          {!sections.length && <p className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">No topic matches those filters.</p>}
        </div>
      </div>

      {step && <Stepper key={step.ids.join()} ids={step.ids} title={step.title} areas={areas} byId={byId} onAssign={assign} onClose={closeStep} next={next} />}
    </div>
  );
}

/**
 * One topic at a time: its facts on top, one big button per area, and the keyboard (1–9 picks an area, Enter keeps
 * the proposal, ← → move). Choosing an area saves and moves to the next topic; "also list under" is set before choosing.
 */
function Stepper({ ids, title, areas, byId, onAssign, onClose, next }: {
  next: NextStep;
  ids: string[]; title: string; areas: WArea[]; byId: Map<string, WTopic>;
  onAssign: (id: string, p: { area_id: string | null; also_area_ids: string[]; parent_topic_id: string | null }) => void; onClose: () => void;
}) {
  const [i, setI] = useState(0);
  const [done, setDone] = useState<Record<string, string>>({});
  const t = i < ids.length ? byId.get(ids[i]) : undefined;
  const [also, setAlso] = useState<string[]>([]);
  const [parent, setParent] = useState("");
  const tid = t?.topic_id;
  useEffect(() => { if (t) { setAlso(t.also_area_ids); setParent(t.parent_topic_id ?? ""); } }, [tid]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (areaId: string | null) => {
    if (!t) return;
    onAssign(t.topic_id, { area_id: areaId, also_area_ids: also.filter((a) => a !== areaId), parent_topic_id: parent.trim() || null });
    setDone((d) => ({ ...d, [t.topic_id]: areaId ? areas.find((a) => a.area_id === areaId)?.title ?? areaId : "no area" }));
    setI((n) => n + 1);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!t || (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) || e.metaKey || e.ctrlKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= areas.length && n <= 9) { e.preventDefault(); choose(areas[n - 1].area_id); }
      else if (e.key === "Enter" && t.area_id) { e.preventDefault(); choose(t.area_id); }
      else if (e.key === "ArrowRight") setI((x) => Math.min(x + 1, ids.length));
      else if (e.key === "ArrowLeft") setI((x) => Math.max(x - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const pct = Math.round((100 * Math.min(i, ids.length)) / ids.length);
  const st = t ? STATE[stateOf(t)] : null;
  const head = ids.length > 1 && (
    <div className="space-y-1 text-xs">
      <div className="flex items-center gap-3"><span className="rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-900">{title}</span>
        <span className="tabular-nums text-stone-600">{Math.min(i + 1, ids.length)} of {ids.length}</span></div>
      <div className="h-1.5 w-full max-w-sm overflow-hidden rounded bg-sky-100"><div className="h-full bg-sky-600 transition-all" style={{ width: `${pct}%` }} /></div>
    </div>
  );
  return (
    <Modal open onClose={onClose} size="lg" tone="bg-sky-50" head={head || <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-900">{title}</span>}
      title={t ? t.title : "All done"} subtitle={t && <code>{t.topic_id}</code>} scrollKey={i}
      footer={t ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-xs text-stone-500">Keys: 1–{Math.min(areas.length, 9)} choose an area · Enter keep · ← → move</span>
          <span className="flex items-center gap-2">
            <button type="button" disabled={i === 0} onClick={() => setI(i - 1)} className="rounded-md border border-stone-300 bg-white px-3 py-1 disabled:opacity-40">← Back</button>
            {t.area_id && <button type="button" onClick={() => choose(t.area_id)} className="rounded-md bg-emerald-700 px-3 py-1 font-medium text-white">
              {t.grouping_by === "proposed" ? "✓ Confirm" : "Keep"} “{areas.find((a) => a.area_id === t.area_id)?.title}”</button>}
            <button type="button" onClick={() => setI(i + 1)} className="rounded-md border border-stone-300 bg-white px-3 py-1">Skip →</button>
          </span>
        </div>) : undefined}>
      {t && st ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className={`rounded-full border px-2 py-0.5 text-xs ${st.chip}`}>{st.icon} {st.label}</span>
            {t.area_id ? <span className="inline-flex items-center gap-1.5">now in <AreaTag area={areas.find((a) => a.area_id === t.area_id)} /></span> : <span className="text-stone-600">Not filed under any area yet.</span>}
            <span className="text-xs text-stone-500">{t.mentions} mention{t.mentions === 1 ? "" : "s"}</span><span className="flex items-center gap-2 text-xs text-stone-500">{t.meta}</span>
            <Link href={`/topics/${t.topic_id}`} target="_blank" className="text-xs text-[var(--brand)] hover:underline">Open on the site ↗</Link>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold">Where do readers find it?</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {areas.map((a, n) => {
                const v = areaVisual(a);
                const current = a.area_id === t.area_id;
                return (
                  <button key={a.area_id} type="button" onClick={() => choose(a.area_id)} style={{ background: v.tint }}
                    className={`relative flex items-center gap-2 rounded-lg border-2 px-3 py-3 text-left text-sm font-medium hover:brightness-95 ${current ? "border-emerald-600" : "border-transparent"}`}>
                    <Icon name={v.icon} size={18} className="text-stone-700" />
                    <span className="min-w-0 flex-1">{a.title}{current && <span className="block text-xs font-normal text-emerald-900">{t.grouping_by === "proposed" ? "proposed" : "current"}</span>}</span>
                    {n < 9 && <kbd className="rounded border border-stone-400 bg-white/70 px-1.5 text-xs text-stone-600">{n + 1}</kbd>}
                  </button>
                );
              })}
            </div>
            <button type="button" onClick={() => choose(null)} className="mt-2 text-xs text-stone-500 hover:text-stone-800">Leave it without an area</button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <p className="mb-1 text-sm font-semibold">Also list it under <span className="font-normal text-stone-500">(optional, set before choosing)</span></p>
              <div className="flex flex-wrap gap-1.5">
                {areas.filter((a) => a.area_id !== t.area_id).map((a) => {
                  const on = also.includes(a.area_id);
                  return (
                    <button key={a.area_id} type="button" aria-pressed={on} onClick={() => setAlso(on ? also.filter((x) => x !== a.area_id) : [...also, a.area_id])}
                      className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 bg-white hover:bg-stone-50"}`}>{on ? "✓ " : "+ "}{a.title}</button>
                  );
                })}
              </div>
            </div>
            <label className="block text-sm"><span className="mb-1 block font-semibold">Part of <span className="font-normal text-stone-500">(only for a real sub-project)</span></span>
              <input list={TOPIC_LIST} value={parent} onChange={(e) => setParent(e.target.value)} placeholder="parent topic id…"
                className="w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm" />
            </label>
          </div>
        </div>
      ) : (
        <div className="space-y-3 py-6 text-center">
          <p className="text-lg font-semibold text-emerald-800">✓ That was the last one</p>
          <ul className="mx-auto max-w-md space-y-1 text-left text-sm">
            {Object.entries(done).map(([id, a]) => <li key={id} className="flex justify-between gap-3 border-b border-stone-100 py-1"><span>{byId.get(id)?.title ?? id}</span><span className="text-stone-500">{a}</span></li>)}
          </ul>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-stone-300 bg-white px-4 py-1.5 text-sm font-medium hover:bg-stone-50">Back to the areas</button>
            <Link href={next?.href ?? "/admin"} className="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand)] px-4 py-1.5 text-sm font-medium text-white">
              {next ? `Next: ${next.title}` : "Back to Overview"}<Icon name="ArrowRight" size={15} /></Link>
          </div>
        </div>
      )}
    </Modal>
  );
}
