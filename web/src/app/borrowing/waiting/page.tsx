import Link from "next/link";
import { Suspense } from "react";
import { citeTo } from "@/components/capital-outlook";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { Term } from "@/components/help";
import { PictureCard } from "@/components/money-pictures";
import { OpenOnHash } from "@/components/open-on-hash";
import { SectionNav } from "@/components/section-nav";
import { Source } from "@/components/source";
import { Empty, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { WaitingTool } from "@/components/waiting-tool";
import { INFLATION } from "@/lib/borrowing";
import { amountOf } from "@/lib/borrowing-shared";
import { usd } from "@/lib/fmt";
import { cpiForYear } from "@/lib/inflation";
import { getAverageHome, getOutlook } from "@/lib/money";
import { getMoneyPlan, type WaitPick } from "@/lib/money-plan";
import { getView } from "@/lib/view";
import { compare, shareNeeded } from "@/lib/waiting-shared";
import { Chapter, Panel } from "../../schools/parts";

export const metadata = { title: "What does waiting cost?" };

const link = "font-medium text-[var(--brand)] hover:underline";
const pct = (n: number) => `${Number(n.toFixed(1))}%`;
const m = (n: number) => `$${(Math.abs(n) / 1e6).toFixed(1)}M`;
const growthOf = (a: number, b: number, years: number) => 100 * ((b / a) ** (1 / years) - 1);

/** Build now, or wait for state money or a better year? One project at a time, then the evidence behind each slider. Design: docs/cost-of-waiting-design.md. */
export default function WaitingPage({ searchParams }: PageProps<"/borrowing/waiting">) {
  return (
    <div>
      <FamilyHead family="money" at="/borrowing" className="pb-2" name="What does waiting cost?" line="Build now, or wait for state money or a better year?" />
      <Suspense fallback={<Loading />}><Story searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Story({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, view, home] = await Promise.all([searchParams, getView(), getAverageHome()]);
  const plan = getMoneyPlan(), o = getOutlook(), w = plan?.capital.waiting, research = view === "research";
  if (!plan || !w || !o || !home) return <Empty>The data for this page isn&apos;t loaded.</Empty>;
  const pr = plan.capital.proposed, listed = w.projects.flatMap((id) => pr.projects.find((p) => p.id === id) ?? []);
  const perHome = home.value / (o.assessedThousands[o.last] * 1000);
  const first = listed.some((p) => p.id === sp.project) ? String(sp.project) : listed[0].id;
  const lead = listed.find((p) => p.id === w.opens.project)!, cost = amountOf(lead), wait = w.opens.later - w.opens.now;
  const price = (id: string) => w.price.find((x) => x.id === id)!, share = (id: string) => w.share.find((x) => x.id === id)!;
  const at = (g: number, s: number) => compare({ cost, years: wait, growth: g, share: s }, INFLATION);
  const draft = share("draft").pct, last = share("last").pct, mid = price("national").pct;
  const idx = w.index.values, years = Object.keys(idx).map(Number), to = years[years.length - 1], ten = growthOf(idx[to - 10], idx[to], 10), five = growthOf(idx[to - 5], idx[to], 5);
  const cpi = growthOf(cpiForYear(to - 10)!, cpiForYear(to)!, 10), counted = w.counted;
  const cost10 = (n: number) => 100 * (1 + n / 100) ** 10;
  const nav = [{ id: "try", label: "Try it" }, { id: "answer", label: "Neary, side by side" }, { id: "prices", label: "Building prices" }, { id: "state", label: "What the state pays" }, { id: "else", label: "What else waiting costs" }, { id: "method", label: "Our math" }];
  return (
    <>
      <OpenOnHash />
      <SectionNav items={nav} />
      <div className="space-y-12 pt-4">
        <div className="scroll-mt-28 space-y-3" id="try">
          <PictureCard id="try-title" icon="Hourglass" title="Build now, or wait?">
            <WaitingTool key={first} first={first} projects={listed.map((p) => ({ id: p.id, name: p.name, cost: amountOf(p), term: p.term, aided: !!p.aid, note: p.options?.[0].note ?? "The cost in the town's ten-year plan." }))}
              prices={w.price} shares={w.share} extras={w.extras} start={w.start} opens={w.opens} inflation={INFLATION} rate={pr.rate} perHome={perHome} />
          </PictureCard>
          <p className="max-w-3xl text-xs leading-relaxed text-stone-500">Our estimate, not a town forecast. It compares dollars only. It can&apos;t say what a better building is worth, or what years in the old one cost the children in it. <a href="#method" className={link}>How we worked it out</a></p>
        </div>

        <Chapter id="answer" title="Is state money the better deal for Neary?"
          answer={<>It depends mostly on how much the state would really pay. Near <strong>{pct(draft)}</strong>, rising prices eat up the help, in plain dollars. Near <strong>{pct(last)}</strong>, waiting still comes out cheaper for the town.</>}>
          <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="lg:col-span-7">
              <Panel icon="Scale" title={`What the town pays if it waits ${wait} years`} note={`Against ${usd(cost)} to build now with town money. Not counting other costs of waiting.`}>
                <div className="overflow-x-auto"><table className="w-full text-sm tabular-nums">
                  <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-600"><th scope="col" className="py-2 pr-3 font-medium">Building prices rise</th>{[draft, last].map((s) => <th key={s} scope="col" className="py-2 pl-3 text-right font-medium">State pays {pct(s)}</th>)}</tr></thead>
                  <tbody>{w.price.map((g) => (
                    <tr key={g.id} className="border-b border-stone-100 align-top"><th scope="row" className="py-2.5 pr-3 text-left font-normal"><span className="font-semibold text-stone-900">{pct(g.pct)} a year</span><span className="block text-xs text-stone-600">{g.label}</span></th>
                      {[draft, last].map((s) => { const r = at(g.pct, s); return <td key={s} className="py-2.5 pl-3 text-right"><span className="font-semibold text-stone-900">{m(r.town)}</span><span className="block text-xs text-stone-700">{m(r.diff)} {r.diff > 0 ? "more" : "less"}</span><span className="block text-xs text-stone-500">today&apos;s money: {m(r.realDiff)} {r.realDiff > 0 ? "more" : "less"}</span></td>; })}</tr>))}</tbody>
                </table></div>
                <p className="mt-3 text-sm leading-relaxed text-stone-700">If the state says no after all that, the town pays the whole higher price: {m(at(mid, 0).price)} at {pct(mid)} a year.</p>
              </Panel>
            </div>
            <div className="space-y-4 lg:col-span-5">
              <Panel icon="CalendarClock" title="Why six years?">
                <p className="text-sm leading-relaxed text-stone-700">With town money, the designers expect work to start in June 2028 and the school to open in {w.opens.now}. The superintendent&apos;s model of the state route opens it in <strong>{w.opens.later}</strong>. If the state says no the first time, that becomes <strong>{w.opens.second_try}</strong>, because it takes applications every two years.</p>
                <p className="mt-2 flex flex-wrap gap-2"><a href="https://www.youtube.com/watch?v=QdzU1T7dKiU&t=4250s" className={`text-xs ${link}`}>Hear the 2028 start</a><a href="https://www.youtube.com/watch?v=T0wz6L1UDBc&t=5201s" className={`text-xs ${link}`}>Hear the 2035 and 2037 dates</a></p>
              </Panel>
              <Panel icon="Banknote" title="Don't we already pay for the state's program?">
                <p className="text-sm leading-relaxed text-stone-700">Yes. One penny of the state sales tax goes to the <Term k="msba">MSBA</Term>, so people here help pay for other towns&apos; schools either way. If Southborough doesn&apos;t apply, that money goes to other districts. That is a fair reason to want some back. But it doesn&apos;t change the sums above: the sales tax is the same whichever way the town builds.</p>
                {research && <p className="mt-2 text-xs"><a href={w.suburbs.href} className={link}>How the program is funded (MassINC, 2025, page 19)</a></p>}
              </Panel>
            </div>
          </div>
        </Chapter>

        <Chapter id="prices" title="How fast do building prices rise?"
          answer={<>Faster than other prices. U.S. school building prices rose <strong>{pct(ten)} a year</strong> from {to - 10} to {to}, against {pct(cpi)} for prices in general. School projects in Massachusetts have climbed faster still.</>}>
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Panel icon="TrendingUp" title="What $100 of work costs ten years later" note="If each rate kept up for ten years">
              <ul className="space-y-3 text-sm">{[{ label: "Prices in general", note: `U.S. consumer prices, ${to - 10} to ${to}`, pct: cpi, href: "https://www.bls.gov/cpi/" } as Pick<WaitPick, "label" | "note" | "pct" | "href" | "cite">, ...w.price, { label: "Massachusetts schools, per square foot", note: `From $${w.state_cost.low} in ${w.state_cost.from} to $${w.state_cost.high} in ${w.state_cost.to}. Newer schools also hold more: labs, air systems, stricter energy rules.`, pct: w.state_cost.pct, href: w.state_cost.href }].map((g, i) => (
                <li key={i}>
                  <p className="flex items-baseline justify-between gap-3"><span className="font-medium text-stone-900">{g.label}</span><span className="shrink-0 tabular-nums"><strong>${Math.round(cost10(g.pct))}</strong> <span className="text-stone-600">at {pct(g.pct)}</span></span></p>
                  <span aria-hidden className="mt-1 flex h-3 rounded-sm bg-stone-100"><span className="bg-[#1f3a5f]" style={{ width: `${(100 / cost10(w.state_cost.pct)) * 100}%` }} /><span className="bg-[#c99a5b]" style={{ width: `${((cost10(g.pct) - 100) / cost10(w.state_cost.pct)) * 100}%` }} /></span>
                  <p className="mt-0.5 text-xs leading-snug text-stone-600">{g.note}{research && <> {g.cite ? <Link href={g.cite.href} className={link}>Source</Link> : <a href={g.href} className={link}>Source</a>}</>}</p>
                </li>))}</ul>
              <p className="mt-3 flex flex-wrap gap-x-4 text-xs text-stone-600"><span><span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#1f3a5f]" />$100 today</span><span><span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#c99a5b]" />added in ten years</span></p>
            </Panel>
            <div className="space-y-4">
              <Panel icon="Construction" title="Is the town's 4% too low?">
                <p className="text-sm leading-relaxed text-stone-700">It is a little under the ten-year record for U.S. school buildings ({pct(ten)}), and well under the last five years ({pct(five)}), when prices jumped after the pandemic. It is also under what the state projected for Massachusetts projects ({pct(price("state").pct)}).</p>
                <p className="mt-2 text-sm leading-relaxed text-stone-700">We found no index for the Southborough area alone. The Massachusetts figures are the closest, but they mix higher prices with bigger and better-equipped schools. A renovation like Neary&apos;s may not follow them.</p>
              </Panel>
              <Fold sub id="by-year" title="The index, year by year" gist={`${years[0]} to ${to}`} open={research}>
                <table className="w-full max-w-sm text-sm tabular-nums"><thead><tr className="border-b border-stone-200 text-xs text-stone-600"><th scope="col" className="py-1 text-left font-medium">December</th><th scope="col" className="text-right font-medium">Index</th><th scope="col" className="text-right font-medium">Change</th></tr></thead>
                  <tbody>{years.map((y, i) => <tr key={y} className="border-b border-stone-100"><td className="py-1">{y}</td><td className="text-right">{idx[y].toFixed(1)}</td><td className="text-right">{i ? `${((idx[y] / idx[years[i - 1]] - 1) * 100).toFixed(1)}%` : ""}</td></tr>)}</tbody></table>
                <p className="mt-2 text-xs text-stone-600">New school building construction, U.S. Bureau of Labor Statistics. <a href={w.index.href} className={link}>Source</a></p>
              </Fold>
            </div>
          </div>
        </Chapter>

        <Chapter id="state" title="How much would the state really pay?"
          answer="Less than its headline rate. The state pays its rate only on the costs it accepts, and it caps those. We found no worked-out figure for this Neary plan yet.">
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Panel icon="Calculator" title="Neary: from the headline rate to a likely one">
              <ul className="space-y-3 text-sm">
                <Rate label="Southborough's base rate" value={w.base.pct} note="Before any costs are left out, from the 2025 project." />
                <Rate label="The 2025 plan, a new school" value={last} note="What the state's $35.3M grant came to, out of $108.5M. Town Meeting voted it down in May 2025." />
                <Rate label="The superintendent's draft" value={draft} note="For a renovation. He called it very conservative, and said a number above 18% is probably wise." />
              </ul>
              <p className="mt-3 text-sm leading-relaxed text-stone-700">Across Massachusetts suburbs, the formula promised {w.suburbs.formula}% on average and the state paid {w.suburbs.paid}%, a gap of {w.suburbs.formula - w.suburbs.paid} points. The same gap would put Southborough near {Math.round(w.base.pct - (w.suburbs.formula - w.suburbs.paid))}%. But a note in the town&apos;s own 2025 study expects a renovation to get a smaller share than a new school.</p>
              <p className="mt-3 flex flex-wrap gap-2"><Source to={citeTo(share("last").cite!)} variant="chip" label="2025 plan" /><Source to={citeTo(share("draft").cite!)} variant="chip" label="School Committee, Nov 9" />{research && <a href={w.suburbs.href} className={`text-xs ${link}`}>Suburbs, 2008 to 2024</a>}</p>
            </Panel>
            <Panel icon="TrendingUp" title="The part of a project the state counts" note="Share of the average project's budget, before the rate is applied">
              <ol className="flex items-end gap-1.5" aria-label="Percent counted by year">{counted.years.map((y, i) => (
                <li key={y} className="flex flex-1 flex-col items-center text-xs tabular-nums text-stone-700"><span>{counted.values[i]}</span><span aria-hidden className="w-full rounded-t-sm bg-[#5b7ea6]" style={{ height: counted.values[i] * 1.5 }} /><span className="mt-1 text-stone-500">&rsquo;{String(y).slice(2)}</span></li>))}</ol>
              <p className="mt-3 text-sm leading-relaxed text-stone-700">It fell from {counted.values[0]}% in {counted.years[0]} to {counted.values[counted.values.length - 1]}% in {counted.years[counted.years.length - 1]}, as building costs outran the state&apos;s cap. Since then the state has raised its cap a lot, from ${w.limit.from} to ${w.limit.to} a square foot by {w.limit.when}, so the share may have recovered. We found no newer figure.</p>
              {research && <p className="mt-2 flex flex-wrap gap-x-4 text-xs"><a href={price("state").href} className={link}>State memo, December 2022</a><a href={w.limit.href} className={link}>State memo, August 2025</a></p>}
            </Panel>
          </div>
          <div className="mt-4"><Panel icon="Scale" title="How much state money makes waiting pay?" note="The share of the whole cost the state must cover for the town to break even, in plain dollars">
            <div className="overflow-x-auto"><table className="w-full max-w-2xl text-sm tabular-nums"><thead><tr className="border-b border-stone-200 text-xs text-stone-600"><th scope="col" className="py-2 text-left font-medium">If the town waits</th>{w.price.map((g) => <th key={g.id} scope="col" className="py-2 pl-3 text-right font-medium">Prices up {pct(g.pct)}</th>)}</tr></thead>
              <tbody>{[2, 4, 6, 8, 10].map((y) => <tr key={y} className={`border-b border-stone-100 ${y === wait ? "bg-stone-50 font-semibold" : ""}`}><th scope="row" className="py-2 text-left font-normal">{y} years{y === wait && ", Neary's first try"}{y === w.opens.second_try - w.opens.now && ", Neary's second"}</th>{w.price.map((g) => <td key={g.id} className="py-2 pl-3 text-right">{pct(shareNeeded(y, g.pct))}</td>)}</tr>)}</tbody></table></div>
          </Panel></div>
        </Chapter>

        <Chapter id="else" title="What else does waiting cost?"
          answer="An old building still needs upkeep while the town waits. For Neary there is no current figure, so these start unticked in the tool above.">
          <div className="grid items-start gap-4 md:grid-cols-3 [&>*]:min-w-0">
            {w.extras.map((x) => <Panel key={x.id} icon={x.id === "repairs" ? "Hammer" : "FileText"} title={x.label}>
              <p className="font-display text-2xl font-semibold tabular-nums text-[var(--brand-ink)]">{m(x.amount)}</p><p className="mt-1 text-sm leading-relaxed text-stone-700">{x.note}</p>
              <p className="mt-2 flex flex-wrap gap-2"><Source to={citeTo(x.cite)} variant="chip" />{x.video && <a href={x.video} className={`text-xs ${link}`}>Hear it</a>}</p></Panel>)}
            <Panel icon="CircleHelp" title="What has no price yet">
              <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-stone-700">
                <li>A ten-year plan of phased repairs. The designers showed one in August 2026, without costs. <Link href="/meetings/469?item=4#item-4" className={link}>Meeting</Link></li>
                <li>Something failing before its turn.</li><li>More years in a building without sprinklers or full accessibility.</li><li>The state asking for a different design, or saying no.</li>
              </ul>
            </Panel>
          </div>
          <p className="mt-4 text-sm"><Link href="/capital#put-off" className={link}>What the town has put off before, and what came back at a higher cost →</Link></p>
        </Chapter>

        <Chapter id="method" title="How did we work this out?" answer="One project, built now or later, with the same building at the end.">
          <ul className="max-w-3xl list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-stone-700">
            <li>The later price is today&apos;s price raised by the yearly rate, year on year. The state&apos;s part is a percent of that <em>later</em> price, so its help grows with the cost.</li>
            <li>The Neary estimate already includes price growth up to a June 2028 start. The wait is counted from there, so nothing is counted twice.</li>
            <li>The {usd(cost)} leaves out the new roof, which is paid for separately.</li>
            <li>Waiting isn&apos;t only about the price tag. In today&apos;s money, we take off {INFLATION}% a year for prices in general. When that changes the answer, the tool says so.</li>
            <li>Other costs of waiting are added in today&apos;s dollars. We assume the state shares none of them.</li>
            <li>For other projects the cost is the one in the town&apos;s ten-year plan, and no state money is counted until you add some. Vehicles and equipment are left out, because building prices don&apos;t describe them.</li>
            <li>The home payment uses the town&apos;s planning rate of {pr.rate}% and today&apos;s homes for both choices. Interest rates may be different by then.</li>
            <li>We found no record of whether the boards decided in December to apply to the state. <Link href="/topics/neary-school-project#decided" className={link}>Both sides of that question</Link></li>
            <li>What you pick here stays in your browser.</li>
          </ul>
        </Chapter>
        <SimpleFoot research={research} />
      </div>
    </>
  );
}

function Rate({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <li>
      <p className="flex items-baseline justify-between gap-3"><span className="font-medium text-stone-900">{label}</span><strong className="tabular-nums">{pct(value)}</strong></p>
      <span aria-hidden className="mt-1 block h-3 rounded-sm bg-stone-100"><span className="block h-full rounded-sm bg-[#1f3a5f]" style={{ width: `${(value / 60) * 100}%` }} /></span>
      <p className="mt-0.5 text-xs leading-snug text-stone-600">{note}</p>
    </li>
  );
}
