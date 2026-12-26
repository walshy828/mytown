import Link from "next/link";
import { DebtOutlook, TierSplit } from "@/components/capital-outlook";
import { DebtRise, RoadsLoan, StartingLoans } from "@/components/debt-rise";
import { Fold } from "@/components/fold";
import { Term } from "@/components/help";
import { HomeShare } from "@/components/home-share";
import { BalanceBars, DebtTimeline, DriverBars, FutureBars } from "@/components/money";
import { PictureCard } from "@/components/money-pictures";
import { PickOne } from "@/components/pick-one";
import { SourceFoot } from "@/components/source";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TopicSteps } from "@/components/topic-steps";
import { TownAccounts } from "@/components/town-accounts";
import { Icon } from "@/components/visual";
import { inArea } from "@/lib/areas";
import { getCapital } from "@/lib/capital";
import type { FiscalPoint } from "@/lib/dashboard";
import { debtSeries } from "@/lib/databank";
import { usd } from "@/lib/fmt";
import { getAverageHome, getDebt, getOutlook, perHome } from "@/lib/money";
import { getMoneyPlan } from "@/lib/money-plan";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { spendingByGroup, SPENDING_GROUPS, thenVsNow } from "@/lib/town-numbers";
import { Chapter, Panel } from "../schools/parts";
import { soonest, todayHere } from "../schools/shared";

const fy = (y: number) => `FY${String(y).slice(-2)}`;
const dollars = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const currentFY = () => new Date().getFullYear() + (new Date().getMonth() >= 6 ? 1 : 0);
type Fiscal = Map<string, FiscalPoint[]>;
const newest = (f: Fiscal, k: string) => f.get(k)?.filter((p) => p.value > 0).at(-1);

/** The first screen: five figures, the reader's own bill split by what it pays for, and the money questions being decided. */
export async function MoneyNow({ fiscal }: { fiscal: Fiscal }) {
  const [home, scores] = await Promise.all([getAverageHome(), getTopicScores()]);
  const today = todayHere();
  const topics = scores.filter((t) => t.status !== "closed" && inArea(t, "budget") && !/-(general|operations)$/.test(t.topic_id));
  const cards = await getTopicCards(topics);
  const deciding = soonest(topics.map((topic) => ({ topic })), cards, 3, today);
  const t = thenVsNow(fiscal), now = t ? spendingByGroup(fiscal, t.now) : null;
  // The rate the state approved for the year billed, not the spring outlook's guess at it.
  const rate = newest(fiscal, "tax-rates-by-class:residential"), room = newest(fiscal, "levy-limit:excess-levy-capacity");
  const free = newest(fiscal, "free-cash:certified-free-cash-as-of-7-1"), debt = debtSeries(fiscal).at(-1);
  const groups = t && now ? SPENDING_GROUPS.flatMap((g) => (now.has(g.id) ? [{ id: g.id, label: g.label.replace(/ \(.*\)/, "").replace("Fixed costs", "Benefits, insurance"), share: now.get(g.id)! / t.total.now }] : [])).sort((a, b) => b.share - a.share) : [];
  const up = home?.prevBill ? home.bill / home.prevBill - 1 : null;
  return (
    <div id="now" className="scroll-mt-28 space-y-4">
      <StatStrip>
        {home && <Stat icon="House" label={`Average bill, ${fy(home.fy)}`} value={dollars(home.bill)} href="#moved" note={up !== null ? `${up >= 0 ? "Up" : "Down"} ${Math.abs(up * 100).toFixed(1)}% from ${fy(home.prevFy!)}` : "Single-family home"} />}
        {t && <Stat icon="Banknote" label={`Spending, ${fy(t.now)}`} value={usd(t.total.now)} href="#spending" note={`${t.total.change >= 0 ? "Up" : "Down"} ${Math.abs(Math.round(t.total.pct ?? 0))}% since ${fy(t.then)}`} />}
        {room && <Stat icon="Target" label={`Unused room, ${fy(room.fiscal_year)}`} value={usd(room.value)} href="#limit" note="Before an override is needed" />}
        {free && <Stat icon="PiggyBank" label="Free cash" value={usd(free.value)} href="#accounts" note={`Certified July ${free.fiscal_year - 1}`} />}
        {debt && <Stat icon="Landmark" label={`Debt owed, ${fy(debt.fiscal_year)}`} value={usd(debt.value)} href="#capital" note="Already borrowed" />}
      </StatStrip>
      <div className="grid items-stretch gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        {home && rate && groups.length > 0 && (
          <PictureCard id="your-share" data-tour="money" icon="House" title="Your tax bill, and what it pays for" className="lg:col-span-7">
            <HomeShare value={home.value} rate={rate.value} groups={groups} taxYear={fy(rate.fiscal_year)} spendYear={fy(t!.now)} />
          </PictureCard>
        )}
        <div className="flex flex-col gap-4 lg:col-span-5">
          <TopicSteps title="What's being decided" topics={deciding} cards={cards} empty="No budget topics yet." stacked className="flex-1" all={{ href: "/topics?area=budget", label: "All topics →" }} />
          <Link href="/budget/why" className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-2.5 shadow-sm hover:bg-stone-50">
            <Icon name="Scale" size={18} className="shrink-0 text-[var(--brand)]" />
            <span className="min-w-0 flex-1 text-sm text-stone-600"><span className="block font-medium text-[var(--brand)]">Why did taxes rise?</span>The research: people, staff, state money and spending</span>
            <Icon name="ArrowRight" size={16} className="shrink-0 text-[var(--brand)]" />
          </Link>
        </div>
      </div>
    </div>
  );
}

