import { SourceFoot, SourceTag } from "@/components/source";
import Link from "next/link";
import { BarChart } from "@/components/charts";
import { Help, Term } from "@/components/help";
import { Section } from "@/components/ui";
import { IconHeading } from "@/components/visual";
import { usd } from "@/lib/fmt";
import { CLASSIFICATION_VOTE, GROUPS, LA13_FY27, getIncome, type ClassShare, type Income, type IncomeGroup, type IncomeYear } from "@/lib/income";
import { getAverageHome, srcUrl } from "@/lib/money";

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

/** The Money page's income side: how much comes in, from where, and what homes vs. businesses contribute. */
export async function MoneyIn({ research }: { research: boolean }) {
  const [inc, home] = [await getIncome(), await getAverageHome()];
  if (!inc || !inc.years.length) return null;
  const cur = inc.years.at(-1)!, first = inc.years[0];
  const tax = (y: IncomeYear) => y.parts.property + y.parts.excluded;
  const other = cur.total - tax(cur);
  return (
    <Section id="income" title="Where the money comes from">
      <p className="-mt-1 mb-5 max-w-3xl text-stone-600">
        Most of this page is about what the town spends and how far the tax can stretch. This is the other side: what pays for it. About{" "}
        <strong>{Math.round((tax(cur) / cur.total) * 100)} cents of every dollar</strong> comes from property taxes, so what homes and
        businesses each pay shapes your bill.
      </p>

      <div className="grid gap-4 md:grid-cols-3">
        <Tile label={`All money coming in, ${fy(cur.fy)}`} value={usd(cur.total)} note={cur.proposed ? "as requested at Town Meeting" : "as voted at Town Meeting"} dark />
        <Tile label="From property taxes" value={usd(tax(cur))} note={`${pct(tax(cur) / cur.total)} of the total, up from ${pct(tax(first) / first.total)} in ${fy(first.fy)}`} />
        <Tile label="Everything else" value={usd(other)} note="state aid, fees, excise and one-time money" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <h3 className="font-display text-xl font-semibold text-stone-900">Each kind of money, {fy(cur.fy)}</h3>
          <Split year={cur} />
          <Note>
            <SourceTag className="mr-1.5">The town&apos;s budget recap (the &ldquo;revenue&rdquo; side)</SourceTag> Property tax is the <Term k="levy-limit">levy limit</Term>
            {cur.levyBalance ? <>; {usd(cur.levyBalance)} of it was left unused after the budget</> : null}.
            Fees and excise are the town&apos;s &ldquo;local receipts&rdquo;; the recap doesn&apos;t itemize them (see below for the state&apos;s breakdown).
          </Note>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <h3 className="font-display text-xl font-semibold text-stone-900">How the mix has changed, {fy(first.fy)} to {fy(cur.fy)}</h3>
          <Columns years={inc.years} />
          <Mix years={inc.years} />
        </div>
      </div>

      <HomesAndBusinesses inc={inc} home={home} />
      <Fees inc={inc} />
      {research && <IncomeTable years={inc.years} />}
    </Section>
  );
}

function Tile({ label, value, note, dark }: { label: string; value: string; note: string; dark?: boolean }) {
  return (
    <div className={`rounded-2xl p-5 ${dark ? "bg-[var(--brand)] text-white" : "border border-stone-200 bg-white"}`}>
      <p className={`text-sm ${dark ? "text-white/70" : "text-stone-500"}`}>{label}</p>
      <p className={`mt-1 font-display text-4xl font-semibold ${dark ? "text-[var(--accent)]" : "text-stone-900"}`}>{value}</p>
      <p className={`mt-1 text-sm ${dark ? "text-white/80" : "text-stone-500"}`}>{note}</p>
    </div>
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
      <p className="mt-2 text-xs text-stone-500">The percentage above each column is the share from property taxes. Colors match the list on the left.</p>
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
      <li>Money coming in grew <strong>{growth.toFixed(0)}%</strong> from {fy(a.fy)} to {fy(b.fy)}; property taxes grew {taxGrowth.toFixed(0)}%.</li>
      <li>
        <Term k="free-cash">One-time money</Term> has held at {pct(lo)} to {pct(hi)} of the total ({pct(one(b))} in {fy(b.fy)}). It can be spent only once, so when it runs low the property tax has to cover the same services.
      </li>
    </ul>
  );
}

