/**
 * Why the town's debt payments climb, and what the new money buys: this year to next, the jump when the new loans take
 * their first full payments, the climb to the peak, and the fall after it. Then the road borrowing by phase, with the roads
 * in it. Two sources that must not be blended: the capital committee's December 2026 totals (`debt_outlook`) and the finance
 * director's March 2026 plan (`debt_plan`, `roads.payments`), which only explains the shape. Server components.
 */
import Link from "next/link";
import { citeTo } from "@/components/capital-outlook";
import { Term } from "@/components/help";
import { More } from "@/components/more";
import { Waterfall, type WaterRow } from "@/components/money-pictures";
import { PickOne } from "@/components/pick-one";
import { Source } from "@/components/source";
import { Icon } from "@/components/visual";
import { jumpYear, type MoneyPlan, type NewLoan, printedAmount, type RoadKind, splitRoad } from "@/lib/money-plan";

const fy = (y: number) => `FY${String(y).slice(2)}`;
const abs = (n: number) => (Math.abs(n) >= 1e6 ? `$${(Math.abs(n) / 1e6).toFixed(2)}M` : `$${Math.round(Math.abs(n) / 1e3)}K`);
const signed = (n: number) => `${n < 0 ? "−" : "+"}${abs(n)}`;
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const link = "font-medium text-[var(--brand)] hover:underline";

/** Where a loan was voted, and the topic that follows the work. */
function LoanLinks({ loan }: { loan: NewLoan }) {
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
      <Link href={`/town-meeting/${loan.article.meeting}/${loan.article.num}`} className={link}>Town Meeting, Article {loan.article.num}</Link>
      {loan.ballot && <Link href="/elections" className={link}>Ballot question {loan.ballot}</Link>}
      {loan.id === "roads" ? <Link href="#roads-loan" className={link}>Which roads</Link> : loan.topic && <Link href={`/topics/${loan.topic}`} className={link}>Follow the project</Link>}
    </span>
  );
}

const terms = (l: NewLoan) => `${l.amount >= 1e7 ? `$${l.amount / 1e6}M` : abs(l.amount)}${l.years ? ` over ${l.years} years` : ""}`;

