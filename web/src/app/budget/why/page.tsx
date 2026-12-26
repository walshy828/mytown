import Link from "next/link";
import { Suspense } from "react";
import { FamilyHead } from "@/components/family-tabs";
import { Stat, StatStrip } from "@/components/stat-strip";
import { PictureCard, Waterfall, YearsTable } from "@/components/money-pictures";
import { OpenOnHash } from "@/components/open-on-hash";
import { SectionNav } from "@/components/section-nav";
import { Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { Icon } from "@/components/visual";
import { AS_OF, getTaxStory, RESIDENTS } from "@/lib/tax-why";
import { getView } from "@/lib/view";
import { Chapter, Panel } from "../../schools/parts";

export const metadata = { title: "Why taxes rose" };

export default function WhyPage() {
  return (
    <div>
      <FamilyHead family="money" at="/budget/why" className="pb-2" name="Why taxes rose" line={<>Residents, students, staff and money, in FY2026 dollars so price rises are taken out. Researched {AS_OF}.</>} />
      <Suspense fallback={<Loading />}><Story /></Suspense>
    </div>
  );
}

const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const millions = (v: number) => `$${(v / 1e6).toFixed(1)}M`;
const change = (v: number) => `${v < 0 ? "−" : "+"}$${Math.abs(v / 1e6).toFixed(1)}M`;
const pct = (from: number, to: number) => { const p = Math.round((to / from - 1) * 100); return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`; };

/** The sentences are hand-written and dated (content/taxes/research.md); the figures beside them are read from the data. */
async function Story() {
  const research = (await getView()) === "research";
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
  spending.push(["Everything else", total - spending.reduce((s, [, v]) => s + v, 0)]);
  spending.sort((a, b) => b[1] - a[1]);

  const years = Array.from({ length: 17 }, (_, i) => 2010 + i);
  const above = years.filter((y) => y >= 2015).map((y) => ({ year: y,
    value: (at("schedule-a-revenues:state-revenue", y) ?? NaN) - (at("cherry-sheets:receipts:total-estimated-receipts", y) ?? NaN) }));

  const residents = [RESIDENTS[2010], RESIDENTS[2016], RESIDENTS[2026]], n0 = (v: number) => Math.round(v).toLocaleString("en-US");
  const perStaff = (d: string) => [2010, 2016, 2026].map((y) => people.students(d, y)! / people.staff(d, y)!);
  const townYears = ["2012", "2017", "2022"];

  return (
    <>
      <OpenOnHash />
      <SectionNav items={[
        { id: "now", label: "At a glance" }, { id: "people", label: "People" }, { id: "bill", label: "The bill" }, { id: "state", label: "State money" },
        { id: "schools", label: "School staff" }, { id: "town", label: "Town staff" }, { id: "unknown", label: "Still unknown" },
      ]} />
      <div className="space-y-12 pt-4">
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            <Stat icon="Users" label="Residents" value={pct(residents[0], residents[2])} note="2010 to 2026" href="#people" />
            <Stat icon="GraduationCap" label="K-8 students" value={pct(students[0], students[2])} note="2010 to 2026" href="#schools" />
            <Stat icon="School" label="K-8 staff" value={pct(staff[0], staff[2])} note="2010 to 2026" href="#schools" />
            <Stat icon="Briefcase" label="Town staff" value={pct(town["2012"].Total, town["2022"].Total)} note="2012 to 2022" href="#town" />
            <Stat icon="Banknote" label="Tax bill" value={pct(real(bill, 2010), real(bill, 2026))} note="After inflation, FY10 to FY26" href="#bill" />
          </StatStrip>
          <p className="max-w-4xl text-[17px] leading-relaxed text-stone-800">
            The town grew a little. The schools have fewer students and somewhat more staff, and town staffing overall held level.
            Spending rose faster than prices, mostly on benefits and public safety, and state money fell. <strong>Property taxes covered both.</strong>
          </p>
          <div className="grid items-stretch gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <div id="why" className="flex scroll-mt-28"><PictureCard id="why-title" icon="Scale" title="Why did tax revenue rise?" className="w-full" side={<span className="text-sm text-stone-600">FY15 to FY26, after inflation</span>}>
              <Waterfall fmt={change} signed={change} rows={[
                { label: "Growth in all the revenue the town spent", note: "What came in from every source rose by this much", value: revenue },
                { label: "Replacing lower state money", note: "The state sends less than it did", value: state },
                { label: "Less: growth in other revenue", note: "Fees, excise and other sources covered this much", value: taxes - revenue - state },
                { label: "More tax revenue a year", value: taxes, total: true },
              ]} />
              {research && <Note>Source: <Dls /></Note>}
            </PictureCard></div>
            <div id="spending" className="flex scroll-mt-28"><PictureCard id="spending-title" icon="TrendingUp" title="Where did the extra spending go?" className="w-full" side={<span className="text-sm text-stone-600">{change(total)} a year</span>}>
              <Bars items={spending} />
              <p className="mt-3 text-sm text-stone-600">School employees&apos; health and pensions are in the benefits line, not in education. Most of this is not new hires.</p>
              {research && <Note>Source: <Dls /></Note>}
            </PictureCard></div>
          </div>
        </div>

        <Chapter id="people" title="Who is here, and who works for the town?" answer={<>There are {pct(residents[0], residents[2]).slice(1)} more residents than in 2010 and {n0(students[0] - students[2])} fewer K-8 students. <strong>Per resident, school staffing has barely moved.</strong></>}>
          <Panel icon="Users" title="Residents, students and K-8 staff" note="Each row has its own scale. Staff are full-time equivalents.">
            <YearsTable head="" years={["2010", "2016", "2026"]} rows={[
              { label: "Residents", values: residents, fmt: n0, change: pct(residents[0], residents[2]) },
              { label: "K-8 students", values: students, fmt: n0, change: pct(students[0], students[2]) },
              { label: "K-8 staff", values: staff, fmt: n0, change: pct(staff[0], staff[2]) },
              { label: "K-8 staff per 1,000 residents", values: staff.map((v, i) => (v / residents[i]) * 1000), fmt: (v) => v.toFixed(1), change: pct(staff[0] / residents[0], staff[2] / residents[2]) },
            ]} />
            {research && <Note>Sources: <Data file="enrollment.csv">enrollment</Data> and <Data file="school-staff-fte.csv">staffing</Data> (state data); residents from the 2010 Census and DOR estimates.</Note>}
          </Panel>
        </Chapter>

        <div className="grid items-start gap-x-6 gap-y-12 lg:grid-cols-2 [&>*]:min-w-0">
          <Chapter id="bill" title="What do taxpayers pay now?" answer={<>The average single-family bill went from {money(real(bill, 2010))} to <strong>{money(real(bill, 2026))}</strong>, and all property tax from {millions(real("levies-by-class:total-levy", 2010))} to {millions(real("levies-by-class:total-levy", 2026))}.</>}>
            <Panel icon="House" title="Average single-family bill" note="FY2026 dollars">
              <Columns label="Average single-family bill, FY2026 dollars" items={years.map((y) => ({ year: y, value: real(bill, y) }))} fmt={(v) => `$${(v / 1000).toFixed(1)}k`} />
              <p className="mt-3 text-sm text-stone-600">As a share of income the bill has not clearly risen: {at(share, 2010)?.toFixed(1)}% of income per resident in FY10 and {at(share, 2026)?.toFixed(1)}% in FY26.
                FY27 shows {at(share, 2027)?.toFixed(1)}%, mostly because the income figure dropped; it swings from year to year.</p>
              {research && <Note>Income is the DOR figure. Source: <Dls /></Note>}
            </Panel>
          </Chapter>
          <Chapter id="state" title="What happened to state money?" answer={<>It fell in two steps. <strong>Debt payments also fell</strong>, which offsets much of the loss.</>}>
            <Panel icon="Landmark" title="State money beyond yearly state aid" note="Not adjusted for inflation">
              <Columns label="State revenue above yearly state aid" items={above} fmt={(v) => `$${(Math.max(v, 0) / 1e6).toFixed(1)}M`} />
              <p className="mt-3 text-sm text-stone-600">The second step matches the state&apos;s payments toward past school building ($920,943 in{" "}
                {research ? <Link href="/documents/228?page=35" className="text-[var(--brand)] underline">FY23</Link> : "FY23"}, then none). No document found yet confirms the first.</p>
              {research && <Note>Source: <Dls /></Note>}
            </Panel>
          </Chapter>
        </div>

        <Chapter id="schools" title="Why more school staff with fewer students?" answer={<>Most of Southborough&apos;s change came from 2010 to 2016: students fell by {students[0] - students[1]} and staff held. <strong>The whole state moved the same way.</strong></>}>
          <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="lg:col-span-8">
              <Panel icon="GraduationCap" title="Students per staff member" note="Fewer students per staff member means more staff for each child.">
                <YearsTable shared head="" years={["2010", "2016", "2026"]} rows={["Southborough", "Northborough", "Hopkinton", "Northboro-Southboro", "Massachusetts"].map((d) => ({
                  label: d === "Northboro-Southboro" ? "Algonquin" : d === "Southborough" || d === "Northborough" ? `${d} K-8` : d, values: perStaff(d), fmt: (v: number) => v.toFixed(1),
                }))} />
                {research && <Note>Sources: <Data file="school-staff-fte.csv">staffing</Data>, <Data file="enrollment.csv">enrollment</Data>.</Note>}
              </Panel>
            </div>
            <div className="lg:col-span-4">
              <Panel icon="UserPlus" title="Who was added">
                <p className="text-[15px] leading-relaxed text-stone-700">Paraprofessionals grew, and so did the share of students with disabilities and English learners. How much one caused the other has not been shown.</p>
                <p className="mt-3 text-sm"><Link href="/schools" className="font-medium text-[var(--brand)] hover:underline">The schools today →</Link></p>
              </Panel>
            </div>
          </div>
        </Chapter>

        <Chapter id="town" title="What happened to town staff?" answer={<>Police and fire grew and other departments shrank, so the total held level: <strong>{town["2012"].Total} full-time in 2012 and {town["2022"].Total} in 2022</strong>.</>}>
          <Panel icon="Briefcase" title="Full-time town staff, not schools" note="March headcounts. The last count is 2022; more police positions were added after it.">
            <YearsTable shared head="" years={townYears} rows={["Police", "Fire", "Administration and finance", "Highways", "Everything else", "Total"].map((g) => ({ label: g, values: townYears.map((y) => town[y][g] ?? 0), strong: g === "Total" }))} />
            {research && <Note>Source: <a className="text-[var(--brand)] underline" href="https://www.census.gov/programs-surveys/apes.html" target="_blank" rel="noreferrer">Census public employment survey</a>, <Data file="census-town-staff.csv">our extract</Data>.</Note>}
          </Panel>
          <p className="mt-3 text-sm"><Link href="/departments/staff" className="font-medium text-[var(--brand)] hover:underline">Who works for the town now →</Link></p>
        </Chapter>

        <Chapter id="unknown" title="What don't we know yet?" answer="The records so far don't settle these.">
          <ul className="grid gap-x-8 gap-y-2.5 text-[15px] leading-snug text-stone-700 md:grid-cols-2">
            {["Town staff by department since 2022, in full-time equivalents.",
              "What the 2024 public safety staffing study and the 2020 town staffing study recommended, from the reports themselves.",
              "Why K-8 staffing did not fall with enrollment from 2010 to 2016.",
              "Of each year's cost growth, how much is more people, raises or benefit prices.",
              "What the earlier state payment was that ended after FY19.",
              "How tax bills and town staffing compare with similar towns."].map((t) => <li key={t} className="flex gap-2"><Icon name="CircleHelp" size={16} className="mt-0.5 shrink-0 text-[var(--brand)]" />{t}</li>)}
          </ul>
          <p className="mt-4 text-sm"><Link href="/budget/why/research" className="font-medium text-[var(--brand)] hover:underline">Read the full research, with every source and the raw data →</Link></p>
        </Chapter>
        <SimpleFoot research={research} />
      </div>
    </>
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

/** Amounts that add or take away, on one scale around a zero line. */
function Bars({ items }: { items: [string, number][] }) {
  const max = Math.max(...items.map(([, v]) => Math.abs(v)));
  return (
    <ul className="space-y-3">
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