function HomesAndBusinesses({ inc, home }: { inc: Income; home: Awaited<ReturnType<typeof getAverageHome>> }) {
  const last = inc.rates.at(-1);
  const same = inc.rates.length > 0 && inc.rates.every((r) => r.commercial === r.residential && r.industrial === r.residential && r.personal === r.residential);
  const share = inc.classShare;
  return (
    <div className="mt-10">
      <h3 className="mb-1 font-display text-2xl font-semibold text-stone-900">Homes and businesses</h3>
      <p className="mb-5 max-w-3xl text-stone-600">
        Property tax is split between homes and business property. Southborough charges both the <strong>same rate</strong>, so each kind of
        property pays in proportion to its value. More business value means fewer dollars left for homes to cover.
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        {last && (
          <div className="rounded-2xl border border-stone-200 bg-white p-6">
            <IconHeading icon="Scale" className="text-stone-900">Tax rate by kind of property, {fy(last.fy)}</IconHeading>
            <p className="mb-3 text-xs text-stone-500">Dollars of tax per $1,000 of assessed value</p>
            <ul className="divide-y divide-stone-100 text-sm tabular-nums">
              {([["Homes", last.residential], ["Commercial buildings", last.commercial], ["Industrial", last.industrial], ["Business equipment", last.personal]] as [string, number][]).map(([l, v]) => (
                <li key={l} className="flex justify-between py-2"><span>{l}</span><span className="font-medium text-stone-900">${v.toFixed(2)}</span></li>
              ))}
            </ul>
            <p className="mt-3 text-sm leading-relaxed text-stone-700">
              {same
                ? <>One rate for all four, and it has been since at least {fy(inc.rates[0].fy)}. The Select Board decides each year whether to charge businesses
                  more (a <Term k="split-rate">split rate</Term>). On <a href={link(CLASSIFICATION_VOTE.source)} className="text-[var(--brand)] underline">{CLASSIFICATION_VOTE.date}</a> it
                  voted {CLASSIFICATION_VOTE.tally} to keep a single rate for {fy(CLASSIFICATION_VOTE.fy)}, as the Assessors recommended.</>
                : <>The rates differ: businesses are charged more per $1,000 than homes.</>}
            </p>
            <SourceFoot srcs={same ? [CLASSIFICATION_VOTE.source] : []}>
              <SourceTag className="mr-1.5">State Municipal Databank, tax rates by class</SourceTag>{same ? "The vote is from the Select Board's draft minutes." : null}
            </SourceFoot>
          </div>
        )}
        <div>
          <BarChart title={`New growth added for ${fy(LA13_FY27.fy)}, by kind of property`}
            subtitle={`${usd(LA13_FY27.total)} of new property tax room from new construction and new business equipment`}
            items={LA13_FY27.rows.filter((r) => r.value > 0).map((r) => ({ label: r.label, value: r.value }))} fmt={usd}
            help={{ what: "New growth is the property tax from buildings, additions and business equipment that are new this year. It raises the levy limit without raising anyone's rate.", why: "It is the one way the town's tax room grows faster than 2½%, and each class's share shows who is building.", lean: "neutral" }}
            source={LA13_FY27.source.title} />
          <p className="mt-2 text-sm leading-relaxed text-stone-700">
            Almost two-thirds of it comes from <strong>business equipment</strong> (a few large accounts); homes add about a third, and
            commercial buildings add almost nothing. The Assessors note commercial and industrial growth is down as past projects finish, with two
            large projects in permitting. <a href={link(LA13_FY27.source)} className="text-[var(--brand)] underline">See the form (page {LA13_FY27.source.page})</a>.
          </p>
        </div>
      </div>
      {share ? <ClassPanel share={share} home={home} /> : <GapNote />}
      <NewGrowth years={inc.years} />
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
    <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-6">
      <h4 className="font-display text-xl font-semibold text-stone-900">Who carries {what}, {fy(share.fy)}</h4>
      <div className="mt-4 flex h-9 overflow-hidden rounded-md" role="img" aria-label={share.rows.map((r) => `${r.label} ${pct(r.value / total)}`).join(", ")}>
        {share.rows.map((r, i) => <div key={r.key} style={{ width: `${(r.value / total) * 100}%`, background: colors[i % colors.length] }} title={`${r.label}: ${pct(r.value / total, 1)}`} />)}
      </div>
      <ul className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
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
    </div>
  );
}

