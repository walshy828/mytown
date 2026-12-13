"use client";
import { useEffect, useRef, useState } from "react";

/**
 * A row of section links that sticks under the site header on long pages (topic pages), with the section on screen
 * marked. Scrolls sideways on phones; the active link keeps itself in view.
 */
export function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  const [present, setPresent] = useState<Set<string> | null>(null);
  const bar = useRef<HTMLDivElement>(null);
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
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-id="${active}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  const shown = present ? items.filter((i) => present.has(i.id)) : items;
  if (shown.length < 2) return null;
  return (
    <nav aria-label="On this page" className="sticky top-14 z-20 -mx-4 border-b border-stone-200 bg-[var(--paper)] px-4 md:mx-0 md:px-0">
      <div ref={bar} className="flex gap-1 overflow-x-auto py-2 [scrollbar-width:none]">
        {shown.map((i) => (
          <a key={i.id} href={`#${i.id}`} data-id={i.id} aria-current={active === i.id ? "location" : undefined}
            className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition-colors ${
              active === i.id ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:bg-stone-200/70"}`}>
            {i.label}
          </a>
        ))}
      </div>
    </nav>
  );
}