/** How much room is left, and what is using it up: the outlook the Select Board works from. */
export async function Limit({ fiscal, research }: { fiscal: Fiscal; research: boolean }) {
  const o = getOutlook(), home = await getAverageHome(), cur = currentFY();
  if (!o) return null;
  const last = o.last, gap = o.balance[last];
  const gapHome = home && gap < 0 ? perHome(-gap, o.assessedThousands[last], home.value) : null;
  const spend = o.spending[last] - o.spending[0], rev = o.revenue[last] - o.revenue[0];
  // Once the tax rate is set the state reports the real figure; say so where the spring estimate is still drawn.
  const set = fiscal.get("levy-limit:excess-levy-capacity")?.find((p) => p.fiscal_year === cur), drawn = o.balance[o.years.indexOf(cur)];
  const max = Math.max(...[...o.spendingDrivers, ...o.revenueDrivers].map((d) => Math.abs(d.change)));
  const a = fy(o.years[0]), b = fy(o.years[last]);
  return (
    <Chapter id="limit" title="How close is the town to its limit?"
      answer={<>State law (<Link href="/learn/prop-2-5" className="text-[var(--brand)] hover:underline">Proposition 2½</Link>) lets the property tax grow only 2.5% a year plus new construction.
        From {a} to {b}, spending is set to rise <strong>{usd(spend)}</strong> and revenue <strong>{usd(rev)}</strong>{gap < 0 ? <>, which leaves the town <strong>{usd(-gap)} short</strong> in {b}</> : null}.</>}>
      <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel icon="Target" title={<>Room left under the <Term k="levy-limit">levy limit</Term></>} note="After paying for the budget, from the Select Board's revenue and spending outlook">
          <BalanceBars years={o.years} balance={o.balance} current={cur} />
          {set && drawn !== undefined && Math.abs(set.value - drawn) > 25_000 && <p className="mt-3 text-xs text-stone-500">{fy(cur)} is the spring estimate. Once the tax rate was set, the room was {usd(set.value)}.</p>}
          {gapHome && (
            <div className="mt-4 rounded-xl bg-stone-50 p-4 text-[15px] leading-relaxed text-stone-700">
              <p className="flex items-center gap-1.5 font-semibold text-stone-900"><Icon name="House" size={16} className="text-[var(--brand)]" />If voters closed that gap: about {dollars(gapHome)} a year</p>
              <p className="mt-1">That is what an <Term k="override">override</Term> of the whole {usd(-gap)} would add to the average single-family bill, every year after. The other choices are cutting services or finding other money.</p>
              <p className="mt-1 text-xs text-stone-500">Our estimate: the gap ÷ the town&apos;s total assessed value × the average home&apos;s value.</p>
            </div>
          )}
          <p className="mt-3 text-sm"><Link href="/topics/fy28-town-budget" className="font-medium text-[var(--brand)] hover:underline">Follow the {b} budget and override →</Link></p>
          {research && <SourceFoot srcs={[o.source]}>The &ldquo;REVCAP&rdquo; sheet. Years after this one are the town&apos;s own projection and will change as the budget is built.</SourceFoot>}
        </Panel>
        <Panel id="drivers" icon="TrendingUp" title="What is using it up" note={<>Change from {a} to {b}. Red squeezes the budget, green helps.</>}>
          <PickOne label="Spending or income" look="names" start="spending" choices={[
            { id: "spending", tab: "Spending", panel: <div className="pt-3"><DriverBars rows={research ? o.spendingDrivers : o.spendingDrivers.filter((d) => Math.abs(d.change) >= 250_000)} kind="spending" max={max} /></div> },
            { id: "income", tab: "Money coming in", panel: <div className="pt-3"><DriverBars rows={o.revenueDrivers} kind="revenue" max={max} />
              <p className="mt-3 text-sm text-stone-600">Free cash and reserves helped balance recent budgets, but they can be spent only once. As they run down, the same services need more from the property tax.</p></div> },
          ]} />
        </Panel>
      </div>
      <div className="mt-3"><Fold sub id="outlook" title="The outlook in one table" gist={`${a} to ${b}`} open={research}><OutlookTable o={o} /></Fold></div>
    </Chapter>
  );
}

