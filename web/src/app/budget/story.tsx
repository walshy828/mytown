import { SourceFoot } from "@/components/source";
import Link from "next/link";
import { Term } from "@/components/help";
import { BalanceBars, DebtTimeline, DriverBars, FutureBars } from "@/components/money";
import { Section } from "@/components/ui";
import { MoneyIn } from "./income";
import { LevyMoves } from "@/components/levy-moves";
import { usd } from "@/lib/fmt";
import { getAverageHome, getDebt, getOutlook, perHome, srcUrl } from "@/lib/money";
import { BondPlan, DebtOutlook, Fy28List, SpendTrend } from "@/components/capital-outlook";
import { TownAccounts } from "@/components/town-accounts";
import { ShareBar, ThenNowTable } from "@/app/about/parts";
import { getCapital } from "@/lib/capital";
import type { FiscalPoint } from "@/lib/dashboard";
import { getMoneyPlan } from "@/lib/money-plan";
import { spendingByGroup, spendingFinding, SPENDING_GROUPS, thenVsNow } from "@/lib/town-numbers";

const fy = (y: number) => `FY${String(y).slice(-2)}`;
const dollars = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const currentFY = () => new Date().getFullYear() + (new Date().getMonth() >= 6 ? 1 : 0);

function SourceNote({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-xs leading-relaxed text-stone-400">{children}</p>;
}

/** The Money page's story: your bill → where it comes from → where it goes → the limit → what's driving it →
 * the town's accounts → capital and borrowing → what we owe. "Where it goes" uses Town by the numbers' groups. */
export async function MoneyStory({ research, fiscal }: { research: boolean; fiscal: Map<string, FiscalPoint[]> }) {
  const [o, debt, home, plan, cap] = [getOutlook(), getDebt(), await getAverageHome(), getMoneyPlan(), await getCapital()];
  const cur = currentFY();
  return (
    <div className="space-y-14">
      {home && <YourBill home={home} o={o} cur={cur} />}
      <MoneyIn research={research} />
      <WhereItGoes fiscal={fiscal} research={research} />
      {o && <Limit o={o} home={home} cur={cur} />}
      <LevyMoves fiscal={fiscal} />
      {o && <Drivers o={o} research={research} />}
      <Section id="accounts" title="The town's accounts: free cash, reserves and the rest">
        <TownAccounts fiscal={fiscal} plan={plan} research={research} />
      </Section>
      {plan && <Capital plan={plan} cap={cap} research={research} />}
      {debt && <Debt debt={debt} o={o} home={home} cur={cur} research={research} />}
    </div>
  );
}

/** General fund spending in Town by the numbers' seven groups (state Schedule A: what was actually spent). */
function WhereItGoes({ fiscal, research }: { fiscal: Map<string, FiscalPoint[]>; research: boolean }) {
  const t = thenVsNow(fiscal);
  if (!t) return null;
  const now = spendingByGroup(fiscal, t.now);
  const finding = spendingFinding(t);
  return (
    <Section id="spending" title="Where it goes">
      <p className="-mt-1 mb-4 max-w-3xl text-stone-600">
        What the general fund actually spent, in the same seven groups as <Link href="/about#money" className="text-[var(--brand)] hover:underline">Town by the numbers</Link>.
        {finding && <> {finding}</>}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <ShareBar title={`Where each dollar went, ${fy(t.now)}`} subtitle={`${usd(t.total.now)} of general fund spending`}
          items={SPENDING_GROUPS.flatMap((g) => (now.has(g.id) ? [{ label: g.label.replace(/ \(.*\)/, ""), value: now.get(g.id)! }] : []))} />
        <ThenNowTable t={t} />
      </div>
      <p className="mt-3 max-w-3xl text-xs leading-relaxed text-stone-500">
        Source: MA Division of Local Services, Schedule A (general fund, as filed by the town after the year closed). Water,
        Community Preservation and other separate funds aren&apos;t included. {research ? "The budget the town votes before the year starts is under Explore the budget below; its categories differ slightly." : ""}
      </p>
    </Section>
  );
}

type Cap = Awaited<ReturnType<typeof getCapital>>;
type Plan = NonNullable<ReturnType<typeof getMoneyPlan>>;

/** Capital kept apart from the operating budget: cash capital each year, the next list, and borrowing. */
function Capital({ plan, cap, research }: { plan: Plan; cap: Cap; research: boolean }) {
  const nextFy = Math.max(0, ...[...cap.byYear.entries()].filter(([, es]) => es.some((e) => e.priority)).map(([y]) => y));
  const next = nextFy ? cap.byYear.get(nextFy) ?? [] : [];
  const d = plan.capital.debt_outlook, b = plan.capital.bond_plan;
  return (
    <Section id="capital" title="Capital and borrowing">
      <p className="-mt-1 mb-4 max-w-3xl text-stone-600">
        Capital is the money for things that last: vehicles, equipment, roofs, school buildings, water tanks. Smaller items are
        paid in cash from the year&apos;s budget; big ones are borrowed and repaid over years as <strong>debt service</strong>,
        which then sits in the operating budget for a decade or more. General fund debt payments already approved rise
        from {usd(d.funds[0].values[0])} in {fy(d.years[0])} to {usd(d.funds[0].values[1])} in {fy(d.years[1])}, before any of
        the {usd(b.total)} of new borrowing proposed for the next ten years.
      </p>
      <div className="space-y-6">
        <SpendTrend plan={plan} />
        {next.length > 0 && (
          <div>
            <h3 className="mb-2 font-display text-xl font-semibold text-stone-900">{fy(nextFy)} capital requests</h3>
            <Fy28List entries={next} plan={plan} compact={!research} />
            <Link href="/capital#next" className="mt-2 inline-block text-sm font-medium text-[var(--brand)] hover:underline">Every item, and what was put off in past years →</Link>
          </div>
        )}
        <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <DebtOutlook plan={plan} research={research} />
          <BondPlan plan={plan} research={research} />
        </div>
      </div>
    </Section>
  );
}

type Home = NonNullable<Awaited<ReturnType<typeof getAverageHome>>>;
type O = NonNullable<ReturnType<typeof getOutlook>>;

function YourBill({ home, o, cur }: { home: Home; o: O | null; cur: number }) {
  const ch = home.prevBill ? home.bill - home.prevBill : null;
  const i = o?.years.indexOf(home.fy) ?? -1;
  const rate = o && i >= 0 ? o.taxRate[i] : null;
  const tiles = [
    { label: `Average single-family tax bill, ${fy(home.fy)}`, value: dollars(home.bill),
      note: ch !== null ? `${ch >= 0 ? "up" : "down"} ${dollars(Math.abs(ch))} (${((ch / home.prevBill!) * 100).toFixed(1)}%) from ${fy(home.prevFy!)}` : "" },
    { label: "Average single-family home value", value: dollars(home.value), note: "as assessed by the town" },
    rate ? { label: `Tax rate, ${fy(home.fy)}`, value: `$${rate.toFixed(2)}`, note: "per $1,000 of assessed value" } : null,
  ].filter(Boolean) as { label: string; value: string; note: string }[];
  return (
    <section aria-label="Your tax bill" data-tour="money">
      <div className="grid gap-4 md:grid-cols-3">
        {tiles.map((t, k) => (
          <div key={t.label} className={`rounded-2xl p-5 ${k === 0 ? "bg-[var(--brand)] text-white" : "border border-stone-200 bg-white"}`}>
            <p className={`text-sm ${k === 0 ? "text-white/70" : "text-stone-500"}`}>{t.label}</p>
            <p className={`mt-1 font-display text-4xl font-semibold ${k === 0 ? "text-[var(--accent)]" : "text-stone-900"}`}>{t.value}</p>
            <p className={`mt-1 text-sm ${k === 0 ? "text-white/80" : "text-stone-500"}`}>{t.note}</p>
          </div>
        ))}
      </div>
      {home.fy > cur && <p className="mt-2 text-xs text-stone-400">{fy(home.fy)} is the tax year now being billed or set.</p>}
    </section>
  );
}

function Limit({ o, home, cur }: { o: O; home: Home | null; cur: number }) {
  const last = o.last, gap = o.balance[last];
  const gapHome = home && gap < 0 ? perHome(-gap, o.assessedThousands[last], home.value) : null;
  const spend = o.spending[last] - o.spending[0], rev = o.revenue[last] - o.revenue[0];
  return (
    <Section id="limit" title="How close is the town to its limit?">
      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <p className="mb-4 text-sm text-stone-600">
            Room left under the <Term k="levy-limit">levy limit</Term> after paying for the budget, from the Select Board&apos;s revenue and spending outlook.
          </p>
          <BalanceBars years={o.years} balance={o.balance} current={cur} />
          <SourceFoot srcs={[o.source]}>
            The &ldquo;REVCAP&rdquo; sheet. Years after this one are the town&apos;s own projection and will change as the budget is built.
          </SourceFoot>
        </div>
        <div className="space-y-4 text-[15px] leading-relaxed text-stone-700">
          <p>
            State law (<Link href="/learn/prop-2-5" className="text-[var(--brand)] hover:underline">Proposition 2½</Link>) lets the property tax
            grow only <strong>2.5% a year plus new construction</strong>. Spending has been growing faster.
          </p>
          <p>
            From {fy(o.years[0])} to {fy(o.years[last])}, spending is set to rise <strong className="text-[var(--heat-hot)]">{usd(spend)}</strong> ({((spend / o.spending[0]) * 100).toFixed(0)}%),
            while revenue rises <strong className="text-emerald-800">{usd(rev)}</strong> ({((rev / o.revenue[0]) * 100).toFixed(0)}%).
            The cushion of {usd(o.balance[0])} is used up{gap < 0 ? <>, and by {fy(o.years[last])} the town is <strong className="text-[var(--heat-hot)]">{usd(-gap)} short</strong></> : ""}.
          </p>
          {gapHome && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">What a gap that size means for you</p>
              <p className="mt-1 text-stone-800">
                Closing it entirely with an <Term k="override">override</Term> would add roughly <strong>{dollars(gapHome)} a year</strong> to the average
                single-family bill, every year after. The other choices are cutting services or finding other money.
              </p>
              <p className="mt-1 text-xs text-stone-500">Our estimate: the gap ÷ the town&apos;s total assessed value × the average home&apos;s value.</p>
            </div>
          )}
          <Link href="/topics/fy28-town-budget" className="inline-block font-medium text-[var(--brand)] hover:underline">Follow the FY28 budget and override →</Link>
        </div>
      </div>
    </Section>
  );
}

