"use client";

import { useMemo, useState } from "react";

export type FilterItem = { key: string; text: string; tags: string[]; node: React.ReactNode };
export type FilterDef = { id: string; label: string; tag: string; tone?: "attention" | "done" | "open" | "active" | "quiet" | "urgent"; icon?: React.ReactNode };

const TONE: Record<NonNullable<FilterDef["tone"]>, string> = {
  attention: "border-amber-300 bg-amber-50 text-amber-900", done: "border-emerald-300 bg-emerald-50 text-emerald-900",
  open: "border-dashed border-stone-400 bg-stone-50 text-stone-700", active: "border-sky-300 bg-sky-50 text-sky-900",
  quiet: "border-stone-300 bg-stone-50 text-stone-700", urgent: "border-red-300 bg-red-50 text-red-900",
};

/** Search box plus filter chips (each with its count) over a list whose rows were rendered on the server. */
export function FilterList({ items, filters, placeholder = "Search…", empty = "Nothing matches.", initial = "", className = "" }: {
  items: FilterItem[]; filters: FilterDef[]; placeholder?: string; empty?: string; initial?: string; className?: string;
}) {
  const [q, setQ] = useState("");
  const [f, setF] = useState(initial);
  const counts = useMemo(() => Object.fromEntries(filters.map((d) => [d.id, items.filter((i) => i.tags.includes(d.tag)).length])), [items, filters]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const active = filters.find((d) => d.id === f);
  const shown = items.filter((i) => (!active || i.tags.includes(active.tag)) && words.every((w) => i.text.toLowerCase().includes(w)));
  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder}
          className="w-full max-w-xs rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm" />
        <button type="button" onClick={() => setF("")} aria-pressed={!f}
          className={`rounded-full border px-3 py-1 text-sm ${!f ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 bg-white hover:bg-stone-50"}`}>
          All <span className="tabular-nums opacity-70">{items.length}</span>
        </button>
        {filters.map((d) => (
          <button key={d.id} type="button" onClick={() => setF(f === d.id ? "" : d.id)} aria-pressed={f === d.id}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${f === d.id ? `${TONE[d.tone ?? "quiet"]} ring-2 ring-stone-800/70` : `${TONE[d.tone ?? "quiet"]} opacity-80 hover:opacity-100`}`}>
            {d.icon}{d.label} <span className="tabular-nums opacity-70">{counts[d.id]}</span>
          </button>
        ))}
        {(q || f) && <span className="text-xs text-stone-500">{shown.length} shown</span>}
      </div>
      {shown.length
        ? <ul className="divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">{shown.map((i) => <li key={i.key}>{i.node}</li>)}</ul>
        : <p className="rounded-lg border border-dashed border-stone-300 p-4 text-sm text-stone-500">{empty}</p>}
    </div>
  );
}
