"use client";
import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";

export type Choice = { id: string; tab: ReactNode; panel: ReactNode; /** Nothing to show: drawn, but can't be picked. */ off?: boolean };

const LOOK = {
  /** Days of a week: equal columns, a small calendar tile each. */
  tiles: {
    list: "grid auto-cols-fr grid-flow-col gap-1",
    tab: "w-full rounded-lg border px-0.5 py-1.5",
    on: "border-[var(--brand)] bg-[var(--brand)] text-white",
    idle: "border-stone-200 bg-white text-stone-800 hover:border-[var(--brand)]",
    off: "border-transparent bg-stone-100/70 text-stone-500",
  },
  /** Subjects: a row of pills that scrolls sideways on phones and wraps on wide screens. */
  pills: {
    list: "-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0",
    tab: "shrink-0 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm",
    on: "border-[var(--brand)] bg-[var(--brand)] font-medium text-white",
    idle: "border-stone-300 bg-white text-stone-700 hover:border-[var(--brand)]",
    off: "border-transparent bg-stone-100 text-stone-500",
  },
  /** A handful of short names in a narrow card: one row that fills the width, and scrolls only when it must. */
  names: {
    list: "-mx-1 flex gap-1 overflow-x-auto p-1 [scrollbar-width:none]",
    tab: "min-h-9 flex-1 shrink-0 whitespace-nowrap rounded-lg border px-2 text-sm",
    on: "border-[var(--brand)] bg-[var(--brand)] font-medium text-white",
    idle: "border-stone-200 bg-white text-stone-700 hover:border-[var(--brand)]",
    off: "border-transparent bg-stone-100 text-stone-500",
  },
};

/**
 * Pick one of a few things and see it in the same place (docs/visual-language.md §11): the days of the week, the
 * subjects to learn about. Every panel is rendered on the server and only shown or hidden here, so switching is instant.
 * It never moves on its own. Arrow keys, Home and End move between the tabs.
 */
export function PickOne({ label, choices, start, look, className = "" }: {
  label: string; choices: Choice[]; start: string; look: keyof typeof LOOK; className?: string;
}) {
  const [at, setAt] = useState(start);
  const uid = useId();
  const list = useRef<HTMLDivElement>(null);
  const c = LOOK[look];
  const usable = choices.filter((x) => !x.off || x.id === start);
  const go = (id: string) => {
    setAt(id);
    const el = list.current?.querySelector<HTMLElement>(`[data-tab="${id}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const onKey = (e: KeyboardEvent) => {
    const i = usable.findIndex((x) => x.id === at), n = usable.length;
    const to = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    go(usable[to].id);
  };
  return (
    <div className={className}>
      <div ref={list} role="tablist" aria-label={label} onKeyDown={onKey} className={c.list}>
        {choices.map((x) => {
          const on = x.id === at, off = !usable.includes(x);
          return (
            <button key={x.id} type="button" role="tab" id={`${uid}-t-${x.id}`} data-tab={x.id} aria-selected={on}
              aria-controls={`${uid}-p-${x.id}`} tabIndex={on ? 0 : -1} disabled={off} onClick={() => go(x.id)}
              className={`transition-colors ${c.tab} ${on ? c.on : off ? c.off : c.idle}`}>
              {x.tab}
            </button>
          );
        })}
      </div>
      {choices.map((x) => (
        <div key={x.id} role="tabpanel" id={`${uid}-p-${x.id}`} aria-labelledby={`${uid}-t-${x.id}`} hidden={x.id !== at}>{x.panel}</div>
      ))}
    </div>
  );
}
