/**
 * "The town's accounts" on the Money page: what the general fund, free cash, the stabilization funds, the overlay, the
 * reserve fund and the enterprise funds are, how Southborough uses each, and the latest balance we know with its date.
 * Balances the state publishes come live from the Databank (fiscal_metrics); policy targets and figures said at
 * meetings come from money_plan.yaml (lib/money-plan.ts). Server component.
 */
import Link from "next/link";
import { LineChart } from "@/components/charts";
import { Fold, FoldLine } from "@/components/fold";
import { Term } from "@/components/help";
import { Chapter, Panel } from "@/app/schools/parts";
import { Source } from "@/components/source";
import { Icon, StatusPill } from "@/components/visual";
import { citeTo } from "@/components/capital-outlook";
import type { FiscalPoint } from "@/lib/dashboard";
import type { MoneyPlan } from "@/lib/money-plan";
import type { IconName } from "@/lib/visual";

const fy = (y: number) => `FY${String(y).slice(2)}`;
const full = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const DLS = "Massachusetts DLS Municipal Databank";

type Fiscal = Map<string, FiscalPoint[]>;
const last = (f: Fiscal, k: string) => (f.get(k) ?? []).filter((p) => Number.isFinite(p.value)).sort((a, b) => a.fiscal_year - b.fiscal_year).at(-1);
const at = (f: Fiscal, k: string, y: number) => f.get(k)?.find((p) => p.fiscal_year === y)?.value;

/** A target band like "5-6%" → [0.05, 0.06]; null when the policy sets none. */
const band = (t: string | undefined): [number, number] | null => {
  const m = t?.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)%$/);
  return m ? [Number(m[1]) / 100, Number(m[2]) / 100] : null;
};

/** Where a balance sits against its policy band: one bar, the band shaded, the balance as a mark. Words carry the result. */
function Gauge({ value, target, label }: { value: number; target: [number, number]; label: string }) {
  const max = Math.max(target[1] * 1.5, value * 1.15);
  const x = (v: number) => `${(v / max) * 100}%`;
  const below = value < target[0], within = !below && value <= target[1];
  return (
    <div className="mt-2">
      <div className="relative h-3 rounded-sm bg-stone-100" role="img" aria-label={`${label}: ${pct(value)} against a target of ${target[0] * 100}-${target[1] * 100}%`}>
        <span className="absolute inset-y-0 rounded-sm bg-stone-300" style={{ left: x(target[0]), width: `calc(${x(target[1])} - ${x(target[0])})` }} />
        <span className="absolute inset-y-0 left-0 rounded-l-sm bg-[#1f3a5f]" style={{ width: x(value) }} />
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-600">
        <span className="tabular-nums">{pct(value)} of the budget · target {target[0] * 100}-{target[1] * 100}% (grey)</span>
        {below ? <StatusPill kind="attention">Below target</StatusPill> : within ? <StatusPill kind="done">Within target</StatusPill> : <StatusPill kind="active">Above target</StatusPill>}
      </p>
    </div>
  );
}

type Account = {
  id: string; icon: IconName; name: React.ReactNode; what: React.ReactNode; here: React.ReactNode;
  balance?: { value: string; asOf: string; source: React.ReactNode }; gauge?: { value: number; target: [number, number] };
  latest?: MoneyPlan["accounts"]["latest"];
};

