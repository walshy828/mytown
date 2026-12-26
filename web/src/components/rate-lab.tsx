"use client";
/** One loan at different interest rates, and what refinancing it later would save. For the interest chapter of /borrowing; the arithmetic is lib/borrowing-shared.ts. */
import { useId, useState } from "react";
import { abs, dollars, RateBox } from "@/components/borrowing-projects";
import { interestOf, payment, refinanceSaves } from "@/lib/borrowing-shared";

/** Bonds can usually be paid off early about this many years in (GFOA). */
const CALL = 10;

export function RateLab({ loans, assumed, perHome }: { loans: { id: string; label: string; amount: number; term: number }[]; assumed: number; /** The average home's share of $1. */ perHome: number }) {
  const uid = useId(), [id, setId] = useState(loans[0].id), [rate, setRate] = useState(assumed + 2), [later, setLater] = useState(assumed);
  const loan = loans.find((l) => l.id === id)!, at = (r: number) => ({ ...loan, fy: 0, rate: r });
  const rates = [assumed - 1, assumed, assumed + 1, assumed + 2], top = Math.max(...rates.map((r) => loan.amount + interestOf(at(r))));
  const saves = refinanceSaves(at(rate), CALL, later);
  return (
    <div className="text-sm text-stone-700">
      <label htmlFor={`${uid}-l`} className="block text-xs font-medium">Loan</label>
      <select id={`${uid}-l`} value={id} onChange={(e) => setId(e.target.value)} className="mt-0.5 h-9 w-full rounded-lg border border-stone-300 bg-white px-2">{loans.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
      <ul className="mt-3 space-y-2.5">
        {rates.map((r) => { const i = interestOf(at(r)), first = payment(at(r), 1); return (
          <li key={r}>
            <p className="flex items-baseline justify-between gap-3"><span className="font-semibold tabular-nums text-stone-900">{r}%{r === assumed && <span className="font-normal text-stone-600"> (the town&apos;s plan)</span>}</span><span className="tabular-nums">{abs(i)} in interest</span></p>
            <span aria-hidden className="mt-1 flex h-3"><span className="bg-[#1f3a5f]" style={{ width: `${(loan.amount / top) * 100}%` }} /><span className="bg-[#c99a5b]" style={{ width: `${(i / top) * 100}%` }} /></span>
            <p className="mt-0.5 text-xs text-stone-600">First year {abs(first)}, or {dollars(first * perHome)} on the average home</p>
          </li>); })}
      </ul>
      <p className="mt-2 flex flex-wrap gap-x-4 text-xs text-stone-600"><span><span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#1f3a5f]" />amount borrowed</span><span><span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#c99a5b]" />interest over {loan.term} years</span></p>
      <div className="mt-4 border-t border-stone-100 pt-3">
        <p className="font-semibold text-stone-900">What if it is refinanced after {CALL} years?</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="inline-flex items-center gap-2"><label htmlFor={`${uid}-a`}>Borrowed at</label><RateBox id={`${uid}-a`} rate={rate} onChange={setRate} /></span>
          <span className="inline-flex items-center gap-2"><label htmlFor={`${uid}-b`}>Refinanced at</label><RateBox id={`${uid}-b`} rate={later} onChange={setLater} /></span>
        </div>
        <p className="mt-2 leading-snug" aria-live="polite">
          {saves > 0 ? <>Saves about <strong className="tabular-nums">{abs(saves)}</strong> of the {abs(interestOf(at(rate)))} in interest, or {dollars(saves * perHome)} on the average home over the last {loan.term - CALL} years. Fees would take some of that.</>
            : <>Saves nothing. Refinancing only helps when the new rate is lower, so the town would keep the loan it has.</>}
        </p>
      </div>
    </div>
  );
}
