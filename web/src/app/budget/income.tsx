import { SourceFoot, SourceTag } from "@/components/source";
import { Help, Term } from "@/components/help";
import { Fold } from "@/components/fold";
import { usd } from "@/lib/fmt";
import { CLASSIFICATION_VOTE, GROUPS, LA13_FY27, getIncome, type ClassShare, type Income, type IncomeGroup, type IncomeYear } from "@/lib/income";
import { getAverageHome, srcUrl } from "@/lib/money";
import { Bar, Chapter, Panel } from "../schools/parts";

const fy = (y: number) => `FY${String(y).slice(-2)}`;
const pct = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const link = (s: { url: string; page: number; document_id?: number | null }) => srcUrl(s);

/** One swatch per kind of money. The legend always carries the words; color never stands alone. */
const SWATCH: Record<IncomeGroup, { bg: string; border?: string }> = {
  property: { bg: "var(--brand)" },
  excluded: { bg: "#6f8db3" },
  state: { bg: "#78716c" },
  local: { bg: "var(--accent)" },
  onetime: { bg: "#e7e5e4", border: "#a8a29e" },
};
const swatchStyle = (g: IncomeGroup) => ({ background: SWATCH[g].bg, border: `1px solid ${SWATCH[g].border ?? "transparent"}` });

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-xs leading-relaxed text-stone-400">{children}</p>;
}

/** "Where does the money come from?": the year's mix, how it has changed, and folds on homes and businesses and on fees. */
export async function MoneyIn({ research }: { research: boolean }) {
  const [inc, home] = [await getIncome(), await getAverageHome()];
  if (!inc || !inc.years.length) return null;
  const cur = inc.years.at(-1)!, first = inc.years[0];
  const tax = (y: IncomeYear) => y.parts.property + y.parts.excluded;
  const homes = inc.classShare?.rows.find((r) => r.key === "residential"), all = inc.classShare?.rows.reduce((t, r) => t + r.value, 0) ?? 0;
  const fees = feeItems(inc), rate = inc.rates.at(-1);
  return (
    <Chapter id="income" title="Where does the money come from?"
      answer={<>About <strong>{Math.round((tax(cur) / cur.total) * 100)} cents of every dollar</strong> comes from property taxes{homes && all > 0 && <>, and homes pay {pct(homes.value / all)} of those</>}.
        The rest is state aid, fees, excise and one-time money. Total income grew {pct(cur.total / first.total - 1)} from {fy(first.fy)} to {fy(cur.fy)}.</>}>
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel icon="Banknote" title={`${usd(cur.total)} in ${fy(cur.fy)}, by kind`} note={cur.proposed ? "As requested at Town Meeting" : "As voted at Town Meeting"}>
          <Split year={cur} />
          {research && (
            <Note>
              <SourceTag className="mr-1.5">The town&apos;s budget recap (the &ldquo;revenue&rdquo; side)</SourceTag> Property tax is the <Term k="levy-limit">levy limit</Term>
              {cur.levyBalance ? <>; {usd(cur.levyBalance)} of it was left unused after the budget</> : null}.
              Fees and excise are the town&apos;s &ldquo;local receipts&rdquo;; the recap doesn&apos;t itemize them.
            </Note>
          )}
        </Panel>
        <Panel icon="TrendingUp" title="How the mix has changed" note="Above each year: the share from property taxes">
          <Columns years={inc.years} />
          <Mix years={inc.years} />
        </Panel>
      </div>
      <div className="mt-3">
        <Fold sub id="homes-businesses" title="Homes and businesses" open={research}
          gist={homes && all > 0 ? `One tax rate; businesses pay ${pct(1 - homes.value / all)} of the tax` : rate ? `$${rate.residential.toFixed(2)} per $1,000` : undefined}>
          <HomesAndBusinesses inc={inc} home={home} research={research} />
        </Fold>
        {fees && (
          <Fold sub id="fees" title="Fees, excise and other local money" gist={`${usd(fees.reduce((t, i) => t + i.value, 0))} in ${fy(inc.scheduleA!.fy)}`} open={research}>
            <Fees inc={inc} items={fees} research={research} />
          </Fold>
        )}
        <Fold sub id="income-years" title="Every kind of money, year by year" gist={`${fy(first.fy)} to ${fy(cur.fy)}`}>
          <IncomeTable years={inc.years} />
        </Fold>
      </div>
    </Chapter>
  );
}