export function TownAccounts({ fiscal, plan, research }: { fiscal: Fiscal; plan: MoneyPlan | null; research: boolean }) {
  const targets = new Map((plan?.accounts.policy.targets ?? []).map((t) => [t.id, t]));
  const latest = (id: string) => (plan?.accounts.latest ?? []).filter((x) => x.id === id);

  const fc = last(fiscal, "free-cash:certified-free-cash-as-of-7-1");
  const fcPct = fc ? at(fiscal, "free-cash:certified-free-cash-as-a-of-the-budget", fc.fiscal_year) : undefined;
  const stab = last(fiscal, "stabilization:stabilization-fund-balance");
  const stabPct = stab ? at(fiscal, "stabilization:stabilization-fund-as-of-budget", stab.fiscal_year) : undefined;
  const room = last(fiscal, "levy-limit:excess-levy-capacity");
  const reserveFund = last(fiscal, "department:reserve-fund");
  const overlay = last(fiscal, "budget-recap:charges-overlay");
  const budgetPrior = fc ? at(fiscal, "free-cash:operating-budget-prior-year", fc.fiscal_year) : undefined;
  // Free cash the town's own budget recap counts as revenue, by the year it is spent.
  const used = (fiscal.get("budget-recap:revenue-certified-free-cash") ?? []).sort((a, b) => a.fiscal_year - b.fiscal_year);
  const fcSeries = (fiscal.get("free-cash:certified-free-cash-as-of-7-1") ?? []).sort((a, b) => a.fiscal_year - b.fiscal_year);
  const spentAll = used.filter((u) => { const c = at(fiscal, "free-cash:certified-free-cash-as-of-7-1", u.fiscal_year - 1); return c && Math.abs(c - u.value) < 1; });
  const total = fc && stab && budgetPrior ? (fc.value + stab.value) / budgetPrior : null;
  const totalTarget = band(plan?.accounts.policy.total_target.text);

  const accounts: Account[] = [
    {
      id: "general-fund", icon: "Landmark", name: "The general fund",
      what: <>The town&apos;s main operating account: property taxes, state aid, excise and fees come in; schools, police, fire, public works, benefits and debt payments go out. It is a budget, voted each spring for the year starting July 1, not a savings account.</>,
      here: <>So &ldquo;how much is in the general fund&rdquo; usually means one of two things: <strong>how much the budget is</strong> (about {budgetPrior ? `$${(budgetPrior / 1e6).toFixed(1)}M` : "$70M"} last year), or <strong>what was left over</strong> at the end of a year, which the state certifies as free cash (below).</>,
    },
    {
      id: "free-cash", icon: "PiggyBank", name: <><Term k="free-cash">Free cash</Term></>,
      what: <>Money left over when a year closes: revenue that came in above the estimate plus budgets not fully spent. The state certifies it each fall, and only then can Town Meeting spend it. It can be spent once.</>,
      here: <>
        The draft reserve policy says to use it for one-time costs (capital, snow and ice deficits, emergencies), to put 10% toward retiree health (OPEB), and to avoid using it for the operating budget.
        {spentAll.length > 0 && <> In practice the town&apos;s budget recaps count <strong>the whole certification as revenue</strong> in {spentAll.map((u) => fy(u.fiscal_year)).join(" and ")} (operating budget and articles together), so little carries forward.</>}
      </>,
      balance: fc && { value: full(fc.value), asOf: `certified as of July 1, ${fc.fiscal_year - 1}, for spending in the ${fy(fc.fiscal_year + 1)} budget`, source: DLS },
      gauge: fcPct !== undefined && band(targets.get("free-cash")?.target) ? { value: fcPct, target: band(targets.get("free-cash")?.target)! } : undefined,
      latest: latest("free-cash"),
    },
    {
      id: "general-stabilization", icon: "Shield", name: <><Term k="stabilization-fund">General stabilization fund</Term></>,
      what: <>The town&apos;s rainy-day savings account. Money goes in or comes out only by a two-thirds Town Meeting vote, and it earns interest.</>,
      here: <>The draft policy aims for 5-6% of the budget, used only for emergencies and the unexpected. Southborough&apos;s is about 1% of the budget, and the draft FY28 budget draws on it.</>,
      balance: stab && { value: full(stab.value), asOf: `${fy(stab.fiscal_year)}, as reported to the state`, source: DLS },
      gauge: stabPct !== undefined && band(targets.get("general-stabilization")?.target) ? { value: stabPct, target: band(targets.get("general-stabilization")?.target)! } : undefined,
      latest: latest("general-stabilization"),
    },
    {
      id: "capital-stabilization", icon: "Construction", name: "Capital stabilization fund",
      what: <>A savings account set aside for equipment and buildings, so the town can pay cash for some items or smooth out debt payments instead of borrowing for everything.</>,
      here: <>Southborough doesn&apos;t have one. The draft policy suggests one at 1-2% of the budget. Today cash capital comes from the tax levy and free cash each year.</>,
      latest: latest("capital-stabilization"),
    },
    {
      id: "sped-stabilization", icon: "GraduationCap", name: "Special education stabilization fund",
      what: <>A reserve for special education costs nobody budgeted for, such as a new out-of-district placement or transportation. State law caps it at 2% of the schools&apos; net spending.</>,
      here: <>Created by Town Meeting, but empty so far.</>,
      latest: latest("sped-stabilization"),
    },
    {
      id: "reserve-fund", icon: "ShieldPlus", name: "Reserve fund",
      what: <>A small line inside the budget for &ldquo;extraordinary or unforeseen&rdquo; costs during the year. The Advisory Committee approves each transfer out of it. Whatever isn&apos;t used becomes free cash.</>,
      here: <>A fixed amount in recent budgets.</>,
      balance: reserveFund && { value: full(reserveFund.value), asOf: `budgeted for ${fy(reserveFund.fiscal_year)}`, source: "Town budget documents" },
    },
    {
      id: "overlay", icon: "Scale", name: "Overlay",
      what: <>Money raised on the tax bill to cover property tax abatements and exemptions. When the assessors find more set aside than can be claimed, they can release the extra as overlay surplus for one-time uses.</>,
      here: <>Set by the Board of Assessors on the tax rate sheet each fall.</>,
      balance: overlay && { value: full(overlay.value), asOf: `raised for ${fy(overlay.fiscal_year)}`, source: "Town budget documents" },
    },
    {
      id: "levy-room", icon: "Target", name: <><Term k="excess-capacity">Room under the levy limit</Term></>,
      what: <>Not an account, but the cushion people often mean: how much more the town could tax this year without an override. Unused room carries forward but doesn&apos;t earn anything.</>,
      here: <>It has shrunk year by year as spending caught up with the limit.</>,
      balance: room && { value: full(room.value), asOf: `${fy(room.fiscal_year)} tax year`, source: DLS },
      latest: latest("levy-room"),
    },
    {
      id: "enterprise", icon: "Droplets", name: "Enterprise and special funds",
      what: <>Accounts kept apart from the general fund and paid by the people who use the service, or by a dedicated source: the <strong>water fund</strong> (water bills), the <strong>Community Preservation fund</strong> (a property tax surcharge plus state match), the <strong>ambulance fund</strong> (ambulance billing) and the <strong>septic</strong> loan fund. Each pays its own debt (see borrowing, below).</>,
      here: <>The water fund&apos;s leftover money (retained earnings) has a draft target of 25% of its budget. A new <strong>stormwater</strong> enterprise fund, paid by a fee, is proposed for FY28.</>,
      latest: latest("stormwater"),
    },
  ];

  const gauges = accounts.filter((a) => a.gauge && a.balance);
  const row = (a: Account) => (
    <li key={a.id} id={`acct-${a.id}`} className="scroll-mt-28">
      <FoldLine open={research} className="px-4 py-2.5 md:px-5 [&>summary]:no-underline" line={
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="inline-flex items-center gap-2 font-medium text-stone-900"><Icon name={a.icon} size={16} className="translate-y-px text-[var(--brand)]" />{a.name}</span>
          {a.balance ? <span className="text-sm text-stone-600"><span className="font-semibold tabular-nums text-stone-900">{a.balance.value}</span> {a.balance.asOf.split(",")[0]}</span> : null}
        </span>}>
        <div className="max-w-3xl space-y-1.5 pt-1 text-sm leading-relaxed text-stone-700">
          <p>{a.what}</p>
          <p><strong className="font-medium text-stone-900">In Southborough: </strong>{a.here}</p>
          {a.latest?.map((x, i) => <p key={i}><Icon name="History" size={13} className="mr-1 inline text-stone-500" />{x.text} {research && <Source to={citeTo(x.cite)} variant="chip" label={x.cite.meeting ? "Meeting summary" : "Draft policy"} />}</p>)}
          {research && a.balance && <p className="text-xs text-stone-500">{a.balance.asOf}. Source: {a.balance.source}.{targets.get(a.id) && <> Draft policy target: {targets.get(a.id)!.target}.</>}</p>}
        </div>
      </FoldLine>
    </li>
  );

  return (
    <Chapter id="accounts" title="What does the town have saved?"
      answer={total !== null && fc && stab
        ? <>Free cash and the rainy-day fund together hold <strong>{full(fc.value + stab.value)}</strong>, about {pct(total)} of the budget{totalTarget ? <>. A draft town policy aims for {totalTarget[0] * 100}-{totalTarget[1] * 100}%</> : null}.
          Each account has its own rules about what it can pay for and how fast it refills.</>
        : <>The town keeps its money in several accounts, each with its own rules about what it can pay for and how fast it refills.</>}>
      <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <div className="lg:col-span-5">
          <Panel icon="PiggyBank" title="Savings against the draft target" note="Share of the budget. The gray band is the target.">
            <div className="space-y-5">
              {gauges.map((a) => (
                <div key={a.id}>
                  <p className="flex items-baseline justify-between gap-3"><span className="font-medium text-stone-900">{a.name}</span><span className="font-display text-xl font-semibold tabular-nums text-stone-900">{a.balance!.value}</span></p>
                  <Gauge value={a.gauge!.value} target={a.gauge!.target} label={a.id} />
                </div>
              ))}
              {total !== null && totalTarget && fc && stab && (
                <div className="border-t border-stone-100 pt-4">
                  <p className="flex items-baseline justify-between gap-3"><span className="font-medium text-stone-900">Both together</span><span className="font-display text-xl font-semibold tabular-nums text-stone-900">{full(fc.value + stab.value)}</span></p>
                  <Gauge value={total} target={totalTarget} label="General fund reserves" />
                  {research && <p className="mt-2 text-xs text-stone-500">Free cash certified July 1, {fc.fiscal_year - 1}, plus the stabilization fund for {fy(stab.fiscal_year)}, against the {fy(fc.fiscal_year - 1)} budget. The two dates differ, so read it as a rough guide.
                    {plan && <> <Source to={citeTo(plan.accounts.policy.total_target.cite)} variant="chip" label="Draft financial reserves policy (not yet adopted)" /></>}</p>}
                </div>
              )}
            </div>
          </Panel>
        </div>
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white lg:col-span-7">
          <h3 className="border-b border-stone-100 px-4 py-3 font-semibold text-stone-900 md:px-5">The accounts, and what each is for</h3>
          <ul className="divide-y divide-stone-100">{accounts.map(row)}</ul>
        </div>
      </div>
      {fcSeries.length > 2 && (
        <div className="mt-3"><Fold sub id="savings-years" title="Savings over the years" gist={`since ${fy(Math.max(2012, fcSeries[0].fiscal_year))}`} open={research}>
          <div className="grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
          <LineChart title="Free cash certified each July" subtitle="By the fiscal year it is certified for" zeroBased fmt="usd"
            points={fcSeries.filter((p) => p.fiscal_year >= 2012).map((p) => ({ label: fy(p.fiscal_year), value: p.value }))}
            compare={used.map((p) => ({ label: fy(p.fiscal_year - 1), value: p.value }))} compareName="Used in the next budget"
            help={{ what: "Free cash the state certified each July, and (second line, where the town's budget recap shows it) how much of it the next year's budget counted as revenue.", why: "Free cash is one-time money. When the next budget uses all of it, there is no cushion left over and next year's budget has to find that money again.", lean: "neutral" }}
            source={research ? `${DLS}; town budget recaps` : undefined} />
          <LineChart title="General stabilization fund" subtitle="Balance reported to the state each year" zeroBased fmt="usd"
            points={(fiscal.get("stabilization:stabilization-fund-balance") ?? []).filter((p) => p.fiscal_year >= 2012).sort((a, b) => a.fiscal_year - b.fiscal_year).map((p) => ({ label: fy(p.fiscal_year), value: p.value }))}
            help={{ what: "The town's rainy-day fund at the end of each year.", why: "Rating agencies and the draft policy look at it as a share of the budget: the draft target is 5-6%.", lean: "up-good", upMeans: "more saved for emergencies", downMeans: "the town has drawn on its savings" }}
            source={research ? DLS : undefined} />
          </div>
        </Fold></div>
      )}
      <p className="mt-3 max-w-3xl text-xs text-stone-500">
        Plain-language definitions are ours. The targets are from the Select Board&apos;s draft financial policies (September 2026), which
        haven&apos;t been adopted. <Link href="/learn/money-terms" className="text-[var(--brand)] hover:underline">More money terms →</Link>
      </p>
    </Chapter>
  );
}