/** The general fund's payments from this year to the end of the outlook, one step at a time. */
export function DebtRise({ plan, research }: { plan: MoneyPlan; research: boolean }) {
  const c = plan.capital, d = c.debt_outlook, gf = d.funds[0].values, dp = c.debt_plan, at = (y: number) => gf[d.years.indexOf(y)];
  const next = d.years[0], jump = jumpYear(plan), peak = d.years[gf.indexOf(Math.max(...gf))], last = d.years.at(-1)!;
  const t = c.spend_trend, now = next - 1, paidNow = t.general_fund.debt[t.years.indexOf(now)];
  const inPlan = (v: number[], y: number) => v[dp.years.indexOf(y)];
  const parts = d.jump.parts.map((p) => ({ ...p, value: printedAmount(p.printed) }));
  const jumpRest = at(jump) - at(next) - parts.reduce((s, p) => s + p.value, 0);
  const roadsUp = inPlan(c.roads.payments.total, peak) - inPlan(c.roads.payments.total, jump);
  const otherDown = inPlan(dp.other_total, peak) - inPlan(dp.other_total, jump);
  const early = inPlan(dp.approved_unbonded.values, next) - inPlan(dp.approved_unbonded.values, now);

  const jumpRows: WaterRow[] = [
    { label: `${fy(next)} payments`, value: at(next), total: true },
    ...parts.map((p) => ({ label: p.short, value: p.value, note: p.loan && <>{p.loan.what}: {terms(p.loan)}. <LoanLinks loan={p.loan} /></> })),
    { label: "Everything else", value: jumpRest, note: "The difference between the listed items and the total. The slide doesn't itemize it; interest on older loans falls each year." },
    { label: `${fy(jump)} payments`, value: at(jump), total: true },
  ];
  const peakRows: WaterRow[] = [
    { label: `${fy(jump)} payments`, value: at(jump), total: true },
    { label: "More road stages", value: roadsUp, note: <>The road money is borrowed in stages, and each stage adds a payment. <Link href="#roads-loan" className={link}>See the stages</Link></> },
    { label: "All other loans", value: otherDown, note: "Payments shrink as each loan is paid down, and small ones end." },
    { label: "Change since the plan", value: at(peak) - at(jump) - roadsUp - otherDown, note: "The two rows above are from the March 2026 plan. The December totals climb a little less." },
    { label: `${fy(peak)} payments, the peak`, value: at(peak), total: true },
  ];
  const tab = (a: number, b: number, from: number, to: number) => (
    <span className="block px-1 text-center"><span className="block text-xs font-semibold sm:text-sm">{fy(a)} to {fy(b)}</span><span className="block text-[11px] tabular-nums sm:text-xs">{signed(to - from)}</span></span>
  );
  const fall = (rows: WaterRow[]) => <Waterfall rows={rows} fmt={abs} signed={signed} />;
  return (
    <div>
      <p className="mb-3 text-sm text-stone-600">Payments from the general fund (taxes). Pick a step to see what changes.</p>
      <PickOne label="Step in the debt payments" look="tiles" start="jump" choices={[
        { id: "next", tab: tab(now, next, paidNow, at(next)), panel: (
          <div className="pt-3">
            {fall([
              { label: `${fy(now)} payments`, value: paidNow, total: true },
              { label: "Not itemized", value: at(next) - paidNow, note: <>The committee&apos;s slides don&apos;t break this step down. The March 2026 plan had one large new item for {fy(next)}: {dp.approved_unbonded.label}, up {abs(early)}. {dp.approved_unbonded.since.text} <Source to={citeTo(dp.approved_unbonded.since.cite)} variant="chip" label="School Committee, Dec 9" /> The road program is not in this step yet beyond a short-term note.</> },
              { label: `${fy(next)} payments`, value: at(next), total: true },
            ])}
          </div>) },
        { id: "jump", tab: tab(next, jump, at(next), at(jump)), panel: (
          <div className="pt-3">
            <p className="mb-1 text-sm leading-relaxed text-stone-700">Town Meeting approved these in 2026, but a new loan starts with little or no payment. <strong>{fy(jump)} is the first full year.</strong></p>
            {fall(jumpRows)}
          </div>) },
        { id: "peak", tab: tab(jump, peak, at(jump), at(peak)), panel: (
          <div className="pt-3">
            {fall(peakRows)}
            <p className="mt-2 text-sm leading-relaxed text-stone-700">The town&apos;s finance director at Town Meeting: &ldquo;{c.roads.peak_said.text}&rdquo; <Source to={citeTo(c.roads.peak_said.cite)} variant="chip" label="Town Meeting, April 2026" /> <a href={c.roads.peak_said.video} target="_blank" rel="noreferrer" className={link}>Hear it on video</a></p>
          </div>) },
        { id: "after", tab: tab(peak, last, at(peak), at(last)), panel: (
          <div className="pt-3">
            {fall([
              { label: `${fy(peak)} payments, the peak`, value: at(peak), total: true },
              { label: "Loans paid down", value: at(last) - at(peak), note: "Nothing already approved is left to add, so interest falls and older loans end." },
              { label: `${fy(last)} payments`, value: at(last), total: true },
            ])}
            <p className="mt-2 text-sm leading-relaxed text-stone-700"><strong>This is only what is already approved.</strong> Departments have listed {`$${Math.round(c.bond_plan.total / 1e6)}M`} more, which would come on top. <Link href="/capital#borrowing" className={link}>See the list</Link></p>
          </div>) },
      ]} />
      {research && (
        <p className="mt-3 flex flex-wrap gap-2 text-xs">
          <Source to={citeTo(d.cite)} variant="chip" label="Debt outlook, December 2026" />
          <Source to={citeTo(t.cite)} variant="chip" label={`${fy(now)} payments`} />
          <Source to={citeTo(dp.cite)} variant="chip" label="Debt plan, March 2026" />
        </p>
      )}
    </div>
  );
}

