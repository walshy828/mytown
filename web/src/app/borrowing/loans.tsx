import { Term } from "@/components/help";
import { DebtTimeline, FutureBars } from "@/components/money";
import { SourceFoot } from "@/components/source";
import type { Cat } from "@/lib/borrowing-shared";
import { usd } from "@/lib/fmt";
import { type getAverageHome, type getDebt, type getOutlook, perHome } from "@/lib/money";
import { Panel } from "../schools/parts";

const fy = (y: number) => `FY${String(y).slice(-2)}`;
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
type Home = NonNullable<Awaited<ReturnType<typeof getAverageHome>>>;
type O = NonNullable<ReturnType<typeof getOutlook>>;

/** Every loan the general fund is paying off: what it bought, what is left and about when it ends. */
export function Loans({ debt, o, home, research, cats, catOf }: { debt: NonNullable<ReturnType<typeof getDebt>>; o: O | null; home: Home | null; research: boolean; cats: Cat[]; catOf: (name: string) => string }) {
  const groups = cats.map((c) => ({ ...c, rows: debt.projects.filter((r) => catOf(r.name) === c.id) })).filter((g) => g.rows.length);
  const owed = debt.active.reduce((a, r) => a + (r.balance ?? 0), 0);
  const excl = debt.active.filter((r) => r.excluded);
  const lastExcl = Math.max(0, ...excl.map((r) => r.payoff ?? 0));
  const i = o ? o.years.indexOf(debt.year) : -1;
  const exclHome = o && home && i >= 0 ? perHome(o.excludedDebt[i], o.assessedThousands[i], home.value) : null;
  const fut = debt.future, lastYear = fut ? Math.max(...fut.rows.map((r) => r.to)) : null;
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-[15px] leading-relaxed text-stone-700">
        About <strong>{usd(owed)}</strong> is still owed on these. {exclHome && <>Loans voters agreed to pay on top of the levy limit (a <Term k="debt-exclusion">debt exclusion</Term>) cost
          the average home about <strong>{dollars(exclHome)}</strong> in {fy(debt.year)}{lastExcl ? <>, ending around {fy(lastExcl)}</> : null}. </>}
        Payoff years and what is owed are our estimates, from how each loan&apos;s interest falls year to year; the budget doesn&apos;t print them.
      </p>
      <DebtTimeline rows={debt.projects} groups={groups} from={debt.year} research={research} />
      {research && (
        <SourceFoot srcs={[debt.source, ...(debt.source.excluded_page ? [{ ...debt.source, page: debt.source.excluded_page }] : [])]}>
          The first page shows payments by project, the second which are excluded. Community Preservation bonds (Town House, Library, Burnett House), water bonds and
          the town&apos;s share of Algonquin Regional debt are paid from other accounts and aren&apos;t listed here.
        </SourceFoot>
      )}
      {fut && (
        <Panel icon="Landmark" title="All town bonds: payments still due each year" note={<span className="flex flex-wrap gap-x-3">
          <span><span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[var(--brand)]" />principal</span><span><span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />interest</span><span>grouped years shown as a yearly average</span></span>}>
          <FutureBars rows={fut.rows} />
          <p className="mt-3 text-sm text-stone-600">Bonds counted in the last audit are repaid by {lastYear ? fy(lastYear) : "—"}. Anything borrowed since then comes on top.</p>
          {research && <SourceFoot srcs={[fut.source]}>Audited; bonds issued since then are not included.</SourceFoot>}
        </Panel>
      )}
      {research && (
        <details>
          <summary className="cursor-pointer text-sm text-[var(--brand)]">Every loan, year by year</summary>
          <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200 bg-white">
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-stone-50 text-left text-xs text-stone-500">
                <tr><th className="px-3 py-2">Loan</th>{debt.active[0]?.history.map((h) => <th key={h.fy} className="px-3 py-2 text-right">{fy(h.fy)}</th>)}<th className="px-3 py-2 text-right">Est. rate</th><th className="px-3 py-2 text-right">Est. payoff</th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {[...debt.active, ...debt.paidOff].map((r) => (
                  <tr key={r.name} className={r.payment ? "" : "text-stone-500"}>
                    <td className="px-3 py-2">{r.name}{r.excluded ? " ★" : ""}</td>
                    {r.history.map((h) => <td key={h.fy} className="px-3 py-2 text-right">{h.principal + h.interest ? usd(h.principal + h.interest) : "–"}</td>)}
                    <td className="px-3 py-2 text-right">{r.rate ? `${(r.rate * 100).toFixed(1)}%` : "–"}</td>
                    <td className="px-3 py-2 text-right">{r.payoff ? fy(r.payoff) : r.payment ? "?" : "paid"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-xs text-stone-500">★ excluded debt. Principal + interest per year. Rate = fall in interest ÷ principal paid the year before.</p>
          </div>
        </details>
      )}
    </div>
  );
}
