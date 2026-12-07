"use client";

import { useSyncExternalStore } from "react";

/** How far back the trend charts compare. Shared by every chart on the page and remembered in this browser. */
export type Range = "5" | "10" | "all";

const KEY = "trendRange";
const EVT = "trendrange";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVT, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(EVT, cb); };
}

function read(): Range {
  try { const v = localStorage.getItem(KEY); return v === "10" || v === "all" ? v : "5"; } catch { return "5"; }
}

export function useRange(): Range {
  return useSyncExternalStore(subscribe, read, () => "5");
}

export function setRange(r: Range) {
  try { localStorage.setItem(KEY, r); } catch { /* private mode: still update this page */ }
  window.dispatchEvent(new Event(EVT));
}

/** The last `range` years of a series: N years back means N+1 points. */
export function windowed<T>(pts: T[], range: Range): T[] {
  return range === "all" ? pts : pts.slice(Math.max(0, pts.length - 1 - Number(range)));
}

const OPTIONS: { v: Range; label: string }[] = [{ v: "5", label: "5 years" }, { v: "10", label: "10 years" }, { v: "all", label: "All time" }];

/** Switches every trend chart on the page between 5 years, 10 years and all time. */
export function RangeToggle() {
  const range = useRange();
  return (
    <div role="group" aria-label="Years to compare" className="inline-flex items-center gap-1.5 text-sm">
      <span className="text-stone-500">Compare over</span>
      <div className="inline-flex rounded-md border border-stone-300 bg-white p-0.5">
        {OPTIONS.map((o) => (
          <button key={o.v} type="button" onClick={() => setRange(o.v)} aria-pressed={range === o.v}
            className={`rounded px-3 py-1 ${range === o.v ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