function Drivers({ o, research }: { o: O; research: boolean }) {
  const max = Math.max(...[...o.spendingDrivers, ...o.revenueDrivers].map((d) => Math.abs(d.change)));
  const a = fy(o.years[0]), b = fy(o.years[o.last]);
  const top = o.spendingDrivers.slice(0, 3).map((d) => d.label.toLowerCase());
  return (
    <Section id="drivers" title="What's driving the budget">
      <p className="-mt-1 mb-5 max-w-3xl text-stone-600">
        Change from {a} to {b}. Most of the growth comes from <strong>{top.join(", ")}</strong>.
        Red is what squeezes the budget (costs going up, money going down); green helps.
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <h3 className="mb-4 font-display text-xl font-semibold text-stone-900">Spending</h3>
          <DriverBars rows={research ? o.spendingDrivers : o.spendingDrivers.filter((d) => Math.abs(d.change) >= 250_000)} kind="spending" max={max} />
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <h3 className="mb-4 font-display text-xl font-semibold text-stone-900">Money coming in</h3>
          <DriverBars rows={o.revenueDrivers} kind="revenue" max={max} />
          <p className="mt-4 rounded-lg bg-stone-50 p-3 text-sm text-stone-600">
            <strong>Why one-time money matters:</strong> free cash and reserves helped balance recent budgets, but they can be spent only once.
            As they run down, the same services need more from the property tax.
          </p>
        </div>
      </div>
      <SourceFoot srcs={[o.source]}>Grouped by us; the Research view lists every line.</SourceFoot>
      {research && <OutlookTable o={o} />}
    </Section>
  );
}

