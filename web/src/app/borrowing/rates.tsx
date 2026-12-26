import Link from "next/link";
import { RateLab } from "@/components/rate-lab";
import { Icon } from "@/components/visual";
import type { MoneyPlan } from "@/lib/money-plan";
import type { IconName } from "@/lib/visual";
import { Panel } from "../schools/parts";

const link = "font-medium text-[var(--brand)] hover:underline";
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1 ${link}`}>{children}<Icon name="ExternalLink" size={11} /></a>;
const LAW = "https://malegislature.gov/Laws/GeneralLaws/PartI/TitleVII/Chapter44", STATE = "https://www.mass.gov/info-details/understanding-municipal-debt";

/** How a rate is set, whether it moves, refinancing and waiting; then rates on record beside the one the town plans with, and a loan to try. */
export function Rates({ plan, perDollar, homeValue, loans }: { plan: MoneyPlan; perDollar: number; homeValue: number; loans: { id: string; label: string; amount: number; term: number }[] }) {
  const r = plan.capital.rates, assumed = plan.capital.proposed.rate, top = Math.max(assumed, ...r.seen.map((s) => s.rate));
  const facts: { icon: IconName; q: string; a: React.ReactNode; src: React.ReactNode }[] = [
    { icon: "CalendarDays", q: "When is the rate set?", a: <>On the day the town borrows, not the day voters approve. Investment firms bid, and the lowest cost wins. Algonquin&apos;s athletic complex bonds drew nine bids in June 2026.</>, src: <Out href={r.sale_video}>The school committee&apos;s report</Out> },
    { icon: "Pin", q: "Can it change later?", a: <>Not on a bond. The rate is fixed for as long as the loan lasts. If the town borrows in 2031 and rates are 2 points higher, it pays the higher rate every year, unless it refinances.</>, src: <Out href={STATE}>State guide to town debt</Out> },
    { icon: "Undo2", q: "Can the town refinance?", a: <>Usually, starting about 10 years in. It helps only if rates have dropped. State law generally bars a swap that costs more in today&apos;s dollars, or one that stretches the debt past its legal limit. Algonquin refinanced in 2018, at 2.39%.</>,
      src: <><Out href="https://www.gfoa.org/materials/refunding-municipal-bonds">Finance officers&apos; guide</Out> · <Out href={`${LAW}/Section21A`}>State law</Out> · <Link href={r.refinanced.href} className={link}>Algonquin</Link></> },
    { icon: "Hourglass", q: "Can it wait for a better rate?", a: <>For a while. It can use short-term notes first, which usually cost less. But notes come due, and the town must then pay them off or borrow again at that day&apos;s rate. Its {r.notes.amount} in notes comes due {r.notes.due}.</>, src: <><Out href={STATE}>State guide</Out> · <Out href={r.notes.url}>The note sale</Out></> },
    { icon: "Medal", q: "What makes it higher or lower?", a: <>The bond market, how long the loan runs, and the town&apos;s credit rating. Southborough has the top rating, AAA. The rating firm warned in 2026 that a drop in savings could lower it.</>, src: <Link href={r.rating.href} className={link}>Select Board, June 2, 2026</Link> },
    { icon: "Landmark", q: "What about loans we already have?", a: <>Today&apos;s rates don&apos;t touch them. The town&apos;s bonds carry fixed rates between 2% and 5%. Loans approved but not yet sold as bonds, like most of the road program, are still open to change.</>, src: <Link href={r.existing.href} className={link}>Town audit, 2024</Link> },
  ];
  return (
    <div className="space-y-4">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {facts.map((f) => (
          <li key={f.q} className="flex flex-col rounded-2xl border border-stone-200 bg-white p-4">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name={f.icon} size={16} className="shrink-0 text-[var(--brand)]" />{f.q}</h3>
            <p className="mt-1 flex-1 text-sm leading-relaxed text-stone-700">{f.a}</p>
            <p className="mt-2 text-xs">{f.src}</p>
          </li>
        ))}
      </ul>
      <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel icon="TrendingUp" title="Rates on record here">
          <ul className="space-y-3 text-sm">
            {[...r.seen, { when: "Used for new loans", what: "The town's planning rate", length: "30-year example", rate: assumed, plan: true, href: plan.capital.proposed.rate_cite.href }].map((s) => (
              <li key={s.when + s.what}>
                <p className="flex items-baseline justify-between gap-3"><span className="text-stone-900">{s.what}</span><span className="shrink-0 font-semibold tabular-nums">{s.rate.toFixed(2)}%</span></p>
                <span aria-hidden className={`mt-1 block h-2.5 rounded-sm ${"plan" in s ? "bg-[#1f3a5f]" : "bg-[#5b7ea6]"}`} style={{ width: `${(s.rate / top) * 100}%` }} />
                <p className="mt-0.5 text-xs text-stone-600">{s.when} · {s.length} · {s.href.startsWith("/") ? <Link href={s.href} className={link}>Source</Link> : <Out href={s.href}>Source</Out>}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-stone-100 pt-3 text-sm leading-relaxed text-stone-700">These loans are shorter than a 30-year school bond, and longer loans usually cost more. So {assumed}% looks cautious, but it isn&apos;t a promise. In April 2023 the town treasurer put rates in the <Out href={r.high_video}>&ldquo;upper fours and near five&rdquo;</Out>.</p>
        </Panel>
        <Panel icon="Banknote" title="Try it: the same loan at different rates"><RateLab loans={loans} assumed={assumed} perHome={perDollar * homeValue} /></Panel>
      </div>
    </div>
  );
}
