import Link from "next/link";
import { Suspense } from "react";
import { BorrowingPlanner, type Mode } from "@/components/borrowing-planner";
import { citeTo } from "@/components/capital-outlook";
import { DebtRise, RoadsLoan, StartingLoans } from "@/components/debt-rise";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { Term } from "@/components/help";
import { OpenOnHash } from "@/components/open-on-hash";
import { SectionNav } from "@/components/section-nav";
import { Source } from "@/components/source";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TopicSteps } from "@/components/topic-steps";
import { Empty, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { Icon } from "@/components/visual";
import { approvedLongRun, approvedPayments, categories, categoryOf, INFLATION, pastItems, pastPayments, unlockedLoans } from "@/lib/borrowing";
import { amountOf, firstYear } from "@/lib/borrowing-shared";
import { usd } from "@/lib/fmt";
import { getAverageHome, getDebt, getOutlook } from "@/lib/money";
import { getMoneyPlan, type Payer } from "@/lib/money-plan";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";
import { Chapter, Panel } from "../schools/parts";
import { soonest, todayHere } from "../schools/shared";
import { Loans } from "./loans";
import { Rates } from "./rates";

export const metadata = { title: "Borrowing" };

const fy = (y: number) => `FY${String(y).slice(2)}`;
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const link = "font-medium text-[var(--brand)] hover:underline";

/** Loans that taxes don't repay, by who does. */
const OTHERS: { pays: Payer; icon: IconName; title: string; note: string }[] = [
  { pays: "water", icon: "Droplets", title: "Water users", note: "Repaid through water bills, not taxes." },
  { pays: "cpa", icon: "Trees", title: "Community Preservation money", note: "A separate surcharge on the tax bill, with some state money." },
  { pays: "ambulance", icon: "HeartPulse", title: "Ambulance bills", note: "Repaid from what the town charges for ambulance trips." },
];

const PATH: { icon: IconName; title: string; text: React.ReactNode }[] = [
  { icon: "ListChecks", title: "Asked for", text: <>A department or the School Committee asks. The capital committee reviews the list each fall. <Link href="/capital" className={link}>This year&apos;s list</Link></> },
  { icon: "Landmark", title: "Town Meeting", text: <>Two thirds of the voters in the hall must say yes to borrowing. <Link href="/learn/town-meeting" className={link}>How it works</Link></> },
  { icon: "Vote", title: "The ballot, for the biggest", text: <>To raise taxes above the limit until the loan is repaid, a majority must also agree at an election. This is a <Term k="debt-exclusion">debt exclusion</Term>. Without it, the payments must fit in the regular budget.</> },
  { icon: "Banknote", title: "Borrowed, then repaid", text: <>The town sells bonds as the work goes on. The first full payment usually comes a year or more after the vote.</> },
];

/**
 * What the town owes, what it has approved, and what could come next. The planner is the first screen: the yearly payments
 * with nothing new, with the likely votes, or with everything. Design: docs/borrowing-design.md; layout: docs/visual-language.md §19.
 */
export default function BorrowingPage({ searchParams }: PageProps<"/borrowing">) {
  return (
    <div>
      <FamilyHead family="money" at="/borrowing" className="pb-2" name="Borrowing" line="What the town owes, what it has approved, and what could come next." />
      <Suspense fallback={<Loading />}><Story searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Story({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, view, home, scores] = await Promise.all([searchParams, getView(), getAverageHome(), getTopicScores()]);
  const plan = getMoneyPlan(), debt = getDebt(), o = getOutlook(), research = view === "research";
  if (!plan || !o || !home) return <Empty>The borrowing data isn&apos;t loaded.</Empty>;
  const c = plan.capital, { years, values } = approvedPayments(plan), pr = c.proposed;
  const long = approvedLongRun(plan, debt), past = await pastPayments(years[0]);
  const taxed = pr.projects.filter((p) => p.pays === "general"), likely = taxed.filter((p) => p.likely), sum = (ps: typeof taxed) => ps.reduce((s, p) => s + amountOf(p), 0);
  const peak = values.indexOf(Math.max(...values)), owed = (debt?.active ?? []).reduce((s, r) => s + (r.balance ?? 0), 0);
  // One tax base for every year shown: the newest in the town's own outlook. A growing town would make later years a little cheaper.
  const perDollar = 1 / (o.assessedThousands[o.last] * 1000);
  const start: Mode = sp.plan === "none" || sp.plan === "all" ? sp.plan : "likely";
  const ids = new Set([...pr.projects.map((p) => p.topic), ...c.debt_outlook.jump.parts.map((p) => p.loan?.topic)]);
  const topics = scores.filter((t) => t.status !== "closed" && ids.has(t.topic_id));
  const cards = await getTopicCards(topics), deciding = soonest(topics.map((topic) => ({ topic })), cards, 3, todayHere());
  const nav = [{ id: "plans", label: "What could happen" }, { id: "approved", label: "Already approved" }, { id: "roads-loan", label: "Roads" }, { id: "debt", label: "Each loan" },
    { id: "rates", label: "Interest rates" }, { id: "others", label: "Not from taxes" }, { id: "how", label: "How it's approved" }, { id: "method", label: "Our math" }];
  return (
    <>
      <OpenOnHash />
      <SectionNav items={nav} />
      <div className="space-y-12 pt-4">
        <div id="plans" className="scroll-mt-28 space-y-4">
          <BorrowingPlanner past={past} years={long.years} base={long.values} printedTo={long.printedTo} cats={categories(plan)} items={{ ...pastItems(plan, debt, past), ...long.items }} inflation={INFLATION} projects={taxed} aid={pr.aid} assumed={pr.rate} unlocked={unlockedLoans(plan)} start={start}
            home={{ value: home.value, perDollar, fy: home.fy }} />
          <StatStrip>
            <Stat icon="Banknote" label={`Payments, ${fy(years[0])}`} value={usd(values[0])} note="From taxes, this year" href="#approved" />
            <Stat icon="TrendingUp" label="Approved peak" value={usd(values[peak])} note={`In ${fy(years[peak])}, with nothing new`} href="#debt-rise" />
            {owed > 0 && <Stat icon="Landmark" label="Still owed" value={usd(owed)} note="On loans repaid from taxes, our estimate" href="#debt" />}
            <Stat icon="Vote" label="Likely votes" value={usd(sum(likely))} note={`${likely.length} projects, before any state aid`} href="#projects" />
            <Stat icon="ListChecks" label="Everything listed" value={usd(sum(taxed))} note={`${taxed.length} projects, before any state aid`} href="#projects" />
          </StatStrip>
          <p className="max-w-3xl text-xs leading-relaxed text-stone-500">
            An estimate, not a town forecast. New loans start at {pr.rate}%, the town&apos;s planning rate. We take {Math.round(pr.aid.repair.pct)}% state aid off {taxed.filter((p) => p.aid).length} school repair projects, which the state has not approved. No aid is taken off the Neary School. Project costs and dates are the town&apos;s early figures and will change. <a href="#method" className={link}>How we worked it out</a>
          </p>
          <p className="text-sm"><Link href="/borrowing/waiting" className={link}>Build now, or wait for state money? See what waiting costs →</Link></p>
        </div>

        <Chapter id="approved" title="What has the town already agreed to pay?"
          answer={<>Payments go from <strong>{usd(values[0])}</strong> this year to <strong>{usd(values[peak])}</strong> in {fy(years[peak])}, even if nothing else is approved. Most of the rise is roads and sidewalks. Then they fall as loans are paid off.</>}>
          <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="lg:col-span-7"><Panel id="debt-rise" icon="TrendingUp" title="Why the payments rise, then fall"><DebtRise plan={plan} research={research} /></Panel></div>
            <div className="lg:col-span-5"><TopicSteps title="Where these projects stand" topics={deciding} cards={cards} empty="No open topics about these projects." stacked /></div>
          </div>
          <div className="mt-4"><Panel id="roads-loan" icon="Construction" title="The biggest new loan: roads and sidewalks"><RoadsLoan plan={plan} research={research} /></Panel></div>
          {debt && (
            <div className="mt-3">
              <Fold sub id="debt" title="Each loan the town is paying off" gist={`${debt.projects.length} projects, ${usd(debt.active.reduce((t, r) => t + r.payment, 0))} this year`} open={research}>
                <div className="mb-4"><StartingLoans plan={plan} /></div>
                <Loans debt={debt} o={o} home={home} research={research} cats={categories(plan)} catOf={(n) => categoryOf(plan, n)} />
              </Fold>
            </div>
          )}
        </Chapter>

        <Chapter id="rates" title="What do interest rates change?"
          answer={<>A bond&apos;s rate is set when the town borrows, and then it stays put. So today&apos;s rates don&apos;t change old loans. They do change every loan the town hasn&apos;t taken yet.</>}>
          <Rates plan={plan} perDollar={perDollar} homeValue={home.value} loans={[...taxed.filter((p) => p.options).map((p) => ({ id: p.id, label: `${p.name}, ${usd(amountOf(p))} over ${p.term} years`, amount: amountOf(p), term: p.term })),
            { id: "roads", label: `Roads and sidewalks, ${usd(c.roads.authorized.roads + c.roads.authorized.sidewalks)} over ${c.roads.payments.term} years`, amount: c.roads.authorized.roads + c.roads.authorized.sidewalks, term: c.roads.payments.term }]} />
        </Chapter>

        <Chapter id="others" title="What would be repaid another way?"
          answer="These projects are on the same ten-year list, but something other than property taxes would repay them. They are not in the picture above.">
          <div className="grid items-start gap-4 md:grid-cols-3 [&>*]:min-w-0">
            {OTHERS.map((g) => { const ps = pr.projects.filter((p) => p.pays === g.pays); return ps.length > 0 && (
              <Panel key={g.pays} icon={g.icon} title={g.title} note={g.note}>
                <ul className="divide-y divide-stone-100 text-sm">
                  {ps.map((p) => (
                    <li key={p.id} className="py-2">
                      <p className="flex items-baseline justify-between gap-3"><span className="text-stone-900">{p.name}</span><span className="shrink-0 font-semibold tabular-nums">{usd(p.amount)}</span></p>
                      <p className="mt-0.5 text-xs leading-snug text-stone-500">Payments from {fy(firstYear(p))}. {p.why} <Link href={p.cite.href} className={link}>Source</Link>{p.topic && <> · <Link href={`/topics/${p.topic}`} className={link}>Follow it</Link></>}</p>
                    </li>
                  ))}
                </ul>
              </Panel>); })}
          </div>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-stone-700">Southborough also pays a share of Algonquin Regional High School&apos;s loans. That is billed through the regional school assessment and is not counted here. <Link href="/schools/algonquin" className={link}>Algonquin&apos;s page →</Link></p>
        </Chapter>

        <Chapter id="how" title="How does borrowing get approved?" answer="Being on the ten-year list is only the first step. Voters decide, sometimes twice.">
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PATH.map((s, i) => (
              <li key={s.title} className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="flex items-center gap-2 font-semibold text-stone-900"><Icon name={s.icon} size={16} className="shrink-0 text-[var(--brand)]" />{i + 1}. {s.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-stone-700">{s.text}</p>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm"><Link href="/elections" className={link}>Past ballot questions →</Link></p>
        </Chapter>

        <Chapter id="method" title="How did we work this out?" answer={<>The town prints what it has approved. What new loans would add is our arithmetic. Checked against the record on {day(plan.as_of)}.</>}>
          <div className="grid items-start gap-4 md:grid-cols-2 [&>*]:min-w-0">
            <Panel icon="FileText" title="What comes from the town">
              <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-stone-700">
                <li>Approved payments by year: the capital committee&apos;s December 2026 outlook. The reasons they change come mostly from the finance director&apos;s March 2026 plan, so what doesn&apos;t match is shown as &ldquo;Not itemized&rdquo;.</li>
                <li>The projects, their costs and the year each would be borrowed: the capital committee&apos;s ten-year plan. Neary uses the newer December estimate.</li>
                <li>The {pr.rate}% interest rate and equal yearly principal: the finance director&apos;s own example.</li>
              </ul>
              <p className="mt-3 flex flex-wrap gap-2"><Source to={citeTo(c.debt_outlook.cite)} variant="chip" label="Approved debt" /><Source to={citeTo(c.debt_plan.cite)} variant="chip" label="March plan" /><Source to={citeTo(c.bond_plan.cite)} variant="chip" label="Ten-year list" /><Source to={citeTo(pr.rate_cite)} variant="chip" label="Rate" /></p>
            </Panel>
            <Panel icon="Scale" title="What we assumed">
              <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-stone-700">
                <li>Payments are grouped by what the money is for. That grouping is ours. FY23 to this year use the town budget&apos;s loan-by-loan figures. For later years the town prints only totals, so we split them: today&apos;s loans and the 2026 loans on their own terms, and the Neary roof and culverts as the March plan had them. What that doesn&apos;t explain is shown as &ldquo;Not broken down&rdquo;. Before FY23 we have totals only.</li>
                <li>The first full payment comes the year after the bond, as it did for the 2026 loans.</li>
                <li>A school renovation is repaid over 30 years, a roof over 25, building systems over 20, trucks over 10, and radios and gear over 5.</li>
                <li>Past years are what the town reported to the state. We took out what the state paid toward old school loans, which the record gives for FY03 to FY05 and FY18 to FY23. For FY06 to FY17 the split isn&apos;t on file. A home&apos;s share in a past year uses that year&apos;s average tax bill.</li>
                <li>After {fy(long.printedTo)} the approved payments are our estimate. Loans being repaid now keep their yearly principal, the 2026 loans run 20 or 25 years, and we treat the rest as one 20-year loan.</li>
                <li>Inflation uses the U.S. consumer price index for past years and {INFLATION}% a year from {fy(years[0])} on, which you can change for later years.</li>
                <li>Change the interest rate and every new loan follows, except one you gave its own rate. Approved loans still open to change are the roads, the Trottier roof and the Finn floors ({usd(unlockedLoans(plan).reduce((s, l) => s + l.amount, 0))}). We found no record that they have been sold as long-term bonds. Smaller ones are left out.</li>
                <li>25% less and 25% more are our round numbers, for trying out a cost. They are not the town&apos;s range. Delaying a project moves its payments and keeps its cost the same. <Link href="/borrowing/waiting" className={link}>What waiting does to the price</Link></li>
                <li>Later projects are at today&apos;s listed cost, with no price increases added. </li>
                <li>State aid: the schools&apos; ten-year plan marks {taxed.filter((p) => p.aid).length} projects as eligible for the <Term k="msba">MSBA</Term>&apos;s repair program: {taxed.filter((p) => p.aid).map((p) => p.name).join("; ")}. We take off {pr.aid.repair.pct}%, the rate the Trottier roof got. The state pays only on costs it accepts, so the real share would likely be a little lower. <Link href={pr.aid.repair.links[0].cite!.href} className={link}>Trottier&apos;s grant</Link> · <Link href={pr.aid.repair.links[1].cite!.href} className={link}>The schools&apos; plan</Link></li>
                <li>Neary counts no state aid, because we found none in the plan so far. You can try {pr.aid.core.pct}%, the figure in the superintendent&apos;s draft for the slower state route, or the repair program&apos;s rate. <Link href={pr.aid.core.links[0].cite!.href} className={link}>The November 9 meeting</Link> · <Link href="/topics/neary-school-project#decided" className={link}>Both sides of the question</Link></li>
                <li>Town Meeting votes on a project&apos;s whole cost even when state aid is expected. The aid lowers what the town borrows for the long term. Other grants and donations would lower it too, and you can add them.</li>
                <li>Your home&apos;s share uses one town-wide value for every year: {usd(o.assessedThousands[o.last] * 1000)}, from the {fy(o.years[o.last])} outlook.</li>
                <li>Loans inside the levy limit compete with other spending instead of raising the bill on their own.</li>
              </ul>
            </Panel>
          </div>
        </Chapter>
        <SimpleFoot research={research} />
      </div>
    </>
  );
}
