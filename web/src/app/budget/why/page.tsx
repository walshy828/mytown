import Link from "next/link";
import { Suspense } from "react";
import { FamilyHead } from "@/components/family-tabs";
import { Stat, StatStrip } from "@/components/stat-strip";
import { Loading, PageHeader, Section } from "@/components/ui";
import { AS_OF, getTaxStory, RESIDENTS } from "@/lib/tax-why";

export const metadata = { title: "Why taxes rose" };

export default function WhyPage() {
  return (
    <div>
      <FamilyHead family="money" at="/budget/why" className="pb-4" />
      <div className="max-w-4xl">
      <PageHeader title="Why taxes rose"
        intro={<>Residents, students, staff and money on one page. Dollars are restated in FY2026 dollars, so price rises are taken out. Researched {AS_OF}.{" "}
          <Link href="/budget/why/research" className="text-[var(--brand)] underline">Full research, sources and data</Link></>} />
      <Suspense fallback={<Loading />}><Story /></Suspense>
      </div>
    </div>
  );
}

const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const millions = (v: number) => `$${(v / 1e6).toFixed(1)}M`;
const change = (v: number) => `${v < 0 ? "-" : "+"}$${Math.abs(v / 1e6).toFixed(1)}M`;
const pct = (from: number, to: number) => { const p = Math.round((to / from - 1) * 100); return `${p > 0 ? "+" : ""}${p}%`; };

