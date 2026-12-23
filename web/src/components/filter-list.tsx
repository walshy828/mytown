"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/visual";

export type FilterItem = { key: string; text: string; tags: string[]; node: React.ReactNode };
/** `tag` marks the rows a filter keeps. Plain on purpose: a filter is a choice, not a status, so it has no status color. */
export type FilterDef = { id: string; label: string; tag: string; icon?: React.ReactNode };
/** More than about five choices (sources, boards, areas): a menu instead of a wall of buttons. */
export type FilterSelect = { id: string; label: string; options: { value: string; label: string }[] };

const SIZES = [25, 50, 100];

/**
 * A list you can search, filter and page through, over rows rendered on the server. Every admin list that can grow uses it
 * (docs/visual-language.md §12): never more than a page of rows on screen, always "1–25 of 174".
 * With `url`, the search and filter live in the address (?q=, ?show=, one per select), so a link can open a list
 * already filtered and Back returns to it as it was.
 */
export function FilterList({ items, filters = [], selects = [], placeholder = "Search…", empty = "Nothing matches.", initial = "", className = "",
  noun = "items", pageSize = 25, head, url = false, all = "All" }: {
  items: FilterItem[]; filters?: FilterDef[]; selects?: FilterSelect[]; placeholder?: string; empty?: React.ReactNode;
  /** The filter to start on; "" = everything. */ initial?: string; className?: string;
  noun?: string; pageSize?: number; /** Column names over the rows, from `lg` up. */ head?: React.ReactNode; url?: boolean; all?: string;
}) {
  const sp = useSearchParams();
  const read = (k: string, or = "") => (url ? sp.get(k) ?? or : or);
  const known = (v: string) => (v === "all" || filters.some((d) => d.id === v) ? v : initial);
  const [q, setQ] = useState(() => read("q"));
  const [show, setShow] = useState(() => known(read("show", initial)));
  const [picks, setPicks] = useState<Record<string, string>>(() => Object.fromEntries(selects.map((s) => [s.id, read(s.id)])));
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(pageSize);
  const top = useRef<HTMLDivElement>(null);

  // Follow the address when something else changes it (a link to the same page), not when this list wrote it.
  const wrote = useRef(new Set<string>());
  const now = sp.toString();
  const seen = useRef(now);
  useEffect(() => {
    if (!url || now === seen.current) return;
    seen.current = now;
    if (wrote.current.has(now)) return;
    setQ(sp.get("q") ?? ""); setShow(known(sp.get("show") ?? initial)); setPage(0);
    setPicks(Object.fromEntries(selects.map((s) => [s.id, sp.get(s.id) ?? ""])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, url]);
  useEffect(() => {
    if (!url) return;
    const t = setTimeout(() => {
      const u = new URL(window.location.href);
      const put = (k: string, v: string) => { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); };
      put("q", q.trim()); put("show", show === initial ? "" : show || "all");
      for (const s of selects) put(s.id, picks[s.id] ?? "");
      if (u.search === window.location.search) return;
      wrote.current.add(u.searchParams.toString());
      window.history.replaceState(null, "", u);
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, show, picks, url]);

  const counts = useMemo(() => Object.fromEntries(filters.map((d) => [d.id, items.filter((i) => i.tags.includes(d.tag)).length])), [items, filters]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const active = filters.find((d) => d.id === show);
  const chosen = Object.values(picks).filter(Boolean);
  const shown = items.filter((i) => (!active || i.tags.includes(active.tag)) && chosen.every((v) => i.tags.includes(v)) && words.every((w) => i.text.toLowerCase().includes(w)));
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const at = Math.min(page, pages - 1);
  const rows = shown.slice(at * size, (at + 1) * size);
  const small = items.length <= 8 && !filters.length && !selects.length;   // nothing to look for
  const filtered = !!q || !!chosen.length || !!active;
  const step = (n: number) => { setPage(n); top.current?.scrollIntoView({ block: "start" }); };
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${on
    ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`;

  return (
    <div ref={top} className={`scroll-mt-32 space-y-3 lg:scroll-mt-20 ${className}`}>
      {!small && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative w-full sm:w-72">
            <Icon name="Search" size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-500" />
            <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder={placeholder} aria-label={placeholder}
              className="w-full rounded-md border border-stone-300 bg-white py-1.5 pl-8 pr-2 text-sm" />
          </span>
          {selects.map((s) => (
            <select key={s.id} aria-label={s.label} value={picks[s.id] ?? ""} onChange={(e) => { setPicks({ ...picks, [s.id]: e.target.value }); setPage(0); }}
              className={`max-w-full rounded-md border bg-white py-1.5 pl-2 pr-7 text-sm ${picks[s.id] ? "border-[var(--brand)]" : "border-stone-300"}`}>
              <option value="">{s.label}: all</option>
              {s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ))}
          {filters.length > 0 && (
            <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => { setShow(""); setPage(0); }} aria-pressed={!active} className={chip(!active)}>
                {all} <span className="tabular-nums opacity-70">{items.length}</span>
              </button>
              {filters.filter((d) => counts[d.id] > 0 || d.id === show).map((d) => (
                <button key={d.id} type="button" onClick={() => { setShow(show === d.id ? "" : d.id); setPage(0); }} aria-pressed={show === d.id} className={chip(show === d.id)}>
                  {d.icon}{d.label} <span className="tabular-nums opacity-70">{counts[d.id]}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {rows.length ? (
        <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          {head && <div className="hidden border-b border-stone-200 bg-stone-50 text-xs text-stone-500 lg:block">{head}</div>}
          <ul className="divide-y divide-stone-100">{rows.map((i) => <li key={i.key}>{i.node}</li>)}</ul>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-stone-300 p-4 text-sm text-stone-600">
          <span>{empty}</span>
          {filtered && <button type="button" onClick={() => { setQ(""); setShow(""); setPicks({}); setPage(0); }} className="font-medium text-[var(--brand)] hover:underline">Clear search and filters</button>}
        </div>
      )}
      {shown.length > 0 && !small && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-stone-600">
          <p aria-live="polite" className="tabular-nums">
            {(at * size + 1).toLocaleString()}–{Math.min(shown.length, (at + 1) * size).toLocaleString()} of {shown.length.toLocaleString()} {noun}
            {shown.length < items.length ? `, from ${items.length.toLocaleString()}` : ""}
          </p>
          {shown.length > Math.min(size, SIZES[0]) && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5">Rows
                <select value={size} onChange={(e) => { setSize(+e.target.value); setPage(0); }} className="rounded-md border border-stone-300 bg-white py-1 pl-2 pr-6 text-sm">
                  {[...new Set([pageSize, ...SIZES])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <PageButton onClick={() => step(at - 1)} off={at === 0} label="Previous" icon="ArrowLeft" />
              <span className="tabular-nums">Page {at + 1} of {pages}</span>
              <PageButton onClick={() => step(at + 1)} off={at >= pages - 1} label="Next" icon="ArrowRight" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PageButton({ onClick, off, label, icon }: { onClick: () => void; off: boolean; label: string; icon: "ArrowLeft" | "ArrowRight" }) {
  return (
    <button type="button" onClick={onClick} disabled={off}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 font-medium hover:bg-stone-50 disabled:opacity-40">
      {icon === "ArrowLeft" && <Icon name={icon} size={14} />}{label}{icon === "ArrowRight" && <Icon name={icon} size={14} />}
    </button>
  );
}