function OutlookTable({ o }: { o: O }) {
  const rows: [string, number[]][] = [
    ["Total revenue", o.revenue], ["Total spending", o.spending], ["Room under the limit", o.balance],
    ["Levy limit (incl. excluded debt)", o.levyLimit], ["Excluded debt", o.excludedDebt],
  ];
  return (
    <div className="mt-6 overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr><th className="px-3 py-2">Line</th>{o.years.map((y) => <th key={y} className="px-3 py-2 text-right">{fy(y)}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-stone-100 tabular-nums">
          {rows.map(([l, v]) => (
            <tr key={l}><td className="px-3 py-2">{l}</td>{v.map((x, i) => <td key={i} className={`px-3 py-2 text-right ${x < 0 ? "text-[var(--heat-hot)]" : ""}`}>{dollars(x)}</td>)}</tr>
          ))}
          <tr><td className="px-3 py-2">Tax rate per $1,000</td>{o.taxRate.map((x, i) => <td key={i} className="px-3 py-2 text-right">${x.toFixed(2)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

function Debt({ debt, o, home, cur, research }: {
  debt: NonNullable<ReturnType<typeof getDebt>>; o: O | null; home: Home | null; cur: number; research: boolean;
}) {
  const total = debt.active.reduce((a, r) => a + r.payment, 0);
  const owed = debt.active.reduce((a, r) => a + (r.balance ?? 0), 0);
  const excl = debt.active.filter((r) => r.excluded);
  const exclPayment = excl.reduce((a, r) => a + r.payment, 0);
  const lastExcl = Math.max(0, ...excl.map((r) => r.payoff ?? 0));
  const i = o ? o.years.indexOf(debt.year) : -1;
  const exclHome = o && home && i >= 0 ? perHome(o.excludedDebt[i], o.assessedThousands[i], home.value) : null;
  const exclNext = o && home && i >= 0 && i < o.last ? perHome(o.excludedDebt[o.last], o.assessedThousands[o.last], home.value) : null;
  const fut = debt.future;
  const futTotal = fut ? fut.rows.reduce((a, r) => a + r.principal, 0) : null;
  const lastYear = fut ? Math.max(...fut.rows.map((r) => r.to)) : null;
  return (
    <Section id="debt" title="Each loan the town is paying off">
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <p className="text-sm text-stone-500">Debt payments this year ({fy(debt.year)})</p>
          <p className="mt-1 font-display text-3xl font-semibold">{usd(total)}</p>
          <p className="text-sm text-stone-500">on {debt.projects.length} projects ({debt.active.length} bonds and loans), principal and interest</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <p className="text-sm text-stone-500">Still owed on these loans</p>
          <p className="mt-1 font-display text-3xl font-semibold">~{usd(owed)}</p>
          <p className="text-sm text-stone-500">our estimate from the payment pattern{futTotal ? `; the audit counted ${usd(futTotal)} in town bonds in mid-${fut!.source.title.match(/20\d\d/)?.[0] ?? ""}` : ""}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <p className="text-sm text-amber-900">Debt exclusions on your bill</p>
          <p className="mt-1 font-display text-3xl font-semibold text-stone-900">{exclHome ? `~${dollars(exclHome)}/yr` : usd(exclPayment)}</p>
          <p className="text-sm text-stone-600">
            {exclHome ? `on the average home in ${fy(debt.year)}${exclNext ? `, ~${dollars(exclNext)} in ${fy(o!.years[o!.last])}` : ""}. ` : ""}
            Voter-approved, outside the levy limit{lastExcl ? `, ending around ${fy(lastExcl)}` : ""}.
          </p>
        </div>
      </div>

      <p className="mb-4 max-w-3xl text-stone-600">
        Big purchases (buildings, fire trucks, land cleanup) are paid for with bonds, like a mortgage, over 5 to 20 years.
        A <Term k="debt-exclusion">debt exclusion</Term> is borrowing voters agreed to pay on top of the levy limit; that part of the tax bill
        ends when the bonds are paid off. Payoff years are <strong>estimated</strong>: the budget doesn&apos;t print them, so we work them out from how
        each loan&apos;s interest falls year to year.
      </p>
      <DebtTimeline rows={debt.projects} from={debt.year} research={research} />
      <SourceFoot srcs={[debt.source, ...(debt.source.excluded_page ? [{ ...debt.source, page: debt.source.excluded_page }] : [])]}>
        The first page shows payments by project, the second which are excluded. Community Preservation bonds (Town House, Library, Burnett House), water bonds and
        the town&apos;s share of Algonquin Regional debt are paid from other accounts and aren&apos;t listed here.
      </SourceFoot>

      {fut && (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_20rem] [&>*]:min-w-0">
          <div className="rounded-2xl border border-stone-200 bg-white p-6">
            <h3 className="font-display text-xl font-semibold">All town bonds: payments still due each year</h3>
            <p className="mb-4 text-sm text-stone-500">
              <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[var(--brand)]" />principal
              <span className="ml-3 mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />interest · grouped years shown as a yearly average
            </p>
            <FutureBars rows={fut.rows} />
            <SourceFoot srcs={[fut.source]}>Audited; bonds issued since then are not included.</SourceFoot>
          </div>
          <div className="space-y-3 text-[15px] leading-relaxed text-stone-700">
            <p>The audited statements show the town&apos;s general bonds fully repaid by <strong>{lastYear ? fy(lastYear) : "—"}</strong>, with payments falling steadily as older bonds retire.</p>
            {o && o.years.length > 1 && (
              <p>But the town&apos;s outlook has debt payments rising to <strong>{usd(o.spendingDrivers.find((d) => d.label === "Debt service")?.to ?? 0)}</strong> in {fy(o.years[o.last])},
                as newer borrowing starts to be repaid.</p>
            )}
            <Link href="/topics/capital-plan" className="inline-block font-medium text-[var(--brand)] hover:underline">See the capital plan →</Link>
          </div>
        </div>
      )}

      {research && (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm text-[var(--brand)]">Every loan, year by year</summary>
          <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200 bg-white">
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
                <tr><th className="px-3 py-2">Loan</th>{debt.active[0]?.history.map((h) => <th key={h.fy} className="px-3 py-2 text-right">{fy(h.fy)}</th>)}<th className="px-3 py-2 text-right">Est. rate</th><th className="px-3 py-2 text-right">Est. payoff</th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {[...debt.active, ...debt.paidOff].map((r) => (
                  <tr key={r.name} className={r.payment ? "" : "text-stone-400"}>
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
    </Section>
  );
}
