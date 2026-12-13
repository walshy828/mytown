import Link from "next/link";
import { SourceTag } from "@/components/source";
import { Help, HowToRead } from "@/components/help";
import type { ChartHelp } from "@/lib/budget-help";
import type { Drill, DrillLine } from "@/lib/budget-detail";
import { usd } from "@/components/ui";

const BAR = "#2a78d6";

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(n / d < 0.1 ? 1 : 0)}%` : "");

/** Year-over-year change as text; rising spending is shown in amber (it costs more), never red/green alone. */
function Change({ now, prev, prevYear }: { now: number; prev?: number; prevYear: number }) {
  if (!prev) return <span className="text-stone-400">—</span>;
  const ch = now / prev - 1;
  if (Math.abs(ch) < 0.0005) return <span className="text-stone-500" title={`Same as FY${String(prevYear).slice(2)}`}>flat</span>;
  return (
    <span className={ch > 0 ? "text-amber-800" : "text-emerald-700"} title={`FY${String(prevYear).slice(2)}: ${usd(prev)}`}>
      {ch > 0 ? "▲" : "▼"} {Math.abs(ch * 100).toFixed(1)}%
    </span>
  );
}

function Lines({ lines, of, prevYear }: { lines: DrillLine[]; of: number; prevYear: number }) {
  const max = Math.max(...lines.map((l) => l.value), 1);
  return (
    <ul className="space-y-2.5">
      {lines.map((l) => (
        <li key={l.label} className="grid grid-cols-[1fr_auto] gap-x-3 text-sm">
          <span className="text-stone-800">{l.label}</span>
          <span className="text-right tabular-nums text-stone-700">
            {usd(l.value)} <span className="text-stone-400">· {pct(l.value, of)}</span>{" "}
            <span className="ml-1 inline-block min-w-[4.5rem] text-xs"><Change now={l.value} prev={l.prev} prevYear={prevYear} /></span>
          </span>
          <span className="col-span-2 mt-1 block h-1.5 rounded-full bg-stone-100" aria-hidden>
            <span className="block h-1.5 rounded-full" style={{ width: `${Math.max(1.5, (l.value / max) * 100)}%`, background: BAR, opacity: 0.75 }} />
          </span>
          {l.note && <span className="col-span-2 mt-1 text-xs text-stone-500">{l.note}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * The operating budget by function, where each function opens into what's inside it. Uses native
 * <details> so it needs no client JavaScript and works from the keyboard.
 */
export function DrillDownChart({ drill, source, help }: { drill: Drill; source?: string; help: ChartHelp }) {
  const fy = (y: number) => `FY${String(y).slice(2)}`;
  const max = Math.max(...drill.functions.map((f) => f.value), 1);
  return (
    <figure className="rounded-lg border border-stone-200 bg-white p-4">
      <figcaption>
        <p className="font-medium text-stone-900">
          Operating budget by function
          <Help label="About this chart"><strong className="block text-stone-900">Operating budget by function</strong>{help.what}</Help>
        </p>
        <p className="text-xs text-stone-500">
          {fy(drill.year)} total {usd(drill.total)}. Select a row to see what's inside it, and how each piece changed from {fy(drill.prevYear)}.
        </p>
      </figcaption>
      <div className="mt-3 divide-y divide-stone-100 border-t border-stone-100">
        {drill.functions.map((f) => (
          <details key={f.slug} className="group">
            <summary className="grid cursor-pointer list-none grid-cols-[1.1rem_8.5rem_1fr_auto] items-center gap-x-2 py-2 text-sm hover:bg-stone-50 sm:grid-cols-[1.1rem_11rem_1fr_auto] [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="text-xs text-stone-400 transition-transform group-open:rotate-90">▶</span>
              <span className="truncate font-medium text-stone-800" title={f.label}>{f.label}</span>
              <span className="block h-[18px]" aria-hidden>
                <span className="block h-[18px] rounded-r" style={{ width: `${Math.max(1, (f.value / max) * 100)}%`, background: BAR }} />
              </span>
              <span className="pl-2 text-right tabular-nums text-stone-700">{usd(f.value)} <span className="text-stone-400">· {pct(f.value, drill.total)}</span></span>
            </summary>
            <div className="mb-3 ml-[1.35rem] rounded-md bg-stone-50 p-3">
              {f.blurb && <p className="mb-3 text-xs leading-relaxed text-stone-600">{f.blurb}</p>}
              <div className="mb-2 flex items-baseline justify-between text-xs text-stone-500">
                <span className="font-medium text-stone-700">{f.linesTitle}</span>
                <span>change from {fy(drill.prevYear)} · function total <Change now={f.value} prev={f.prev} prevYear={drill.prevYear} /></span>
              </div>
              {f.lines.length ? <Lines lines={f.lines} of={f.value} prevYear={drill.prevYear} /> : <p className="text-xs text-stone-500">No line-by-line detail was imported for this function.</p>}
              {f.facts.map((t) => <p key={t} className="mt-3 border-t border-stone-200 pt-2 text-xs leading-relaxed text-stone-600">{t}</p>)}
              {f.slug === "education" && drill.schoolAll && (
                <div className="mt-3 border-t border-stone-200 pt-3">
                  <p className="text-xs font-medium text-stone-700">
                    The full cost of schools: {usd(drill.schoolAll.value)} ({pct(drill.schoolAll.value, drill.total)} of the budget)
                    <Help label="Why is this higher than the Education row?" align="right">
                      The Education row holds only the schools' own budgets. The schools' share of employee benefits, borrowing and insurance is budgeted in
                      those rows, so adding it back shows what schools truly cost.
                    </Help>
                  </p>
                  <div className="mt-2"><Lines lines={drill.schoolAll.parts} of={drill.schoolAll.value} prevYear={drill.prevYear} /></div>
                </div>
              )}
              {f.slug === "debt-service-gen-fund" && (
                <p className="mt-3 text-xs"><Link href="/topics" className="text-[var(--brand)] hover:underline">See what recent loans and capital projects were for →</Link></p>
              )}
            </div>
          </details>
        ))}
      </div>
      {source && <p className="mt-2"><SourceTag>{source}</SourceTag></p>}
      <HowToRead help={help} />
    </figure>
  );
}

export const DRILL_HELP: ChartHelp = {
  what: "How the voted operating budget divides among the town's functions. Each row opens to show the departments or accounts inside it.",
  why: "This is where your tax dollars go. Knowing the split shows which decisions (schools, benefits, debt) have the biggest effect on your bill.",
  good: "Shares that stay steady year to year mean the town's priorities aren't shifting. A function growing faster than the total is taking a bigger bite of the budget.",
  watch: "Employee benefits and debt grow regardless of service levels, so a rising share there can crowd out services. Look at the amber ▲ marks to see which pieces are driving the increase.",
  lean: "neutral",
};
