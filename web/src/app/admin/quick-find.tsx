"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/visual";
import { ADMIN_PAGES } from "@/lib/admin-nav";
import type { IconName } from "@/lib/visual";
import { adminFind, type FindHit } from "./find-action";

type Row = { key: string; href: string; icon: IconName; title: string; note: string };

export function FindButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-left text-sm text-stone-500 hover:border-stone-400 hover:text-stone-700">
      <Icon name="Search" size={15} /><span className="flex-1">Find in admin</span>
      <kbd className="font-sans text-xs text-stone-500">⌘K</kbd>
    </button>
  );
}

/** ⌘K / Ctrl+K: jump to an admin page, a topic, a source or a run by typing part of its name. */
export function QuickFind({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ q: string; rows: FindHit[] }>({ q: "", rows: [] });
  const [at, setAt] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setQ(""); setAt(0); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);

  const term = q.trim();
  useEffect(() => {
    if (term.length < 2 && !/^#?\d+$/.test(term)) return;
    let live = true;
    const t = setTimeout(async () => {
      const rows = await adminFind(term).catch(() => []);
      if (live) setHits({ q: term, rows });
    }, 180);
    return () => { live = false; clearTimeout(t); };
  }, [term]);

  const rows = useMemo<Row[]>(() => {
    const words = term.toLowerCase().split(/\s+/).filter(Boolean);
    const pages = ADMIN_PAGES.filter((p) => words.every((w) => `${p.label} ${p.note} ${p.words}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.label.toLowerCase().includes(term.toLowerCase())) - Number(a.label.toLowerCase().includes(term.toLowerCase())))
      .map((p) => ({ key: p.href, href: p.href, icon: p.icon, title: p.label, note: p.note }));
    // while the next answer is on its way, keep what still matches from the last one
    const found = term.length < 1 ? [] : hits.rows.filter((h) => hits.q === term || words.every((w) => h.title.toLowerCase().includes(w)))
      .map((h, i) => ({ key: `${h.href}-${i}`, ...h }));
    return [...(term ? pages.slice(0, 6) : pages), ...found];
  }, [term, hits]);
  const sel = Math.min(at, rows.length - 1);
  const go = (href: string) => { setOpen(false); router.push(href); };

  return (
    <dialog ref={ref} aria-label="Find in admin" onClose={() => setOpen(false)} onMouseDown={(e) => { if (e.target === ref.current) setOpen(false); }}
      className="mx-auto mb-auto mt-[8vh] max-h-[80vh] w-[calc(100vw-1.5rem)] max-w-xl flex-col overflow-hidden rounded-xl border border-stone-300 bg-white p-0 shadow-2xl backdrop:bg-stone-900/50 open:flex">
      <div className="flex items-center gap-2.5 border-b border-stone-200 px-4">
        <Icon name="Search" size={17} className="text-stone-500" />
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} role="combobox" aria-expanded aria-controls="admin-find-list"
          aria-activedescendant={sel >= 0 ? `admin-find-${sel}` : undefined} aria-label="Find in admin" placeholder="A page, topic, source or run number"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(sel + 1, rows.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(sel - 1, 0)); }
            else if (e.key === "Enter" && rows[sel]) { e.preventDefault(); go(rows[sel].href); }
          }}
          className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none" />
        <button type="button" onClick={() => setOpen(false)} className="rounded px-1.5 py-1 text-xs text-stone-500 hover:bg-stone-100">Close</button>
      </div>
      <ul id="admin-find-list" role="listbox" aria-label="Results" className="min-h-0 overflow-y-auto p-2">
        {rows.map((r, i) => (
          <li key={r.key} id={`admin-find-${i}`} role="option" aria-selected={i === sel}
            ref={i === sel ? (el) => { el?.scrollIntoView({ block: "nearest" }); } : undefined}
            onMouseMove={() => { if (i !== sel) setAt(i); }} onClick={() => go(r.href)}
            className={`flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 ${i === sel ? "bg-[var(--brand)]/10" : ""}`}>
            <Icon name={r.icon} size={16} className="text-[var(--brand)]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{r.title}</span>
              <span className="block truncate text-xs text-stone-500">{r.note}</span>
            </span>
          </li>
        ))}
        {!rows.length && <li className="px-3 py-4 text-sm text-stone-500">Nothing in admin matches “{term}”. For meetings and documents, use the search at the top of the page.</li>}
      </ul>
    </dialog>
  );
}
