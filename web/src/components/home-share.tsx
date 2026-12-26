"use client";
import { useId, useState } from "react";

const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const LOW = 300_000, HIGH = 3_000_000;

/**
 * A reader's own tax bill and where it goes: set the home's assessed value, and the bill is split the way the town spent
 * its money in the last year on file. It starts at the average home. Nothing typed here is stored or sent.
 */
export function HomeShare({ value: start, rate, groups, taxYear, spendYear }: {
  value: number; rate: number; groups: { id: string; label: string; share: number }[]; taxYear: string; spendYear: string;
}) {
  const uid = useId();
  const [value, setValue] = useState(start);
  const [text, setText] = useState<string | null>(null);   // what is being typed, before it is a number we can use
  const bill = (value / 1000) * rate, max = Math.max(...groups.map((g) => g.share));
  const pick = (n: number) => { setText(null); setValue(n); };
  return (
    <div className="flex h-full flex-col">
      <div className="grid items-end gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <label htmlFor={`${uid}-n`} className="text-sm text-stone-700">Your home&apos;s assessed value</label>
          <div className="mt-1 flex items-center gap-3">
            <span className="relative">
              <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-stone-500">$</span>
              <input id={`${uid}-n`} inputMode="numeric" value={text ?? Math.round(value).toLocaleString("en-US")} autoComplete="off"
                onChange={(e) => { setText(e.target.value); const n = Number(e.target.value.replace(/[^\d]/g, "")); if (n > 0 && n < 1e9) setValue(n); }} onBlur={() => setText(null)}
                className="h-10 w-32 rounded-lg border border-stone-300 bg-white pl-6 pr-2 tabular-nums" />
            </span>
            <input type="range" aria-label="Your home's assessed value" aria-valuetext={dollars(value)} min={LOW} max={HIGH} step={10_000} value={Math.min(HIGH, Math.max(LOW, value))}
              onChange={(e) => pick(Number(e.target.value))} className="h-10 min-w-0 flex-1 accent-[var(--brand)]" />
          </div>
        </div>
        <p className="sm:text-right" aria-live="polite">
          <span className="block font-display text-3xl font-semibold leading-tight tabular-nums text-[var(--brand-ink)]">{dollars(bill)}</span>
          <span className="block text-xs text-stone-600">{taxYear} tax, about {dollars(bill / 12)} a month</span>
        </p>
      </div>
      <ul className="mt-3 flex flex-1 flex-col justify-between gap-1.5 text-sm">
        {groups.map((g) => (
          <li key={g.id} className="grid grid-cols-[8.75rem_minmax(0,1fr)_4rem] items-center gap-x-3 sm:grid-cols-[10.5rem_minmax(0,1fr)_4rem_2.75rem]">
            <span className="truncate text-stone-800">{g.label}</span>
            <span aria-hidden className="h-4 rounded-sm bg-stone-100"><span className="block h-full rounded-sm bg-[var(--brand)]" style={{ width: `${(g.share / max) * 100}%` }} /></span>
            <span className="text-right font-semibold tabular-nums text-stone-900">{dollars(bill * g.share)}</span>
            <span className="text-right tabular-nums text-stone-500 max-sm:hidden">{Math.round(g.share * 100)}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-xs leading-snug text-stone-500">
        {Math.round(value) === Math.round(start) ? "Shown for the average single-family home. " : <><button type="button" onClick={() => pick(start)} className="font-medium text-[var(--brand)] hover:underline">Back to the average home</button>. </>}
        Our estimate: ${rate.toFixed(2)} per $1,000, split the way the town spent its general fund in {spendYear}. Before exemptions and the Community Preservation surcharge.
      </p>
    </div>
  );
}