/** Honest about what isn't here yet: the split of the tax base is in two state reports we haven't loaded. */
function GapNote() {
  return (
    <div className="mt-6 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-5 text-sm leading-relaxed text-stone-700">
      <p className="font-medium text-stone-900">Not on this page yet: how much of the tax base is business property</p>
      <p className="mt-1">
        With one rate, the commercial share of the levy equals its share of assessed value, and neither is in the data we&apos;ve loaded. The state&apos;s
        Municipal Databank has both (the levy by class and assessed values by class reports). Once an admin uploads them on the{" "}
        <Link href="/admin/budget" className="text-[var(--brand)] underline">Admin page</Link>, this section fills in with the split and what it saves the
        average home.
      </p>
    </div>
  );
}

function NewGrowth({ years }: { years: IncomeYear[] }) {
  const pts = years.filter((y) => y.newGrowth !== null);
  if (pts.length < 3) return null;
  const max = Math.max(...pts.map((y) => y.newGrowth!), LA13_FY27.total);
  const all = [...pts.map((y) => ({ fy: y.fy, v: y.newGrowth!, est: true })), ...(pts.some((y) => y.fy === LA13_FY27.fy) ? [] : [{ fy: LA13_FY27.fy, v: LA13_FY27.total, est: false }])];
  return (
    <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-6">
      <h4 className="font-display text-xl font-semibold text-stone-900">
        New growth by year
        <Help label="About new growth"><strong className="block text-stone-900">New growth</strong>Property tax from new buildings and equipment. It is added to the levy limit on top of the 2½% increase, and it is the part of the limit that depends on development.</Help>
      </h4>
      <p className="text-xs text-stone-500">Extra property tax room from new construction and new business equipment. Earlier years are the town&apos;s budget figure; {fy(LA13_FY27.fy)} is the Assessors&apos; actual.</p>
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
    </div>
  );
}

/** Fees, permits and excise: what the state's Schedule A shows beyond property tax and state aid. */
function Fees({ inc }: { inc: Income }) {
  const a = inc.scheduleA;
  if (!a) return null;
  const excise = a.levy ? a.taxes - a.levy : 0;
  const items = [...(excise > 0 ? [{ label: "Excise and other taxes (est.)", value: excise }] : []), ...a.lines];
  if (items.length < 3) return null;
  return (
    <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_20rem]">
      <BarChart title={`Fees, excise and other local money, ${fy(a.fy)}`} subtitle="Everything that isn't property tax or state aid"
        items={items} fmt={usd} ink source="Massachusetts DLS Municipal Databank (Schedule A) and tax levy report"
        help={{ what: "The town's revenue as it reports to the state, minus property tax levy and state aid.", why: "These are the local charges (permits, fees, excise) that residents and businesses pay directly, and they ease the load on property tax.", lean: "neutral" }} />
      <div className="space-y-3 text-[15px] leading-relaxed text-stone-700">
        <p>Fees and excise together are a small slice next to property tax, but they grow with activity in town (cars, permits, services) instead of being capped at 2½%.</p>
        {excise > 0 && <p className="text-sm text-stone-600">The state&apos;s &ldquo;taxes&rdquo; line ({usd(a.taxes)}) is bigger than the property tax levy ({usd(a.levy!)}). We read the difference as motor vehicle and other excise, penalties and payments in lieu of taxes.</p>}
      </div>
    </div>
  );
}

function IncomeTable({ years }: { years: IncomeYear[] }) {
  return (
    <div className="mt-8 overflow-x-auto rounded-xl border border-stone-200 bg-white">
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
