/**
 * The pictures the Money pages share (docs/visual-language.md §19): a running total, a few years side by side, then and
 * now, and one town among its neighbors. Brand ink only: more money is neither good nor bad. Every shape has its number
 * beside it, so nothing is read from color or length alone. Server components.
 */
import { Icon } from "@/components/visual";
import type { IconName } from "@/lib/visual";

/** Biggest slice darkest. Not status colors. */
export const RAMP = ["#1f3a5f", "#3d5a80", "#5b7ea6", "#7f9dbf", "#a3b9d1", "#c4d2e1", "#dde5ee"];

/** Money nobody has approved yet: the same color, hatched. Always with the words beside it. */
export const hatch = (c: string) => `repeating-linear-gradient(135deg, ${c} 0 5px, color-mix(in srgb, ${c} 55%, white) 5px 8px)`;

/** A first-screen card: the heading with its icon, and room on the right for a control or a link. */
export function PictureCard({ id, icon, title, side, children, className = "", "data-tour": tour }: {
  id: string; icon: IconName; title: React.ReactNode; side?: React.ReactNode; children: React.ReactNode; className?: string; "data-tour"?: string;
}) {
  return (
    <section aria-labelledby={id} data-tour={tour} className={`flex min-w-0 flex-col rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-stone-100 px-4 py-2.5 md:px-5">
        <h2 id={id} className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]"><Icon name={icon} size={18} className="shrink-0 text-[var(--brand)]" />{title}</h2>
        {side}
      </div>
      <div className="flex-1 px-4 py-3 md:px-5">{children}</div>
    </section>
  );
}

export type WaterRow = { label: React.ReactNode; note?: React.ReactNode; value: number; /** A level the steps start from or add up to, drawn from zero. */ total?: boolean;
  /** Not decided yet: hatched, as on /borrowing's columns. */ maybe?: boolean };

/**
 * How one amount became another, a step to a row: each bar starts where the one above ended, so the eye follows the
 * running total down to the answer. Works at any width, unlike a waterfall of columns.
 */
export function Waterfall({ rows, fmt, signed }: { rows: WaterRow[]; fmt: (n: number) => string; signed: (n: number) => string }) {
  let run = 0;
  const bars = rows.map((r) => {
    const from = r.total ? 0 : run, to = r.total ? r.value : run + r.value;
    run = to;
    return { ...r, from, to };
  });
  const lo = Math.min(0, ...bars.flatMap((b) => [b.from, b.to])), hi = Math.max(...bars.flatMap((b) => [b.from, b.to]), 1);
  const x = (v: number) => ((v - lo) / (hi - lo)) * 100;
  return (
    <ol>
      {bars.map((b, i) => {
        const left = Math.min(b.from, b.to), width = Math.max(0.6, x(Math.max(b.from, b.to)) - x(left));
        return (
          <li key={i} className={`py-2 ${b.total ? "" : "border-stone-100"} ${i ? "border-t border-stone-100" : ""}`}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className={b.total ? "font-semibold text-stone-900" : "text-stone-800"}>{b.label}</span>
              <span className={`shrink-0 tabular-nums ${b.total ? "font-display text-lg font-semibold leading-none text-[var(--brand-ink)]" : "font-semibold text-stone-900"}`}>{b.total ? fmt(b.value) : signed(b.value)}</span>
            </div>
            <div aria-hidden className="relative mt-1.5 h-3 rounded-sm bg-stone-100">
              <span className={`absolute inset-y-0 rounded-sm ${b.total ? "bg-[var(--brand-ink)]" : b.maybe && b.value >= 0 ? "" : b.value >= 0 ? "bg-[#5b7ea6]" : "border border-dashed border-[#5b7ea6] bg-white"}`} style={{ left: `${x(left)}%`, width: `${width}%`, ...(b.maybe && b.value >= 0 ? { background: hatch("#5b7ea6") } : {}) }} />
              {/* The running total carried down to the next step. */}
              {i < bars.length - 1 && !bars[i + 1].total && <span className={`absolute top-0 w-px bg-stone-300 ${b.note ? "h-[calc(100%+0.25rem)]" : "h-[calc(100%+1.25rem)]"}`} style={{ left: `${x(b.to)}%` }} />}
            </div>
            {b.note && <p className="mt-1.5 text-xs leading-snug text-stone-500">{b.note}</p>}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The same few measures at a few points in time: a table whose cells are bars, so a change shows before the number is
 * read. `shared` puts every row on one scale (staff by department); otherwise each row has its own (people, staff).
 */
export function YearsTable({ years, rows, shared = false, head }: {
  years: string[]; head: string; shared?: boolean; rows: { label: React.ReactNode; values: number[]; fmt?: (n: number) => string; strong?: boolean; change?: string; /** One color for every bar in the row, where no column is "now". */ color?: string }[];
}) {
  const all = Math.max(...rows.filter((r) => !r.strong).flatMap((r) => r.values));
  const changes = rows.some((r) => r.change);
  return (
    <table className="w-full table-fixed text-sm max-sm:text-xs">
      <thead>
        <tr className="text-xs text-stone-500">
          <th scope="col" className="w-[34%] pb-1 text-left font-medium">{head}</th>
          {years.map((y) => <th key={y} scope="col" className="pb-1 pl-2 text-left font-medium tabular-nums sm:pl-3">{y}</th>)}
          {changes && <th scope="col" className="w-14 pb-1 text-right font-medium">Change</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, k) => {
          const max = shared && !r.strong ? all : Math.max(...r.values);
          return (
            <tr key={k} className={`border-t ${r.strong ? "border-stone-300 font-semibold" : "border-stone-100"}`}>
              <th scope="row" className={`py-2 pr-1 text-left leading-snug ${r.strong ? "font-semibold text-stone-900" : "font-normal text-stone-800"}`}>{r.label}</th>
              {r.values.map((v, i) => (
                <td key={i} className="py-2 pl-2 align-middle sm:pl-3">
                  <span className="tabular-nums text-stone-900">{(r.fmt ?? String)(v)}</span>
                  {!r.strong && <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-stone-100"><span className={`block h-full rounded-full ${r.color ? "" : i === r.values.length - 1 ? "bg-[var(--brand)]" : "bg-[var(--brand)]/35"}`} style={{ width: `${(v / max) * 100}%`, background: r.color }} /></span>}
                </td>
              ))}
              {changes && <td className="py-2 text-right tabular-nums text-stone-700">{r.change}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Each part then (pale) and now (solid) on one scale, with the amount now and how far it moved. */
export function ThenNowBars({ rows, then, now, fmt }: {
  rows: { id: string; label: string; then: number; now: number; pct: number | null }[]; then: string; now: string; fmt: (n: number) => string;
}) {
  const max = Math.max(...rows.flatMap((r) => [r.then, r.now]), 1);
  return (
    <div>
      <p className="mb-2 flex flex-wrap gap-x-4 text-xs text-stone-600">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-[var(--brand)]/35" />{then}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-[var(--brand)]" />{now}</span>
      </p>
      <ul className="space-y-2.5 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-3 sm:grid-cols-[9.5rem_minmax(0,1fr)_8.5rem] sm:items-center">
            <span className="text-stone-800">{r.label}</span>
            <span aria-hidden className="space-y-0.5 max-sm:order-3 max-sm:col-span-2 max-sm:mt-1">
              <span className="block h-2 rounded-sm bg-[var(--brand)]/35" style={{ width: `${(r.then / max) * 100}%` }} />
              <span className="block h-2 rounded-sm bg-[var(--brand)]" style={{ width: `${(r.now / max) * 100}%` }} />
            </span>
            <span className="text-right tabular-nums"><span className="sr-only">{fmt(r.then)} in {then}, </span><span className="font-semibold text-stone-900">{fmt(r.now)}</span>
              {r.pct !== null && <span className="ml-1.5 inline-block w-12 text-stone-600">{r.pct < 0 ? "−" : "+"}{Math.abs(Math.round(r.pct))}%</span>}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One measure across several towns on one line: a ring per town, the home town solid with its number above it. */
export function TownStrip({ label, year, rows, home = "Southborough", fmt }: {
  label: string; year: string; home?: string; rows: { municipality: string; value: number | null }[]; fmt: (n: number) => string;
}) {
  const have = rows.filter((r): r is { municipality: string; value: number } => r.value !== null).sort((a, b) => a.value - b.value);
  const us = have.find((r) => r.municipality === home);
  if (!us || have.length < 3) return null;
  const lo = have[0], hi = have[have.length - 1], x = (v: number) => (hi.value > lo.value ? ((v - lo.value) / (hi.value - lo.value)) * 100 : 50);
  const at = x(us.value), above = have.filter((r) => r.value > us.value).length;
  const place = above === 0 ? "highest" : above === have.length - 1 ? "lowest" : `${above + 1} of ${have.length}`;
  return (
    <li className="min-w-0 py-3">
      <p className="flex items-baseline justify-between gap-3 text-sm"><span className="font-medium text-stone-900">{label} <span className="text-xs font-normal text-stone-500">{year}</span></span>
        <span className="shrink-0 text-xs text-stone-600">{place}{above > 0 && above < have.length - 1 ? ", high to low" : ` of ${have.length} towns`}</span></p>
      <div className="mx-2 mt-1" role="img" aria-label={`${label}: ${[...have].reverse().map((r) => `${r.municipality} ${fmt(r.value)}`).join(", ")}`}>
        <div className="relative h-5 text-sm font-semibold tabular-nums text-[var(--brand)]"><span className="absolute" style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}>{fmt(us.value)}</span></div>
        <div className="relative h-4">
          <span className="absolute inset-x-0 top-1/2 h-px bg-stone-300" />
          {have.map((r) => <span key={r.municipality} title={`${r.municipality}: ${fmt(r.value)}`} style={{ left: `${x(r.value)}%` }}
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${r === us ? "z-10 h-4 w-4 bg-[var(--brand)] ring-2 ring-white" : "h-3 w-3 border-2 border-stone-400 bg-white"}`} />)}
        </div>
      </div>
      <p className="mt-0.5 flex justify-between gap-3 text-xs text-stone-500"><span>{lo.municipality} {fmt(lo.value)}</span><span className="text-right">{hi.municipality} {fmt(hi.value)}</span></p>
    </li>
  );
}
