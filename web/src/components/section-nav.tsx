"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./visual";

/**
 * A row of section links that sticks under the site header on long pages, with the section on screen marked. When the
 * sections don't fit the row (phones, long pages), it scrolls sideways and an "All 7" button stays pinned at the end with
 * the whole list, so no section is ever hidden past the edge (docs/visual-language.md §13).
 */
export function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  const [present, setPresent] = useState<Set<string> | null>(null);
  const [tight, setTight] = useState(false);
  const row = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Sections can stream in after the first paint, so look again whenever the page changes.
    let io: IntersectionObserver | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    const scan = () => {
      io?.disconnect();
      const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
      setPresent((old) => (old && old.size === els.length && els.every((e) => old.has(e.id)) ? old : new Set(els.map((e) => e.id))));
      io = new IntersectionObserver((entries) => {
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (seen[0]) setActive(seen[0].target.id);
      }, { rootMargin: "-120px 0px -60% 0px" });
      els.forEach((e) => io!.observe(e));
    };
    scan();
    const mo = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(scan, 150); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); io?.disconnect(); clearTimeout(timer); };
  }, [items]);

  const shown = present ? items.filter((i) => present.has(i.id)) : items;
  const many = shown.length >= 2;
  useEffect(() => {
    // Measured against the whole row, not the part left beside the button, so showing the button can't flip it back.
    const measure = () => { if (row.current && bar.current) setTight(bar.current.scrollWidth > row.current.clientWidth + 1); };
    measure();
    const ro = new ResizeObserver(measure);
    if (row.current) ro.observe(row.current);
    return () => ro.disconnect();
  }, [shown.length, many]);
  useEffect(() => {
    // Moves the row only, never the page.
    const b = bar.current, el = b?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (!b || !el) return;
    const left = el.offsetLeft - b.offsetLeft;
    if (left < b.scrollLeft || left + el.offsetWidth > b.scrollLeft + b.clientWidth - 24) b.scrollTo({ left: Math.max(0, left - 24) });
  }, [active, tight]);
  useEffect(() => {
    const close = () => { if (menu.current) menu.current.open = false; };
    const click = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !menu.current?.open) return;
      close(); menu.current.querySelector("summary")?.focus();
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key); };
  }, []);

  if (!many) return null;
  return (
    <nav aria-label="On this page" data-section-nav className="sticky top-14 z-20 -mx-4 border-b border-stone-200 bg-[var(--paper)] px-4 md:mx-0 md:px-0">
      <div ref={row} className="flex items-center gap-2">
        <div ref={bar} className={`flex min-w-0 flex-1 gap-1 overflow-x-auto py-2 [scrollbar-width:none] ${tight ? "[mask-image:linear-gradient(to_right,black_calc(100%_-_2rem),transparent)] pr-6" : ""}`}>
          {shown.map((i) => (
            <a key={i.id} href={`#${i.id}`} data-id={i.id} aria-current={active === i.id ? "location" : undefined}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition-colors ${
                active === i.id ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:bg-stone-200/70"}`}>
              {i.label}
            </a>
          ))}
        </div>
        {tight && (
          <details ref={menu} className="group/all relative shrink-0">
            <summary aria-label={`All ${shown.length} sections`}
              className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 hover:border-stone-400 [&::-webkit-details-marker]:hidden">
              <Icon name="ListChecks" size={14} className="text-[var(--brand)]" />All {shown.length}
              <span aria-hidden className="text-xs text-stone-500 transition-transform group-open/all:rotate-180">▾</span>
            </summary>
            <ol className="absolute right-0 z-30 mt-1 max-h-[70vh] w-64 max-w-[85vw] overflow-y-auto rounded-xl border border-stone-200 bg-white py-1 shadow-lg">
              {shown.map((i) => (
                <li key={i.id}>
                  <a href={`#${i.id}`} aria-current={active === i.id ? "location" : undefined} onClick={() => { if (menu.current) menu.current.open = false; }}
                    className={`block px-4 py-2.5 text-sm hover:bg-stone-100 ${active === i.id ? "bg-stone-100 font-semibold text-[var(--brand)]" : "text-stone-800"}`}>
                    {i.label}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </nav>
  );
}
