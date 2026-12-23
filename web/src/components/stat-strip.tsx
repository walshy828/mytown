/** The strip of four or five figures at the top of a section page (docs/visual-language.md §13). */
import type { IconName } from "@/lib/visual";
import { Icon } from "./visual";

/** Four or five Stats in one row; two to a row below `lg`, where an odd one out takes the full width. */
export function StatStrip({ children }: { children: React.ReactNode }) {
  return (
    <div id="glance" className="grid scroll-mt-28 grid-cols-2 gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 shadow-sm max-lg:[&>*:last-child:nth-child(odd)]:col-span-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {children}
    </div>
  );
}

/** A headline number small enough that four or five share one row; two to a row on a phone. */
export function Stat({ icon, label, value, note, href }: { icon: IconName; label: string; value: React.ReactNode; note: React.ReactNode; href: string }) {
  return (
    <a href={href} className="block h-full min-w-0 bg-white px-3.5 py-2.5 hover:bg-stone-50">
      <span className="flex items-center gap-1.5 text-xs font-medium text-stone-500"><Icon name={icon} size={13} className="shrink-0 text-[var(--brand)]" /><span className="truncate">{label}</span></span>
      <span className="block font-display text-xl font-semibold leading-tight tabular-nums text-[var(--brand-ink)] md:text-2xl">{value}</span>
      <span className="block text-xs leading-snug text-stone-600">{note}</span>
    </a>
  );
}
