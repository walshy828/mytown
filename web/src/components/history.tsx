import type { PromiseRow, PromiseStatus, Series } from "@/lib/history";
import { STATUS_LABEL } from "@/lib/history";
import { STATUS, type StatusKind } from "@/lib/visual";
import { Legend } from "./visual";

const fmt = (v: number, unit: string) =>
  unit === "usd" ? (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`)
  : unit === "percent" ? `${v}%`
  : v >= 1e4 ? `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}K` : Math.round(v * 10) / 10 === Math.round(v) ? Math.round(v).toLocaleString("en-US") : v.toFixed(1);

/** One measure across the years, as columns with the first and last values labelled. */
export function TrendChart({ s, years }: { s: Series; years: [number, number] }) {
  const [from, to] = years;
  const span = to - from + 1;
  const max = Math.max(...s.points.map((p) => p.value), 0) || 1;
  const first = s.points[0], last = s.points.at(-1)!;
  const change = first.value ? (last.value - first.value) / first.value : null;
  const tone = change === null || s.higher_is === "neutral" || Math.abs(change) < 0.05 ? "text-stone-600"
    : (change > 0) === (s.higher_is === "good") ? "text-emerald-700" : "text-red-700";
  return (
    <figure className="rounded-2xl border border-stone-200 bg-white p-4">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="font-medium leading-snug text-stone-900">{s.label}</span>
        <span className="whitespace-nowrap font-display text-lg font-semibold tabular-nums">{fmt(last.value, s.unit)}</span>
      </figcaption>
      <p className={`text-xs ${tone}`}>
        {change === null ? `${first.year}–${last.year}` : `${change >= 0 ? "+" : "−"}${Math.abs(Math.round(change * 100))}% since ${first.year} (${fmt(first.value, s.unit)})`}
      </p>
      <div className="mt-3 flex h-20 items-end gap-[3px]" role="img"
        aria-label={`${s.label}: ${s.points.map((p) => `${p.year} ${fmt(p.value, s.unit)}`).join(", ")}`}>
        {Array.from({ length: span }, (_, i) => from + i).map((y) => {
          const p = s.points.find((x) => x.year === y);
          return (
            <div key={y} className="flex-1" title={p ? `${y}: ${fmt(p.value, s.unit)} (“${p.as_printed}”)` : `${y}: not reported`}>
              {p ? <div className="w-full rounded-t bg-[var(--brand)]/80" style={{ height: `${Math.max(3, (p.value / max) * 80)}px` }} />
                : <div className="h-px w-full bg-stone-200" />}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-stone-500"><span>{from}</span><span>{to}</span></div>
    </figure>
  );
}

export const STATUS_STYLE: Record<PromiseStatus, string> = {
  done: "bg-emerald-50 text-emerald-900 ring-emerald-200",
  in_progress: "bg-sky-50 text-sky-900 ring-sky-200",
  repeated: "bg-amber-50 text-amber-900 ring-amber-200",
  changed: "bg-red-50 text-red-900 ring-red-200",
  no_word: "bg-stone-50 text-stone-600 ring-stone-200",
};

export function StatusChip({ status }: { status: PromiseStatus }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** Promise outcomes on the site's one status palette (lib/visual.ts). */
export const PROMISE_STATUS: Record<PromiseStatus, StatusKind> = {
  done: "done", in_progress: "active", repeated: "attention", changed: "urgent", no_word: "quiet",
};

/** The key for PromiseBar: swatch + glyph + word. */
export function PromiseLegend({ className = "" }: { className?: string }) {
  const order: PromiseStatus[] = ["done", "in_progress", "repeated", "changed", "no_word"];
  return <Legend className={className} items={order.map((k) => ({ kind: PROMISE_STATUS[k], label: STATUS_LABEL[k] }))} />;
}

/** A stacked bar of promise outcomes. */
export function PromiseBar({ t, total }: { t: Record<PromiseStatus, number>; total: number }) {
  const order: PromiseStatus[] = ["done", "in_progress", "repeated", "changed", "no_word"];
  const color = (k: PromiseStatus) => STATUS[PROMISE_STATUS[k]].color;
  return (
    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100" role="img"
      aria-label={order.filter((k) => t[k]).map((k) => `${t[k]} ${STATUS_LABEL[k].toLowerCase()}`).join(", ")}>
      {order.map((k) => t[k] ? <span key={k} title={`${t[k]} ${STATUS_LABEL[k].toLowerCase()}`} style={{ width: `${(t[k] / total) * 100}%`, background: color(k) }} /> : null)}
    </div>
  );
}

export function PromiseItem({ p }: { p: PromiseRow }) {
  return (
    <li className="grid gap-x-4 gap-y-1 py-3 md:grid-cols-[4.5rem_1fr_9rem]">
      <span className="text-sm font-medium tabular-nums text-stone-500" title={p.years.length > 1 ? `Promised in ${p.years.join(", ")}` : undefined}>
        {p.years.length > 1 ? <>{p.years[0]}<span className="block text-xs font-normal">+{p.years.length - 1} more {p.years.length > 2 ? "years" : "year"}</span></> : p.year}
      </span>
      <div>
        <p className="leading-snug text-stone-900">{p.what}{p.by_when ? <span className="text-stone-500"> (by {p.by_when})</span> : null}</p>
        {p.note && <p className="mt-0.5 text-sm text-stone-600">{p.note}</p>}
        {p.years.length > 1 && <p className="mt-0.5 text-xs text-stone-500">Promised in {p.years.join(", ")}</p>}
      </div>
      <div className="md:text-right"><StatusChip status={p.status} /></div>
    </li>
  );
}