export function Savings({ fiscal, research }: { fiscal: Fiscal; research: boolean }) {
  return <TownAccounts fiscal={fiscal} plan={getMoneyPlan()} research={research} />;
}

/** What the town buys and borrows, in short: the capital plan page has the lists. */
export async function Borrowing({ research }: { research: boolean }) {
  const [plan, cap, home, debt, o] = [getMoneyPlan(), await getCapital(), await getAverageHome(), getDebt(), getOutlook()];
  if (!plan && !debt) return null;
  const nextFy = Math.max(0, ...[...cap.byYear.entries()].filter(([, es]) => es.some((e) => e.priority)).map(([y]) => y));
  const next = nextFy ? cap.byYear.get(nextFy) ?? [] : [], d = plan?.capital.debt_outlook, b = plan?.capital.bond_plan;
  return (
    <Chapter id="capital" title="What is it buying and borrowing?"
      answer={<>Small items are paid in cash from the year&apos;s budget. Big ones are borrowed and repaid over 5 to 20 years.
        {d && b && <> Payments the general fund already owes rise from <strong>{usd(d.funds[0].values[0])}</strong> in {fy(d.years[0])} to <strong>{usd(d.funds[0].values[1])}</strong> in {fy(d.years[1])}, before any
          of the {usd(b.total)} of new borrowing departments have proposed for the next ten years.</>}</>}>
      {plan && (
        <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Panel icon="Landmark" title="Payments due on debt already approved">
            <DebtOutlook plan={plan} research={research} short />
            <a href="#debt-rise" className="mt-4 inline-block text-sm font-medium text-[var(--brand)] hover:underline">Why it rises, then falls ↓</a>
          </Panel>
          {next.length > 0 && (
            <Panel icon="Construction" title={`What departments asked to buy in ${fy(nextFy)}`}>
              <TierSplit entries={next} plan={plan} />
              <Link href="/capital" className="mt-4 inline-block text-sm font-medium text-[var(--brand)] hover:underline">Every item, the ten-year plan and what was put off →</Link>
            </Panel>
          )}
        </div>
      )}
      {plan && (
        <div className="mt-4 space-y-4">
          <Panel id="debt-rise" icon="TrendingUp" title="Why the payments rise, then fall"><DebtRise plan={plan} research={research} /></Panel>
          <Panel id="roads-loan" icon="Construction" title="The biggest new loan: roads and sidewalks"><RoadsLoan plan={plan} research={research} /></Panel>
        </div>
      )}
      {debt && (
        <div className="mt-3">
          <Fold sub id="debt" title="Each loan the town is paying off" gist={`${debt.projects.length} projects, ${usd(debt.active.reduce((t, r) => t + r.payment, 0))} this year`} open={research}>
            {plan && <div className="mb-4"><StartingLoans plan={plan} /></div>}
            <Loans debt={debt} o={o} home={home} research={research} />
          </Fold>
        </div>
      )}
    </Chapter>
  );
}

type Home = NonNullable<Awaited<ReturnType<typeof getAverageHome>>>;
type O = NonNullable<ReturnType<typeof getOutlook>>;

function OutlookTable({ o }: { o: O }) {
  const rows: [string, number[]][] = [
    ["Total revenue", o.revenue], ["Total spending", o.spending], ["Room under the limit", o.balance],
    ["Levy limit (incl. excluded debt)", o.levyLimit], ["Excluded debt", o.excludedDebt],
  ];
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs text-stone-500">
          <tr><th className="px-3 py-2 font-medium">Line</th>{o.years.map((y) => <th key={y} className="px-3 py-2 text-right font-medium">{fy(y)}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-stone-100 tabular-nums">
          {rows.map(([l, v]) => (
            <tr key={l}><td className="px-3 py-2">{l}</td>{v.map((x, i) => <td key={i} className={`px-3 py-2 text-right ${x < 0 ? "text-[var(--heat-hot)]" : ""}`}>{dollars(x)}</td>)}</tr>
          ))}
          <tr><td className="px-3 py-2">Tax rate per $1,000, as projected</td>{o.taxRate.map((x, i) => <td key={i} className="px-3 py-2 text-right">${x.toFixed(2)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

function Loans({ debt, o, home, research }: { debt: NonNullable<ReturnType<typeof getDebt>>; o: O | null; home: Home | null; research: boolean }) {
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
      <DebtTimeline rows={debt.projects} from={debt.year} research={research} />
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