const WORK: { id: RoadKind; label: string; what: string }[] = [
  { id: "rebuild", label: "Rebuilt", what: "Full-depth reconstruction, for the worst roads" },
  { id: "resurface", label: "Resurfaced", what: "Old top layer milled off and repaved" },
  { id: "seal", label: "Sealed", what: "A thin protective coat over the whole road" },
  { id: "crack", label: "Cracks filled", what: "Crack sealing and patching" },
];

function Roads({ list }: { list: string[] }) {
  return (
    <ul className="mt-1 columns-1 gap-x-6 text-sm sm:columns-2">
      {list.map(splitRoad).map((r, i) => <li key={i} className="break-inside-avoid py-0.5 leading-snug text-stone-800">{r.name}{r.part && <span className="text-stone-500">, {r.part}</span>}</li>)}
    </ul>
  );
}

/** The road and sidewalk borrowing: what a stage costs to repay, when each starts, and the roads DPW plans to do each year. */
export function RoadsLoan({ plan, research }: { plan: MoneyPlan; research: boolean }) {
  const r = plan.capital.roads, p = r.payments, years = plan.capital.debt_plan.years, jump = jumpYear(plan);
  const first = plan.capital.debt_outlook.jump.parts.find((x) => x.loan?.id === "roads")!, loan = first.loan!;
  // Equal principal each year plus interest on what is left: how the plan's own rows are built.
  const pay = (amount: number, k: number) => amount / p.term + (amount - (k * amount) / p.term) * (p.rate / 100);
  const interest = (amount: number) => (amount * (p.rate / 100) * (p.term + 1)) / 2;
  const top = Math.max(...p.total), peak = p.total.indexOf(top), stages = [...p.phases.map((x, i) => ({ ...x, label: `Stage ${i + 1}` })), { ...p.sidewalks, label: "Sidewalks" }];
  const SHADE = ["#1f3a5f", "#3f628c", "#5b7ea6", "#84a0bf", "#a3b9d1", "#c99a5b"];
  const thisYear = String(new Date(`${r.status.as_of}T12:00:00`).getFullYear()), house = r.household;
  const two = r.plan.years[0].cost + r.plan.years[1].cost;
  return (
    <div className="space-y-6">
      <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-2 [&>*]:min-w-0">
        <div className="text-[15px] leading-relaxed text-stone-700">
          <p>Town Meeting let the town borrow up to <strong>{abs(r.authorized.roads)}</strong> for roads and <strong>{abs(r.authorized.sidewalks)}</strong> for four sidewalks. It borrows in stages, as the work is done, not all at once.</p>
          <h4 className="mt-4 font-semibold text-stone-900">The first {`$${loan.amount / 1e6}M`}</h4>
          <dl className="mt-1 divide-y divide-stone-100 text-sm">
            {([
              ["First full year", `${fy(jump)}, about ${abs(printedAmount(first.printed))}`],
              ["How long", `${p.term} years, to about ${fy(jump + p.term - 1)}`],
              ["Each year after", `About ${abs((loan.amount / p.term) * (p.rate / 100))} less than the year before`],
              ["Last payment", `About ${abs(pay(loan.amount, p.term - 1))}`],
              ["Interest in all", `About ${abs(interest(loan.amount))}`],
            ] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-1.5"><dt className="text-stone-600">{k}</dt><dd className="text-right tabular-nums text-stone-900">{v}</dd></div>)}
          </dl>
          <p className="mt-2 text-xs text-stone-500">Our arithmetic, from the plan&apos;s {p.term} years at {p.rate}%. The real rate is set when the bonds are sold.</p>
        </div>
        <div>
          <h4 className="font-semibold text-stone-900">Why it keeps climbing to {fy(years[peak])}</h4>
          <p className="text-sm text-stone-600">Yearly payments if every stage goes ahead, as planned in March 2026.</p>
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-600">
            {stages.map((s, i) => <li key={s.label} className="flex items-center gap-1"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SHADE[i] }} />{s.label}</li>)}
          </ul>
          <ul className="mt-2 space-y-1.5 text-sm">
            {years.map((y, i) => (
              <li key={y} className="grid grid-cols-[2.75rem_minmax(0,1fr)_4rem] items-center gap-x-3">
                <span className={i === peak ? "font-semibold text-stone-900" : "text-stone-700"}>{fy(y)}</span>
                <span className="flex h-3.5 overflow-hidden rounded-sm" style={{ width: `${(100 * p.total[i]) / top}%` }} role="img" aria-label={`${fy(y)}: ${stages.filter((s) => s.values[i]).map((s) => `${s.label} ${abs(s.values[i])}`).join(", ")}`}>
                  {stages.map((s, k) => s.values[i] > 0 && <span key={s.label} title={`${s.label}: ${dollars(s.values[i])}`} style={{ width: `${(100 * s.values[i]) / p.total[i]}%`, background: SHADE[k] }} />)}
                </span>
                <span className={`text-right tabular-nums ${i === peak ? "font-semibold" : ""} text-stone-900`}>{abs(p.total[i])}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-stone-700">On a {dollars(house.value)} home, that plan costs about <strong>{dollars(house.values[years.indexOf(jump)])}</strong> in {fy(jump)} and <strong>{dollars(house.values[peak])}</strong> at the {fy(years[peak])} peak. Voters put it outside the <Term k="levy-limit">levy limit</Term>.</p>
          <p className="mt-2 text-xs text-stone-500">The plan had full payments starting in {fy(jump - 1)}. The December 2026 outlook starts them in {fy(jump)}, so these dates may slip a year.</p>
        </div>
      </div>
      <div>
        <h4 className="font-semibold text-stone-900">Which roads, and when</h4>
        <p className="text-sm text-stone-600">DPW&apos;s five-year plan. The town hasn&apos;t said which work the first {`$${loan.amount / 1e6}M`} covers; the first two years of roads come to {abs(two)}.</p>
        <PickOne className="mt-3" label="Year of the road plan" look="names" start={thisYear} choices={r.plan.years.map((y) => ({
          id: String(y.year), tab: String(y.year),
          panel: (
            <div className="pt-3">
              <p className="flex items-baseline justify-between gap-3 border-b border-stone-100 pb-1.5"><span className="font-semibold text-stone-900">{y.year}: planned cost</span><span className="font-display text-xl font-semibold tabular-nums text-[var(--brand-ink)]">{abs(y.cost)}</span></p>
              {String(y.year) === thisYear && (
                <div className="mt-3 rounded-xl bg-stone-50 p-3 text-sm leading-relaxed text-stone-700">
                  <p className="flex items-center gap-1.5 font-medium text-stone-900"><Icon name="Construction" size={15} className="text-[var(--brand)]" />Where it stood on {day(r.status.as_of)}</p>
                  <p className="mt-1">{r.status.done.join(" and ")} were done. The Select Board hired {r.status.paving.contractor} for more paving ({dollars(r.status.paving.amount)}) and {r.status.sidewalks.contractor} for all four sidewalks ({dollars(r.status.sidewalks.amount)}). Both are due by {day(r.status.paving.due)}. {r.status.note}</p>
                  <p className="mt-2 flex flex-wrap gap-2"><Source to={citeTo(r.status.paving.cite)} variant="chip" label="Paving contract" /><Source to={citeTo(r.status.sidewalks.cite)} variant="chip" label="Sidewalk contract" /></p>
                </div>
              )}
              {WORK.slice(0, 2).map((w) => <div key={w.id} className="mt-3"><p className="text-sm"><span className="font-medium text-stone-900">{w.label}</span> <span className="text-stone-500">{w.what} · {abs(y.costs[w.id])}</span></p><Roads list={y[w.id]} /></div>)}
              <More count={y.seal.length + y.crack.length} noun="" label={`Show ${y.seal.length + y.crack.length} more: sealing and crack filling`}>
                {WORK.slice(2).map((w) => <div key={w.id} className="mb-3"><p className="text-sm"><span className="font-medium text-stone-900">{w.label}</span> <span className="text-stone-500">{w.what} · {abs(y.costs[w.id])}</span></p><Roads list={y[w.id]} /></div>)}
              </More>
            </div>
          ),
        }))} />
        <p className="mt-3 text-sm text-stone-600">{r.plan.note}</p>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {loan.topic && <Link href={`/topics/${loan.topic}`} className={link}>Follow the roads and sidewalks topic →</Link>}
          <Link href={`/town-meeting/${loan.article.meeting}/${loan.article.num}`} className={link}>The Town Meeting vote →</Link>
          <Source to={citeTo(r.plan.cite)} variant="chip" label="DPW's road list" />
          <Source to={citeTo(p.cite)} variant="chip" label="Payments by stage" />
          {research && <Source to={citeTo(house.cite)} variant="chip" label="Cost per home" />}
        </p>
      </div>
    </div>
  );
}

/** Approved loans with no full payment yet, so the list of loans being paid off doesn't look complete without them. */
export function StartingLoans({ plan }: { plan: MoneyPlan }) {
  const jump = jumpYear(plan), parts = plan.capital.debt_outlook.jump.parts.filter((p) => p.loan);
  return (
    <div className="rounded-2xl border border-dashed border-[var(--brand)] bg-white p-5">
      <h4 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="CalendarClock" size={16} className="text-[var(--brand)]" />Approved in 2026: first full payment in {fy(jump)}</h4>
      <p className="mt-0.5 text-sm text-stone-600">These aren&apos;t in the list below because the town isn&apos;t paying them down yet. The amount is what each adds to {fy(jump)}.</p>
      <ul className="mt-2 divide-y divide-stone-100">
        {parts.map((p) => (
          <li key={p.loan!.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
            <div className="min-w-0"><p className="font-medium text-stone-900">{p.short}</p><p className="text-xs leading-snug text-stone-500">{p.loan!.what}: {terms(p.loan!)}</p><div className="text-xs"><LoanLinks loan={p.loan!} /></div></div>
            <span className="shrink-0 font-display text-lg font-semibold tabular-nums">{signed(printedAmount(p.printed))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** On a topic page: what the project's loan costs and where the money story is told. Nothing when the topic has no new loan. */
export function TopicLoan({ plan, topicId }: { plan: MoneyPlan | null; topicId: string }) {
  const part = plan?.capital.debt_outlook.jump.parts.find((p) => p.loan?.topic === topicId);
  if (!plan || !part) return null;
  const roads = part.loan!.id === "roads";
  return (
    <Link href={roads ? "/budget#roads-loan" : "/budget#debt-rise"} className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-2.5 shadow-sm hover:bg-stone-50">
      <Icon name="Landmark" size={18} className="shrink-0 text-[var(--brand)]" />
      <span className="min-w-0 flex-1 text-sm text-stone-600"><span className="block font-medium text-[var(--brand)]">{roads ? "What the road borrowing costs, and which roads are next" : "How this loan changes the town's payments"}</span>
        {terms(part.loan!)}. It adds about {abs(printedAmount(part.printed))} to town payments in {fy(jumpYear(plan))}.</span>
      <Icon name="ArrowRight" size={16} className="shrink-0 text-[var(--brand)]" />
    </Link>
  );
}