async function Story() {
  const { at, real, people } = await getTaxStory();
  const bill = "average-single-family-tax-bill:single-family-tax-bill";
  const share = "average-single-family-tax-bill:average-tax-bill-as-a-of-income";
  const students = [people.students("Southborough", 2010)!, people.students("Southborough", 2016)!, people.students("Southborough", 2026)!];
  const staff = [people.staff("Southborough", 2010)!, people.staff("Southborough", 2016)!, people.staff("Southborough", 2026)!];
  const town = people.town;

  const moved = (m: string) => real(m, 2026) - real(m, 2015);
  const taxes = moved("schedule-a-revenues:taxes");
  const state = -moved("schedule-a-revenues:state-revenue");
  const revenue = moved("schedule-a-revenues:total-revenues");
  const fn = (name: string) => `expenditures-by-function:${name}`;
  const named: [string, string][] = [["Health, pensions and benefits", "fixed-costs"], ["Police, fire and public safety", "public-safety"],
    ["General government", "general-government"], ["Education, without benefits", "education"], ["Debt payments", "debt-service"]];
  const total = moved(fn("total-expenditures"));
  const spending: [string, number][] = named.map(([label, n]) => [label, moved(fn(n))]);
  spending.splice(4, 0, ["Everything else", total - spending.reduce((s, [, v]) => s + v, 0)]);

  const years = Array.from({ length: 17 }, (_, i) => 2010 + i);
  const above = years.filter((y) => y >= 2015).map((y) => ({ year: y,
    value: (at("schedule-a-revenues:state-revenue", y) ?? NaN) - (at("cherry-sheets:receipts:total-estimated-receipts", y) ?? NaN) }));

  return (
    <div className="space-y-10">
      <StatStrip>
        <Stat icon="Users" label="Residents" value={pct(RESIDENTS[2010], RESIDENTS[2026])} note="2010 to 2026" href="#people" />
        <Stat icon="GraduationCap" label="K-8 students" value={pct(students[0], students[2])} note="2010 to 2026" href="#schools" />
        <Stat icon="School" label="K-8 staff" value={pct(staff[0], staff[2])} note="2010 to 2026" href="#schools" />
        <Stat icon="Briefcase" label="Town staff" value={pct(town["2012"].Total, town["2022"].Total)} note="2012 to 2022" href="#town" />
        <Stat icon="Banknote" label="Tax bill" value={pct(real(bill, 2010), real(bill, 2026))} note="after inflation, FY10 to FY26" href="#bill" />
      </StatStrip>

      <p className="rounded-lg border border-stone-200 bg-white px-4 py-3 text-base leading-relaxed text-stone-800">
        The town grew a little. The schools have fewer students and somewhat more staff, and town staffing overall held level.
        Spending rose faster than prices, mostly on benefits and public safety, and state money fell. Property taxes covered both.
      </p>

      <Section id="people" title="Who is here, and who works for the town?">
        <Table head={["", "2010", "2016", "2026"]} rows={[
          ["Residents", ...[RESIDENTS[2010], RESIDENTS[2016], RESIDENTS[2026]].map((v) => v.toLocaleString("en-US"))],
          ["K-8 students", ...students.map((v) => v.toLocaleString("en-US"))],
          ["K-8 staff (full-time equivalent)", ...staff.map((v) => String(Math.round(v)))],
          ["K-8 staff per 1,000 residents", ...[2010, 2016, 2026].map((_, i) => (staff[i] / [RESIDENTS[2010], RESIDENTS[2016], RESIDENTS[2026]][i] * 1000).toFixed(1))],
        ]} />
        <Note>Per resident, school staffing has barely moved. Sources: <Data file="enrollment.csv">enrollment</Data> and <Data file="school-staff-fte.csv">staffing</Data> (state data); residents from the 2010 Census and DOR estimates.</Note>
      </Section>

      <Section id="bill" title="What do taxpayers pay now?">
        <p className="mb-3 text-sm text-stone-700">The average single-family bill went from {money(real(bill, 2010))} to {money(real(bill, 2026))}.
          The total levy went from {millions(real("levies-by-class:total-levy", 2010))} to {millions(real("levies-by-class:total-levy", 2026))}.</p>
        <Columns label="Average single-family bill, FY2026 dollars" items={years.map((y) => ({ year: y, value: real(bill, y) }))} fmt={(v) => `$${(v / 1000).toFixed(1)}k`} />
        <Note>As a share of income the bill has not clearly risen: {at(share, 2010)?.toFixed(1)}% of DOR income per resident in FY10 and {at(share, 2026)?.toFixed(1)}% in FY26.
          FY27 shows {at(share, 2027)?.toFixed(1)}%, mostly because the income figure dropped; it swings from year to year. Source: <Dls /></Note>
      </Section>

      <Section id="why" title="Why did tax revenue rise?">
        <p className="mb-3 text-sm text-stone-700">Tax revenue rose {change(taxes)} between FY15 and FY26, after inflation. That is:</p>
        <Bars items={[["Revenue growth the town spent", revenue], ["Replacing lower state money", state], ["Less: growth in other revenue", taxes - revenue - state]]} />
        <p className="mb-2 mt-5 text-sm font-semibold text-stone-900">State money beyond yearly state aid (not adjusted)</p>
        <Columns label="State revenue above yearly state aid" items={above} fmt={(v) => `$${(Math.max(v, 0) / 1e6).toFixed(1)}M`} />
        <Note>It fell in two steps. The second matches the state’s payments toward past school building ($920,943 in{" "}
          <Link href="/documents/228?page=35" className="text-[var(--brand)] underline">FY23</Link>, then none). No document found yet
          confirms the first. Debt payments also fell, which offsets much of the loss. Source: <Dls /></Note>
      </Section>

      <Section id="spending" title="Where did the extra spending go?">
        <p className="mb-3 text-sm text-stone-700">General fund spending rose {change(total)} after inflation, FY15 to FY26.</p>
        <Bars items={spending} />
        <Note>School employees’ health and pensions are in the benefits line, not in education. Most of this is not new hires. Source: <Dls /></Note>
      </Section>

      <Section id="schools" title="Why more school staff with fewer students?">
        <Table head={["Students per staff member", "2010", "2016", "2026"]} rows={["Southborough", "Northborough", "Hopkinton", "Northboro-Southboro", "Massachusetts"].map((d) => [
          d === "Northboro-Southboro" ? "Algonquin" : d === "Southborough" || d === "Northborough" ? `${d} K-8` : d,
          ...[2010, 2016, 2026].map((y) => (people.students(d, y)! / people.staff(d, y)!).toFixed(1)),
        ])} />
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-stone-700">
          <li>Most of Southborough’s change came from 2010 to 2016: students fell by {students[0] - students[1]} and staff held.</li>
          <li>Paraprofessionals grew, and so did the share of students with disabilities and English learners. How much one caused the other has not been shown.</li>
          <li>The whole state moved the same way.</li>
        </ul>
        <Note>Fewer students per staff member means more staff for each child. Sources: <Data file="school-staff-fte.csv">staffing</Data>, <Data file="enrollment.csv">enrollment</Data>.</Note>
      </Section>

      <Section id="town" title="What happened to town staff?">
        <Table head={["Full-time, not schools", "2012", "2017", "2022"]} rows={["Police", "Fire", "Administration and finance", "Highways", "Everything else", "Total"].map((g) => [
          g, ...["2012", "2017", "2022"].map((y) => String(town[y][g] ?? 0)),
        ])} />
        <Note>Police and fire grew and other departments shrank. These are March headcounts and the last census is 2022; more police positions were
          added after it. Source: <a className="text-[var(--brand)] underline" href="https://www.census.gov/programs-surveys/apes.html" target="_blank" rel="noreferrer">Census public employment survey</a>, <Data file="census-town-staff.csv">our extract</Data>.</Note>
      </Section>

      <Section id="unknown" title="What don’t we know yet?">
        <ul className="list-disc space-y-1 pl-5 text-sm text-stone-700">
          <li>Town staff by department since 2022, in full-time equivalents.</li>
          <li>What the 2024 public safety staffing study and the 2020 town staffing study recommended, from the reports themselves.</li>
          <li>Why K-8 staffing did not fall with enrollment from 2010 to 2016.</li>
          <li>Of each year’s cost growth, how much is more people, raises or benefit prices.</li>
          <li>What the earlier state payment was that ended after FY19.</li>
          <li>How tax bills and town staffing compare with similar towns.</li>
        </ul>
        <p className="mt-3 text-sm"><Link href="/budget/why/research" className="text-[var(--brand)] underline">Read the full research, with every source and the raw data</Link></p>
      </Section>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-xs leading-relaxed text-stone-500">{children}</p>;
}

function Dls() {
  return <a className="text-[var(--brand)] underline" href="https://dlsgateway.dor.state.ma.us/reports" target="_blank" rel="noreferrer">DOR Databank</a>;
}

function Data({ file, children }: { file: string; children: React.ReactNode }) {
  return <a className="text-[var(--brand)] underline" href={`/budget/why/data/${file}`}>{children}</a>;
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead><tr>{head.map((h, i) => <th key={i} className={`border-b border-stone-300 py-1 font-semibold text-stone-700 ${i ? "pl-3 text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i} className={`border-b border-stone-100 py-1 ${i ? "pl-3 text-right" : "text-stone-700"}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Amounts that add or take away, on one scale around a zero line. */
function Bars({ items }: { items: [string, number][] }) {
  const max = Math.max(...items.map(([, v]) => Math.abs(v)));
  return (
    <ul className="space-y-1.5">
      {items.map(([label, v]) => (
        <li key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_4.5rem] items-center gap-2 text-sm">
          <span className="text-stone-700">{label}</span>
          <span className="relative h-4 border-x border-transparent" aria-hidden>
            <span className="absolute inset-y-[-3px] left-1/3 w-px bg-stone-300" />
            <span className="absolute h-4 rounded-sm bg-[var(--brand)]"
              style={v < 0 ? { right: "66.67%", width: `${(Math.abs(v) / max) * 33}%` } : { left: "33.33%", width: `${(v / max) * 66}%` }} />
          </span>
          <span className="text-right font-semibold tabular-nums">{change(v)}</span>
        </li>
      ))}
    </ul>
  );
}

/** One column per fiscal year; the value sits above the first, last and every fourth, and in the hover title. */
function Columns({ label, items, fmt }: { label: string; items: { year: number; value: number }[]; fmt: (v: number) => string }) {
  const max = Math.max(...items.map((i) => i.value).filter(Number.isFinite));
  return (
    <div role="img" aria-label={`${label}: ${items.map((i) => `FY${i.year} ${fmt(i.value)}`).join(", ")}`} className="flex h-40 items-end gap-1">
      {items.map((i, n) => (
        <div key={i.year} title={`FY${i.year}: ${fmt(i.value)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
          <span className="whitespace-nowrap text-[11px] tabular-nums text-stone-600">{n % 4 === 0 || n === items.length - 1 ? fmt(i.value) : "\u00a0"}</span>
          <span className="w-full rounded-t-sm bg-[var(--brand)]" style={{ height: `${Math.max(0, i.value / max) * 75}%` }} />
          <span className="text-[11px] text-stone-500">’{String(i.year).slice(2)}</span>
        </div>
      ))}
    </div>
  );
}