/** One full-width bar for a year, then a legend row per kind with dollars and share. */
function Split({ year }: { year: IncomeYear }) {
  const rows = GROUPS.map((g) => ({ ...g, value: year.parts[g.key] })).filter((r) => r.value > 0);
  return (
    <div className="mt-4">
      <div className="flex h-9 overflow-hidden rounded-md" role="img"
        aria-label={rows.map((r) => `${r.label} ${usd(r.value)}, ${pct(r.value / year.total)}`).join("; ")}>
        {rows.map((r) => (
          <div key={r.key} style={{ width: `${(r.value / year.total) * 100}%`, ...swatchStyle(r.key) }} title={`${r.label}: ${usd(r.value)}`} />
        ))}
      </div>
      <ul className="mt-4 space-y-2.5">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[1rem_1fr_auto] items-start gap-x-3">
            <span className="mt-1.5 h-3 w-3 rounded-sm" style={swatchStyle(r.key)} aria-hidden />
            <span><span className="font-medium text-stone-900">{r.label}</span><span className="block text-xs text-stone-500">{r.note}</span></span>
            <span className="text-right tabular-nums"><span className="font-medium text-stone-900">{usd(r.value)}</span><span className="block text-xs text-stone-500">{pct(r.value / year.total)}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Stacked columns by year, each scaled to the biggest year, with the property-tax share above. */
function Columns({ years }: { years: IncomeYear[] }) {
  const max = Math.max(...years.map((y) => y.total));
  const H = 170;
  return (
    <div className="mt-4" role="img" aria-label={years.map((y) => `${fy(y.fy)}: ${usd(y.total)}, ${pct((y.parts.property + y.parts.excluded) / y.total)} from property tax`).join("; ")}>
      <div className="flex items-end gap-1.5" style={{ height: H + 22 }}>
        {years.map((y) => (
          <div key={y.fy} className="flex flex-1 flex-col items-center justify-end">
            <p className="mb-1 text-[11px] tabular-nums text-stone-500">{pct((y.parts.property + y.parts.excluded) / y.total)}</p>
            <div className="flex w-full flex-col-reverse overflow-hidden rounded-t" style={{ height: (y.total / max) * H }}
              title={`${fy(y.fy)}: ${usd(y.total)}\n${GROUPS.map((g) => `${g.label}: ${usd(y.parts[g.key])}`).join("\n")}`}>
              {GROUPS.map((g) => <div key={g.key} style={{ height: `${(y.parts[g.key] / y.total) * 100}%`, ...swatchStyle(g.key) }} />)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5 text-[11px] text-stone-500">
        {years.map((y) => <p key={y.fy} className="flex-1 text-center">{fy(y.fy)}</p>)}
      </div>
    </div>
  );
}

function Mix({ years }: { years: IncomeYear[] }) {
  const a = years[0], b = years.at(-1)!;
  const one = (y: IncomeYear) => y.parts.onetime / y.total;
  const lo = Math.min(...years.map(one)), hi = Math.max(...years.map(one));
  const growth = (b.total / a.total - 1) * 100;
  const taxGrowth = ((b.parts.property + b.parts.excluded) / (a.parts.property + a.parts.excluded) - 1) * 100;
  return (
    <ul className="mt-3 space-y-1.5 text-[15px] leading-relaxed text-stone-700">
      <li>Property taxes grew <strong>{taxGrowth.toFixed(0)}%</strong> from {fy(a.fy)} to {fy(b.fy)}; everything together grew {growth.toFixed(0)}%.</li>
      <li>
        <Term k="free-cash">One-time money</Term> has held at {pct(lo)} to {pct(hi)} of the total ({pct(one(b))} in {fy(b.fy)}). It can be spent only once, so when it runs low the property tax has to cover the same services.
      </li>
    </ul>
  );
}

function HomesAndBusinesses({ inc, home, research }: { inc: Income; home: Awaited<ReturnType<typeof getAverageHome>>; research: boolean }) {
  const last = inc.rates.at(-1), share = inc.classShare;
  const same = inc.rates.length > 0 && inc.rates.every((r) => r.commercial === r.residential && r.industrial === r.residential && r.personal === r.residential);
  return (
    <div className="space-y-4">
      {last && (
        <p className="max-w-3xl text-[15px] leading-relaxed text-stone-700">
          {same
            ? <>Southborough charges homes and businesses the same rate, <strong>${last.residential.toFixed(2)} per $1,000</strong> of value in {fy(last.fy)}, and has since at least {fy(inc.rates[0].fy)}.
              More business property means fewer dollars left for homes to cover. The Select Board decides each year whether to charge businesses more
              (a <Term k="split-rate">split rate</Term>). On {research ? <a href={link(CLASSIFICATION_VOTE.source)} className="text-[var(--brand)] underline">{CLASSIFICATION_VOTE.date}</a> : CLASSIFICATION_VOTE.date} it
              voted {CLASSIFICATION_VOTE.tally} to keep a single rate for {fy(CLASSIFICATION_VOTE.fy)}, as the Assessors recommended.</>
            : <>Per $1,000 of value in {fy(last.fy)}, homes pay ${last.residential.toFixed(2)}, commercial buildings ${last.commercial.toFixed(2)}, industrial ${last.industrial.toFixed(2)} and business equipment ${last.personal.toFixed(2)}.</>}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        {share && <ClassPanel share={share} home={home} />}
        <NewGrowth years={inc.years} research={research} />
      </div>
      {research && <SourceFoot srcs={same ? [CLASSIFICATION_VOTE.source] : []}><SourceTag className="mr-1.5">State Municipal Databank, tax rates and levies by class</SourceTag>{same ? "The vote is from the Select Board's draft minutes." : null}</SourceFoot>}
    </div>
  );
}

/** Shown once the state's by-class reports are imported: how much of the tax base businesses carry, and what that saves homes. */
function ClassPanel({ share, home }: { share: ClassShare; home: Awaited<ReturnType<typeof getAverageHome>> }) {
  const total = share.rows.reduce((a, r) => a + r.value, 0);
  const homes = share.rows.find((r) => r.key === "residential")?.value ?? 0;
  const homeShare = homes / total;
  const extra = home && homeShare > 0 ? home.bill / homeShare - home.bill : null;
  const colors = ["var(--brand)", "var(--accent)", "#78716c", "#6f8db3"];
  const what = share.kind === "levy" ? "the property tax" : "the assessed value";
  return (
    <Panel icon="Scale" title={`Who carries ${what}, ${fy(share.fy)}`}>
      <div className="flex h-9 overflow-hidden rounded-md" role="img" aria-label={share.rows.map((r) => `${r.label} ${pct(r.value / total)}`).join(", ")}>
        {share.rows.map((r, i) => <div key={r.key} style={{ width: `${(r.value / total) * 100}%`, background: colors[i % colors.length] }} title={`${r.label}: ${pct(r.value / total, 1)}`} />)}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {share.rows.map((r, i) => (
          <li key={r.key} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: colors[i % colors.length] }} aria-hidden />{r.label}</span>
            <span className="tabular-nums">{usd(r.value)} · {pct(r.value / total, 1)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[15px] leading-relaxed text-stone-700">
        Business property carries <strong>{pct(1 - homeShare)}</strong> of {what}.
        {extra ? <> If homes alone had to cover the same total, the average single-family bill would be about <strong>{dollars(extra)} a year higher</strong>. (Our estimate: the bill ÷ homes&apos; share, minus the bill.)</> : null}
      </p>
    </Panel>
  );
}

function NewGrowth({ years, research }: { years: IncomeYear[]; research: boolean }) {
  const pts = years.filter((y) => y.newGrowth !== null);
  if (pts.length < 3) return null;
  const max = Math.max(...pts.map((y) => y.newGrowth!), LA13_FY27.total);
  const all = [...pts.map((y) => ({ fy: y.fy, v: y.newGrowth!, est: true })), ...(pts.some((y) => y.fy === LA13_FY27.fy) ? [] : [{ fy: LA13_FY27.fy, v: LA13_FY27.total, est: false }])];
  return (
    <Panel icon="Building2" title={<>New growth by year<Help label="About new growth"><strong className="block text-stone-900">New growth</strong>Property tax from new buildings and equipment. It is added to the levy limit on top of the 2½% increase, and it is the part of the limit that depends on development.</Help></>}
      note={<>Extra tax room from new construction and business equipment. Earlier years are the town&apos;s budget figure; {fy(LA13_FY27.fy)} is the Assessors&apos; actual.</>}>
      <div className="mt-4 flex items-end gap-1.5" style={{ height: 130 }} role="img" aria-label={all.map((p) => `${fy(p.fy)} ${usd(p.v)}`).join(", ")}>
        {/* On a phone the columns are narrower than their labels, so every other one is labeled, counted back from the newest. */}
        {all.map((p, i) => (
          <div key={p.fy} className={`flex min-w-0 flex-1 flex-col items-center justify-end ${(all.length - 1 - i) % 2 ? "max-sm:[&>p]:invisible" : ""}`} title={`${fy(p.fy)}: ${usd(p.v)}`}>
            <p className="mb-0.5 whitespace-nowrap text-[11px] tabular-nums text-stone-500 max-sm:text-[9px] max-sm:tracking-tight">{usd(p.v)}</p>
            <div className="w-full rounded-t bg-[var(--brand)]" style={{ height: Math.max(3, (p.v / max) * 95), opacity: p.est ? 1 : 0.55 }} />
            <p className="mt-1 whitespace-nowrap text-[11px] text-stone-500">{fy(p.fy)}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm leading-relaxed text-stone-700">
        In {fy(LA13_FY27.fy)}, almost two-thirds came from <strong>business equipment</strong> (a few large accounts) and about a third from homes. Commercial
        buildings added almost nothing; the Assessors note two large projects are in permitting.{research && <> <a href={link(LA13_FY27.source)} className="text-[var(--brand)] underline">See the form (page {LA13_FY27.source.page})</a>.</>}
      </p>
    </Panel>
  );
}

/** Fees, permits and excise: what the state's Schedule A shows beyond property tax and state aid. */
function feeItems(inc: Income) {
  const a = inc.scheduleA;
  if (!a) return null;
  const excise = a.levy ? a.taxes - a.levy : 0;
  const items = [...(excise > 0 ? [{ label: "Excise and other taxes (est.)", value: excise }] : []), ...a.lines].sort((x, y) => y.value - x.value);
  return items.length < 3 ? null : items;
}

function Fees({ inc, items, research }: { inc: Income; items: { label: string; value: number }[]; research: boolean }) {
  const a = inc.scheduleA!, max = items[0].value;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Panel icon="Banknote" title={`Local money besides property tax, ${fy(a.fy)}`}>
        <div className="space-y-2">{items.map((i) => <Bar key={i.label} label={i.label} value={i.value} max={max} note={usd(Math.round(i.value))} />)}</div>
        {research && <Note><SourceTag>Massachusetts DLS Municipal Databank (Schedule A) and tax levy report</SourceTag></Note>}
      </Panel>
      <div className="space-y-3 text-[15px] leading-relaxed text-stone-700">
        <p>Fees and excise are a small slice next to property tax, but they grow with activity in town (cars, permits, services) instead of being capped at 2½%.</p>
        {research && a.levy && a.taxes > a.levy && <p className="text-sm text-stone-600">The state&apos;s &ldquo;taxes&rdquo; line ({usd(a.taxes)}) is bigger than the property tax levy ({usd(a.levy)}). We read the difference as motor vehicle and other excise, penalties and payments in lieu of taxes.</p>}
      </div>
    </div>
  );
}

function IncomeTable({ years }: { years: IncomeYear[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full text-sm tabular-nums">
        <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr><th className="px-3 py-2">Money coming in</th>{years.map((y) => <th key={y.fy} className="px-3 py-2 text-right">{fy(y.fy)}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {GROUPS.map((g) => <tr key={g.key}><td className="px-3 py-2">{g.label}</td>{years.map((y) => <td key={y.fy} className="px-3 py-2 text-right">{usd(y.parts[g.key])}</td>)}</tr>)}
          <tr className="font-medium"><td className="px-3 py-2">Total</td>{years.map((y) => <td key={y.fy} className="px-3 py-2 text-right">{usd(y.total)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}
