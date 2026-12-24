"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";

export type FilterOption = { key: string; label: string; href: string; count?: number; icon?: React.ReactNode };

/**
 * One filter as one button: "Area: All ▾" opens a list of links. Use it in place of a wall of chips when a filter has
 * more than about five choices. A native <details>, so it opens without JavaScript; the script only closes it again on a
 * pick, a click elsewhere or Esc.
 */
export function FilterMenu({ label, all, allHref, current, options, narrow = false, end = false, onPick }: {
  label: string; /** What no choice reads as ("All"). */ all: string; allHref: string; current: string | null; options: FilterOption[];
  /** A list of a few short choices: a slim menu, so one that opens mid-row stays on a phone's screen. */ narrow?: boolean;
  /** At the right end of its row: the list opens leftward. */ end?: boolean;
  /** Set the filter in place instead of loading the link (a list already in the browser). */ onPick?: (key: string) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => { if (ref.current) ref.current.open = false; };
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !ref.current?.open) return;
      close(); ref.current.querySelector("summary")?.focus();
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key); };
  }, []);
  const on = options.find((o) => o.key === current);
  const row = (o: FilterOption, active: boolean) => (
    <li key={o.key}>
      <Link href={o.href} scroll={false} aria-current={active ? "true" : undefined} onClick={(e) => { if (ref.current) ref.current.open = false; if (onPick) { e.preventDefault(); onPick(o.key); } }}
        className={`flex items-center gap-2 px-3 py-2 text-sm hover:bg-stone-100 ${active ? "bg-stone-100 font-medium" : ""}`}>
        {o.icon}<span>{o.label}</span>
        {o.count !== undefined && <span className="ml-auto pl-3 text-xs tabular-nums text-stone-500">{o.count}</span>}
      </Link>
    </li>
  );
  return (
    <details ref={ref} className="group/menu relative">
      <summary className={`inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm [&::-webkit-details-marker]:hidden ${
        on ? "border-[var(--brand)] bg-[var(--brand)]/5 text-stone-900" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`}>
        <span className="text-stone-500">{label}:</span>
        <span className="max-w-48 truncate font-medium">{on?.label ?? all}</span>
        <span aria-hidden className="text-xs text-stone-500 transition-transform group-open/menu:rotate-180">▾</span>
      </summary>
      <ul className={`absolute ${end ? "right-0" : "left-0"} z-30 mt-1 max-h-96 ${narrow ? "w-44" : "w-72"} max-w-[85vw] overflow-y-auto rounded-xl border border-stone-200 bg-white py-1 shadow-lg`}>
        {row({ key: "", label: all, href: allHref }, !on)}
        {options.map((o) => row(o, o.key === current))}
      </ul>
    </details>
  );
}
