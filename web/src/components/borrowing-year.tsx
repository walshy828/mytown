"use client";
/**
 * The two views under /borrowing's chart: one year split by what the money is for, each part opening to its loans
 * (`YearBreakdown`), and the four steps from what has been paid to what could be (`PlayOut`). State lives in `BorrowingPlanner`.
 */
import Link from "next/link";
import { useState } from "react";
import { hatch, YearsTable } from "@/components/money-pictures";
import { Icon } from "@/components/visual";
import { byCat, type Cat, type Item } from "@/lib/borrowing-shared";

const link = "font-medium text-[var(--brand)] hover:underline";
const sum = (items: Item[]) => items.reduce((s, i) => s + i.value, 0);

export const Swatch = ({ color, maybe }: { color: string; maybe?: boolean }) => <span aria-hidden className="h-3 w-3 shrink-0 rounded-sm" style={{ background: maybe ? hatch(color) : color }} />;

/** `items` and `before` arrive already in the chart's units. `before` = last year's payments, null where the record only has a total. */
export function YearBreakdown({ cats, items, before, year, last, fmt, focus }: {
  cats: Cat[]; items: Item[]; before: Item[] | null; year: string; last: string; fmt: (n: number) => string; focus: string | null;
}) {
  const [every, setEvery] = useState(false);
  const now = byCat(items), was = byCat(before ?? []);
  const rows = cats.filter((c) => (now[c.id] || was[c.id]) && (!focus || c.id === focus));
  const max = Math.max(1, ...cats.map((c) => Math.max(now[c.id] ?? 0, was[c.id] ?? 0)));
  const change = (a: number, b: number) => {
    const d = a - b;
    return Math.abs(d) < (Math.abs(a) + Math.abs(b)) * 0.001 ? "same" : `${d < 0 ? "−" : "+"}${fmt(Math.abs(d))}`;
  };
  const cols = before ? "grid-cols-[minmax(0,1fr)_5rem_5rem]" : "grid-cols-[minmax(0,1fr)_5rem]";
  const total = sum(items), maybe = sum(items.filter((i) => i.maybe));
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-stone-600">{maybe > 0 ? <><strong className="tabular-nums text-stone-800">{fmt(total - maybe)}</strong> approved, <strong className="tabular-nums text-stone-800">{fmt(maybe)}</strong> not approved (hatched).</> : "By what the money is for. Open a row to see its loans."}</p>
        <span role="group" aria-label="How much detail" className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white text-xs font-medium">
          {([[false, "Groups"], [true, "Every loan"]] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={every === v} onClick={() => setEvery(v)} className={`h-8 px-3 ${every === v ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{l}</button>)}
        </span>
      </div>
      <div className={`grid ${cols} gap-x-2 border-b border-stone-300 pb-1 text-xs font-medium text-stone-500`}><span>Paid for</span>{before && <span className="text-right">Since {last}</span>}<span className="text-right">{year}</span></div>
      <ul className="divide-y divide-stone-100">
        {rows.map((c) => {
          const mine = items.filter((i) => i.cat === c.id), old = (before ?? []).filter((i) => i.cat === c.id);
          const names = [...new Map([...mine, ...old].map((i) => [`${i.name}|${!!i.maybe}`, i])).values()];
          const of = (list: Item[], i: Item) => sum(list.filter((x) => x.name === i.name && !x.maybe === !i.maybe));
          const unsure = sum(mine.filter((i) => i.maybe)), sure = (now[c.id] ?? 0) - unsure;
          return (
            <li key={c.id}>
              <details key={String(every)} open={every} className="group/row">
                <summary className="cursor-pointer list-none py-2 [&::-webkit-details-marker]:hidden">
                  <span className={`grid ${cols} items-baseline gap-x-2 text-sm`}>
                    <span className="flex min-w-0 items-center gap-1.5 text-stone-900"><Icon name="ChevronRight" size={13} className="shrink-0 text-stone-400 transition-transform group-open/row:rotate-90" /><Swatch color={c.color} /><Icon name={c.icon} size={14} className="shrink-0 text-[var(--brand)] max-sm:hidden" /><span className="min-w-0 leading-snug">{c.label}</span></span>
                    {before && <span className="text-right text-xs tabular-nums text-stone-600">{change(now[c.id] ?? 0, was[c.id] ?? 0)}</span>}
                    <span className="text-right font-semibold tabular-nums text-stone-900">{fmt(now[c.id] ?? 0)}</span>
                  </span>
                  <span aria-hidden className="ml-5 mt-1 flex h-2 gap-px rounded-sm bg-stone-100">
                    <span className="rounded-sm" style={{ width: `${(sure / max) * 100}%`, background: c.color }} />
                    {unsure > 0 && <span className="rounded-sm" style={{ width: `${(unsure / max) * 100}%`, background: hatch(c.color) }} />}
                  </span>
                </summary>
                <ul className="mb-2 ml-5 space-y-1.5 border-l-2 pl-2.5" style={{ borderColor: c.color }}>
                  {names.sort((a, b) => of(mine, b) - of(mine, a)).map((i) => {
                    const a = of(mine, i), b = of(old, i), state = before && !b ? "New this year" : before && !a ? "Paid off" : null;
                    return (
                      <li key={`${i.name}|${!!i.maybe}`} className={`grid ${cols} gap-x-2 text-xs`}>
                        <span className="min-w-0 leading-snug text-stone-800">{i.name}
                          {(state || i.maybe) && <span className="ml-1.5 font-semibold text-stone-600">{[state, i.maybe ? "if approved" : null].filter(Boolean).join(", ")}</span>}
                          {(i.note || i.href) && <span className="block text-stone-500">{!i.maybe && i.note} {i.href && (i.href.startsWith("#") ? <a href={i.href} className={link}>{i.linkText}</a> : <Link href={i.href} className={link}>{i.linkText}</Link>)}</span>}
                        </span>
                        {before && <span className="text-right tabular-nums text-stone-500">{change(a, b)}</span>}
                        <span className="text-right tabular-nums text-stone-800">{fmt(a)}</span>
                      </li>
                    );
                  })}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
      {!focus && <div className={`grid ${cols} items-baseline gap-x-2 border-t border-stone-300 pt-2 text-sm font-semibold text-stone-900`}>
        <span>All loan payments</span>{before && <span className="text-right text-xs tabular-nums">{change(total, sum(before))}</span>}<span className="text-right font-display text-lg tabular-nums text-[var(--brand-ink)]">{fmt(total)}</span>
      </div>}
    </div>
  );
}

/** One step: what the chart would show, and the button that shows it. */
export type Step = { id: string; title: string; figure: string; note: string; active: boolean; onShow: () => void };

export function PlayOut({ steps, back, cats, years, rows, fmt }: {
  steps: Step[]; /** When payments are under this year's again. */ back: string; cats: Cat[]; years: number[]; rows: Item[][]; fmt: (n: number) => string;
}) {
  const by = rows.map(byCat), shown = cats.filter((c) => by.some((y) => (y[c.id] ?? 0) >= 1));
  return (
    <div>
      <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.id}>
            <button type="button" aria-pressed={s.active} onClick={s.onShow} className={`flex h-full w-full flex-col rounded-xl border p-3 text-left ${s.active ? "border-[var(--brand)] bg-stone-50 ring-1 ring-[var(--brand)]" : "border-stone-200 hover:border-[var(--brand)]"}`}>
              <span className="text-xs font-semibold text-stone-700">{i + 1}. {s.title}</span>
              <span className="font-display text-2xl font-semibold tabular-nums text-[var(--brand-ink)]">{s.figure}</span>
              <span className="text-xs leading-snug text-stone-600">{s.note}</span>
              <span className="mt-auto pt-2 text-xs font-medium text-[var(--brand)]">Show on the chart</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm leading-snug text-stone-700">{back}</p>
      <div className="mt-3">
        <YearsTable head="What the plan on screen pays for" shared years={years.map((y) => `FY${String(y).slice(2)}`)} rows={[
          ...shown.map((c) => ({ label: <span className="flex items-center gap-1.5"><Swatch color={c.color} />{c.label}</span>, color: c.color, values: by.map((y) => y[c.id] ?? 0), fmt: (n: number) => (n < 1 ? "–" : fmt(n)) })),
        ]} />
        <div className="grid grid-cols-[34%_repeat(var(--n),minmax(0,1fr))] border-t border-stone-300 pt-2 text-sm font-semibold text-stone-900 max-sm:text-xs" style={{ "--n": years.length } as React.CSSProperties}>
          <span>All loan payments</span>{rows.map((r, i) => <span key={years[i]} className="pl-2 tabular-nums sm:pl-3">{fmt(sum(r))}</span>)}
        </div>
      </div>
    </div>
  );
}
