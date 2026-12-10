import type { ReactNode } from "react";

/** One color per section of the Topics page, so you know where you are while scrolling. Identity tints, not status colors. */
export const SECTION = {
  review: { bar: "border-l-amber-500", head: "bg-amber-50", chip: "bg-amber-100 text-amber-950 ring-amber-300", dot: "bg-amber-500" },
  ranking: { bar: "border-l-sky-500", head: "bg-sky-50", chip: "bg-sky-100 text-sky-950 ring-sky-300", dot: "bg-sky-500" },
  closed: { bar: "border-l-stone-400", head: "bg-stone-100", chip: "bg-stone-100 text-stone-800 ring-stone-300", dot: "bg-stone-400" },
  enrich: { bar: "border-l-indigo-400", head: "bg-indigo-50", chip: "bg-indigo-50 text-indigo-950 ring-indigo-200", dot: "bg-indigo-400" },
} as const;
export type SectionId = keyof typeof SECTION;

export function SectionHeader({ id, tone, title, count, children, actions }: {
  id: string; tone: SectionId; title: string; count?: ReactNode; children?: ReactNode; actions?: ReactNode;
}) {
  const s = SECTION[tone];
  return (
    <div id={id} className={`scroll-mt-16 rounded-lg border border-l-4 border-stone-200 ${s.bar} ${s.head} px-4 py-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}{count !== undefined && <span className="ml-2 text-sm font-normal text-stone-600">{count}</span>}</h2>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-1 text-sm text-stone-600">{children}</div>}
    </div>
  );
}

/** Sticky bar of section links with their counts: one click to any part of the page. */
export function JumpBar({ items }: { items: { id: string; tone: SectionId; label: string; n?: number }[] }) {
  return (
    <nav aria-label="Sections of this page" className="sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-2 bg-white/90 px-1 py-2 text-sm backdrop-blur">
      <span className="text-xs font-medium uppercase tracking-wide text-stone-500">Jump to</span>
      {items.map((i) => (
        <a key={i.id} href={`#${i.id}`} className={`inline-flex items-center gap-2 rounded-full px-3 py-1 ring-1 hover:brightness-95 ${SECTION[i.tone].chip}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${SECTION[i.tone].dot}`} />{i.label}
          {i.n !== undefined && <span className="tabular-nums opacity-70">{i.n}</span>}
        </a>
      ))}
    </nav>
  );
}
