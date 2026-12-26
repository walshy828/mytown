import Link from "next/link";
import { Suspense } from "react";
import { BarChart, IndexChart, LineChart, type Fmt } from "@/components/charts";
import { RangeToggle } from "@/components/range";
import { SectionNav } from "@/components/section-nav";
import { SimpleFoot } from "@/components/view";
import { FORMATS, type FmtName } from "@/lib/fmt";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { PictureCard, ThenNowBars, TownStrip } from "@/components/money-pictures";
import { OpenOnHash } from "@/components/open-on-hash";
import { PickOne } from "@/components/pick-one";
import { Stat, StatStrip } from "@/components/stat-strip";
import { Card, Empty, Loading } from "@/components/ui";
import { at, getDemographics, getDistrictEnrollment, getPeerRows, getPeerSeries, share, type DemoPoint } from "@/lib/about";
import type { ChartHelp } from "@/lib/budget-help";
import { getFiscalMetrics, getSchoolStats } from "@/lib/dashboard";
import { toRealDollars } from "@/lib/inflation";
import { getAlgonquin } from "@/lib/schools";
import {
  groupSeries, movingNow, reservesFinding, spendingByGroup, spendingFinding, SPENDING_GROUPS, taxFinding, thenVsNow, type FiscalPt,
} from "@/lib/town-numbers";
import { getView } from "@/lib/view";
import { Icon } from "@/components/visual";
import { Term } from "@/components/help";
import { CTHRU, getStatePayments, getStudentsDoing, HOME, schoolYear, stateAid, stateAidFinding } from "@/lib/state-data";

import {
  businessShare, chapter70, cherryFinding, cherryLines, cherryYears, debtEqvPct, debtFinding, debtPerCapita, debtServicePct, debtSeries,
  stabilizationFinding, stabilizationPct, stabilizationSeries, tidyVoteText, votesFinding,
} from "@/lib/databank";
import { getProp25Votes } from "@/lib/prop25";

import { CherryTable, Finding, MovingNow, Notes, ShareBar, VotesTable } from "./parts";
import { Chapter, Panel } from "../schools/parts";

export const metadata = { title: "Town by the numbers" };

export default function AboutPage() {
  return (
    <Suspense fallback={<Loading />}>
      <About />
    </Suspense>
  );
}

const { num, pct, fullUsd, rate, usd } = FORMATS;
/** Charts take a format by name (functions can't be passed to client components), so map a known formatter back to its name. */
const fmtName = (f: Fmt): FmtName => (Object.entries(FORMATS).find(([, v]) => v === f)?.[0] ?? "num") as FmtName;
const label = (p: DemoPoint) => ({ label: String(p.year), value: p.value });
const fyLabel = (p: { fiscal_year: number; value: number }) => ({ label: `FY${String(p.fiscal_year).slice(2)}`, value: p.value });

const HELP: Record<string, ChartHelp> = {
  population: { what: "People living in town, from the Census Bureau's American Community Survey. These are 5-year averages, so they move smoothly, lag real change, and differ a little from the full 10-year counts (2000: 8,781, 2010: 9,767, 2020: 10,450).", why: "More people means more demand for schools, roads and services, and also more households sharing the tax bill.", lean: "neutral" },
  young: { what: "Share of residents under 18: children in school now or soon to be. Read it beside the 65-and-older chart to see how the town's age mix is shifting.", why: "A younger town drives school enrollment and school costs, the largest part of the budget.", lean: "neutral" },
  old: { what: "Share of residents 65 or older, the age when most people retire. Read it beside the under-18 chart to see how the town's age mix is shifting.", why: "An older town leans more on senior services, and households on fixed incomes feel tax increases more.", lean: "neutral" },
  bill: { what: "The typical yearly property tax bill on a single-family home, as reported to the state.", why: "This is what a typical household actually pays, so it is the most direct measure of the cost of living here.", good: "Flat or slow growth.", watch: "Compare with income: a bill can rise while still taking the same share of what households earn.", lean: "up-bad" },
  income: { what: "The tax bill as a percentage of the town's per-capita income. It shows whether taxes are growing faster than what residents earn.", why: "Whether taxes are affordable depends on income, not just dollars. A rising share means taxes are taking a bigger bite.", lean: "up-bad" },
  ratio: { what: "Commercial dollars of tax per $1,000 of value divided by the residential rate. A higher ratio means businesses carry more of the load per dollar of value.", why: "It shows who carries the tax load. A higher ratio shifts cost from homeowners to businesses.", lean: "neutral" },
  parcels: { what: "Count of taxable single-family properties. A rough measure of how fast the town has added houses.", why: "More homes widen the tax base, which can slow the growth of each bill, but also adds students and service demand.", lean: "neutral" },
};
async function About() {
  const [demo, fiscal, school, enroll, peerUnits, peerPop, doing, payments, votes] = await Promise.all([
    getDemographics(), getFiscalMetrics(), getSchoolStats(), getDistrictEnrollment(), getPeerSeries("building-permits:units"), getPeerSeries("census:population"),
    getStudentsDoing(), getStatePayments(), getProp25Votes()]);
  // `home` = the town's own metric name when it differs from the peer one; `calendar` = a calendar year, not a fiscal year.
  const PEER_METRICS: { metric: string; title: string; fmt: Fmt; home?: string; calendar?: boolean }[] = [
    { metric: "census:population", title: "Population", fmt: num, home: "population", calendar: true },
    { metric: "census:median-household-income", title: "Median household income", fmt: fullUsd, home: "median-household-income", calendar: true },
    { metric: "census:median-home-value", title: "Median home value", fmt: fullUsd, home: "median-home-value", calendar: true },
    { metric: "census:median-age", title: "Median age", fmt: (n) => n.toFixed(1), home: "median-age", calendar: true },
    { metric: "average-single-family-tax-bill:single-family-tax-bill", title: "Average single-family tax bill", fmt: fullUsd },
    { metric: "average-single-family-tax-bill:average-tax-bill-as-a-of-income", title: "Tax bill as a share of income", fmt: pct },
    { metric: "tax-rates-by-class:residential", title: "Residential tax rate (per $1,000)", fmt: rate },
    { metric: "average-single-family-tax-bill:dor-income-per-capita", title: "Income per capita", fmt: fullUsd },
    { metric: "affordable-housing:percent", title: "Affordable housing (share of homes, 10% goal)", fmt: pct, calendar: true },
  ];
  const peerTables = (await Promise.all(PEER_METRICS.map(async (m) => ({ ...m, data: await getPeerRows(m.metric, "Southborough") })))).filter((m) => m.data);
  const f = (name: string) => fiscal.get(name);
  const pop = demo.get("population"), hh = demo.get("households"), units = demo.get("housing-units");

  const bill = f("average-single-family-tax-bill:single-family-tax-bill");
  const billPct = f("average-single-family-tax-bill:average-tax-bill-as-a-of-income");
  const parcels = f("average-single-family-tax-bill:single-family-parcels");
  const resRate = f("tax-rates-by-class:residential"), comRate = f("tax-rates-by-class:commercial");
  const ratio = resRate && comRate ? comRate.flatMap((c) => { const r = resRate.find((x) => x.fiscal_year === c.fiscal_year); return r ? [{ fiscal_year: c.fiscal_year, value: c.value / r.value, unit: "ratio" }] : []; }) : [];

  // New homes authorized per year (Census permits survey). Trailing years the town only partly reported are preliminary, so they are left off.
  const permitUnits = (y: number) => ["units-1", "units-2", "units-3-4", "units-5-plus"].reduce((t, k) => t + (at(demo.get(`building-permits:${k}`), y)?.value ?? 0), 0);
  const permitMonths = demo.get("building-permits:months-reported") ?? [];
  const permitYears = (demo.get("building-permits:units-1") ?? []).map((p) => p.year);
  let lastFull = permitYears.at(-1);
  while (lastFull !== undefined && lastFull > (permitYears[0] ?? 0) && (permitMonths.find((m) => m.year === lastFull)?.value ?? 12) < 12 && lastFull >= new Date().getFullYear() - 3) lastFull--;
  const permitPts = permitYears.filter((y) => lastFull !== undefined && y <= lastFull).map((y) => ({ label: String(y), value: permitUnits(y) }));
  const last10 = permitYears.filter((y) => lastFull !== undefined && y <= lastFull).slice(-10);
  const multi10 = last10.reduce((t, y) => t + permitUnits(y) - (at(demo.get("building-permits:units-1"), y)?.value ?? 0), 0);
  const all10 = last10.reduce((t, y) => t + permitUnits(y), 0);
  // New homes a year per 1,000 residents over the same ten years, town and peers (population from the last year of the window).
  const endY = last10.at(-1), startY = last10[0];
  const perK = (units: number, popValue?: number) => (popValue && last10.length ? units / last10.length / (popValue / 1000) : null);
  const permitRows = endY ? [
    { municipality: "Southborough", value: perK(all10, at(pop, endY)?.value) },
    ...[...peerUnits].map(([name, pts]) => ({ municipality: name, value: perK(pts.filter((p) => p.year >= startY && p.year <= endY).reduce((t, p) => t + p.value, 0), peerPop.get(name)?.find((p) => p.year === endY)?.value) })),
  ].filter((r) => r.value !== null) : [];
  const shi = demo.get("affordable-housing:percent"), shiUnits = at(demo.get("affordable-housing:shi-units"));
  const split = ratio.some((r) => Math.abs(r.value - 1) > 0.001);

  // K-8 enrollment: the latest year we have, against residents under 18
  const k8 = [...school].filter(([k]) => k.startsWith("enrollment|") && k.endsWith("|All K-8|")).map(([k, v]) => ({ fy: Number(k.split("|")[1]), v })).sort((a, b) => a.fy - b.fy);
  const k8Now = k8.at(-1);
  const schools = k8Now ? ["Woodward", "Finn", "Neary", "Trottier"].flatMap((s) => { const v = school.get(`enrollment|${k8Now.fy}|${s}|`); return v ? [{ label: s, value: v }] : []; }) : [];

  const unitMix = [...demo.keys()].filter((k) => k.startsWith("housing-units:")).flatMap((k) => { const p = at(demo.get(k)); return p ? [{ label: k.split(":")[1], value: p.value, year: p.year }] : []; });
  const owner = at(demo.get("owner-occupied-homes")), renter = at(demo.get("renter-occupied-homes"));
  const hasDemo = demo.has("population");
  const popNow = at(pop), hhNow = at(hh);
  const research = (await getView()) === "research";
  const src = (s: string) => (research ? s : undefined);
  const line = (title: string, subtitle: string, pts: { label: string; value: number }[], fmt: Fmt, help: ChartHelp, source: string, zero = false, wide = false) =>
    pts.length >= 2 ? <LineChart title={title} subtitle={subtitle} points={pts} fmt={fmtName(fmt)} zeroBased={zero} wide={wide} help={help} source={src(source)} /> : null;
  const CENSUS = "U.S. Census Bureau (decennial census and American Community Survey 5-year estimates)";
  const DLS = "Massachusetts DLS Municipal Databank";
  const SCHED_A = "MA Division of Local Services, Schedule A (general fund, as filed by the town)";
  const fy2 = (n: number) => `FY${String(n).slice(2)}`;
  const fyPts = (pts: FiscalPt[] | undefined, k = 1) => (pts ?? []).filter((p) => p.value > 0).map((p) => ({ label: fy2(p.fiscal_year), value: p.value * k }));

  // ---- money: general fund spending by group (Schedule A) ----
  const t = thenVsNow(fiscal);
  const spendFinding = spendingFinding(t);
  const nowByGroup = t ? spendingByGroup(fiscal, t.now) : null;
  const educ = t?.rows.find((r) => r.id === "education");
  const algonquin = getAlgonquin();
  const algo = t ? algonquin?.assessments.find((a) => a.fy === t.now) : undefined;
  const groupIndex = t ? SPENDING_GROUPS.flatMap((g) => {
    const pts = groupSeries(fiscal, g.id);
    const base = pts[0]?.value;
    return pts.length >= 2 && base ? [{ name: g.label.replace(/ \(.*\)/, ""), color: PEER_COLORS[SPENDING_GROUPS.indexOf(g) % PEER_COLORS.length], points: pts.map((p) => ({ label: fy2(p.fiscal_year), value: (100 * p.value) / base })) }] : [];
  }) : [];
  const totalPts = fyPts(fiscal.get("expenditures-by-function:total-expenditures"));
  // Payroll (Schedule A personnel): people the town reported paying and their wages, town and school departments together.
  const staffPts = fyPts(fiscal.get("schedule-a-personnel:total-employees"));
  const wagePts = fyPts(fiscal.get("schedule-a-personnel:total-salaries-and-wages"));
  const payroll = (() => {
    const emp = (fiscal.get("schedule-a-personnel:total-employees") ?? []).filter((p) => p.value > 0);
    const wag = (fiscal.get("schedule-a-personnel:total-salaries-and-wages") ?? []).filter((p) => p.value > 0);
    if (emp.length < 2 || wag.length < 2) return null;
    const [e0, e1, w0, w1] = [emp[0], emp.at(-1)!, wag[0], wag.at(-1)!];
    const spend = fiscal.get("expenditures-by-function:total-expenditures")?.find((p) => p.fiscal_year === w1.fiscal_year)?.value;
    const pctUp = (a: number, b: number) => Math.round(100 * (b / a - 1));
    const finding = `The town reported ${e1.value.toLocaleString("en-US")} employees in FY${e1.fiscal_year}, up from ${e0.value.toLocaleString("en-US")} in FY${e0.fiscal_year} (${pctUp(e0.value, e1.value)}% more), ` +
      `paid ${usd(w1.value)} in salaries and wages, up ${pctUp(w0.value, w1.value)}% from ${usd(w0.value)}` +
      (spend ? `. Pay is ${Math.round((100 * w1.value) / spend)}% of general fund spending, before benefits, which are counted under fixed costs.` : ".");
    return { e1, w1, finding, spendShare: spend ? (100 * w1.value) / spend : null };
  })();

  // ---- taxes, savings ----
  const taxLine = taxFinding(fiscal);
  const resNow = resRate?.at(-1), billNow = bill?.at(-1);
  const room = f("levy-limit:excess-levy-capacity"), roomNow = room?.at(-1);
  const levy = f("levy-limit:total-tax-levy"), maxLevy = f("levy-limit:maximum-levy-limit");
  const freeCash = f("free-cash:certified-free-cash-as-of-7-1"), freeCashPct = f("free-cash:certified-free-cash-as-a-of-the-budget");
  const fcNow = freeCash?.at(-1), fcPctNow = freeCashPct?.find((p) => p.fiscal_year === fcNow?.fiscal_year);
  const reserveLine = reservesFinding(fiscal);
  const billChange = (() => {
    const pts = (bill ?? []).filter((p) => p.value > 0), n = pts.at(-1), o = pts.find((p) => p.fiscal_year === (n?.fiscal_year ?? 0) - 10) ?? pts[0];
    return n && o && o.fiscal_year < n.fiscal_year ? `${n.value >= o.value ? "+" : "−"}${Math.abs(Math.round((n.value / o.value - 1) * 100))}% since FY${o.fiscal_year}` : undefined;
  })();
  const real = bill ? toRealDollars(bill) : null;

  // ---- people, homes, schools: findings from the same numbers as the charts ----
  const popLine = (() => {
    if (!popNow || !hhNow) return null;
    const p0 = pop?.find((p) => p.year === 2000), old = at(share(demo.get("population-65-plus"), pop)), young = at(share(demo.get("population-under-18"), pop)), inc = at(demo.get("median-household-income"));
    return `${num(popNow.value)} people live in ${num(hhNow.value)} households (${popNow.year})${p0 ? `, up ${Math.round((popNow.value / p0.value - 1) * 100)}% since the 2000 census` : ""}.${old && young ? ` ${old.value.toFixed(0)}% of residents are 65 or older and ${young.value.toFixed(0)}% are under 18.` : ""}${inc ? ` Median household income is ${fullUsd(inc.value)}.` : ""}`;
  })();
  const sb = enroll.get("Southborough")?.filter((p) => p.year >= 2005);
  // The state's count, not the budget books': one book counts preschoolers where the next does not, so their years can't be compared.
  const sbNow = sb && sb.length > 1 ? sb.at(-1) : undefined, sbChange = sbNow ? Math.round((sbNow.value / sb![0].value - 1) * 100) : 0;
  const enrollLine = (() => {
    if (!sb || sb.length < 2) return null;
    const chg = (pts: DemoPoint[]) => pts.at(-1)!.value / pts.find((p) => p.year === sb[0].year)!.value - 1;
    const peers = [...enroll].filter(([n, pts]) => n !== "Southborough" && n !== "Northboro-Southboro Regional" && pts.some((p) => p.year === sb[0].year));
    const shrank = peers.filter(([, pts]) => chg(pts) < 0).length;
    return `PreK-8 enrollment is ${num(sb.at(-1)!.value)}, ${chg(sb) < 0 ? "down" : "up"} ${Math.abs(Math.round(chg(sb) * 100))}% since ${sb[0].year}${peers.length ? `; ${shrank} of ${peers.length} nearby districts shrank over the same period` : ""}.`;
  })();
  const homesLine = [
    all10 > 0 ? `About ${Math.round(all10 / last10.length)} new homes a year were permitted in ${last10[0]}–${last10.at(-1)}, ${multi10 === 0 ? "all single-family" : `${Math.round((100 * (all10 - multi10)) / all10)}% single-family`}.` : null,
    shi?.length ? `${shi.at(-1)!.value.toFixed(1)}% of homes count as affordable under Chapter 40B (goal: 10%).` : null,
  ].filter(Boolean).join(" ");

  const [moneyTopics, schoolTopics, devTopics] = await Promise.all([movingNow("budget"), movingNow("schools"), movingNow("development")]);
  const income = at(demo.get("median-household-income"));
  const absNow = doing?.absence.get(HOME)?.at(-1);
  const aid = stateAid(payments);
  // ---- Databank: votes past Proposition 2½, business share of the levy, debt, stabilization, cherry sheets ----
  const voteLine = votesFinding(votes);
  const biz = businessShare(fiscal);
  const debt = debtSeries(fiscal), debtNow = debt.at(-1);
  const debtPer = debtPerCapita(fiscal), debtSvc = debtServicePct(fiscal), debtEqv = debtEqvPct(fiscal);
  const debtLine = debtFinding(fiscal);
  const stab = stabilizationSeries(fiscal), stabPct = stabilizationPct(fiscal), stabLine = stabilizationFinding(fiscal);
  const cherry = cherryYears(fiscal), ch70 = chapter70(fiscal);
  const cherryLine = cherryFinding(cherry, ch70);
  const cherryNow = cherry.at(-1);
  const cherryPts = (f: (c: (typeof cherry)[number]) => number) => cherry.map((c) => ({ label: fy2(c.fy), value: f(c) }));
  const hasAid = !!aid || cherry.length > 1;
  const spendYear = t?.now;
  const taxYear = billNow?.fiscal_year;

  // ---- the first screen's chart picker: one figure over time, in place ----
  const picksAt = (wide: boolean) => [
    { id: "bill", tab: "Tax bill", panel: line("Average single-family tax bill", "Typical yearly bill", (bill ?? []).map(fyLabel), fullUsd, HELP.bill, DLS, true, wide) },
    { id: "spending", tab: "Spending", panel: totalPts.length >= 2 ? <LineChart wide={wide} title="General fund spending" subtitle="What the town spent each year" points={totalPts} fmt="usd" zeroBased source={src(SCHED_A)} help={SPEND_HELP} /> : null },
    { id: "savings", tab: "Free cash", panel: line("Free cash", "Certified savings as of July 1", fyPts(freeCash), usd, SAVE_HELP, DLS, true, wide) },
    { id: "debt", tab: "Debt", panel: line("Debt owed", "Long-term debt outstanding at year end", fyPts(debt), usd, DEBT_HELP, DLS, true, wide) },
    { id: "students", tab: "Students", panel: sb && sb.length > 1 ? <LineChart wide={wide} title="Southborough schools (PreK-8)" subtitle="Students enrolled, October count" points={sb.map((p) => ({ label: String(p.year), value: p.value }))} fmt="num" help={ENROLL_HELP} source={src("Massachusetts DESE")} /> : null },
    { id: "residents", tab: "Residents", panel: line("Population", "Residents in town", (pop ?? []).filter((p) => p.year >= 2012).map(label), num, HELP.population, CENSUS, false, wide) },
  ].filter((x) => x.panel);
  // A phone gets the narrow drawing: the wide one's labels shrink too small to read there.
  const narrow = picksAt(false);
  const picks = picksAt(true).map((x, i) => ({ ...x, panel: <><div className="sm:hidden">{narrow[i].panel}</div><div className="max-sm:hidden">{x.panel}</div></> }));
  // Nearby towns: the town's own figure beside its peers' for the same year.
  const peers = [
    ...peerTables.map((m) => {
      const own = f(m.metric) ?? (demo.get(m.home ?? m.metric) ?? []).map((p) => ({ fiscal_year: p.year, value: p.value }));
      return { key: m.metric, title: m.title, year: m.data!.year, calendar: m.calendar, fmt: m.fmt, note: undefined as string | undefined,
        rows: [...m.data!.rows, ...own.filter((p) => p.fiscal_year === m.data!.year).map((p) => ({ municipality: HOME, value: p.value }))] };
    }),
    ...(permitRows.length > 2 ? [{ key: "permits", title: "New homes a year per 1,000 residents", year: endY!, calendar: true, fmt: ((n) => n.toFixed(1)) as Fmt, rows: permitRows as { municipality: string; value: number }[],
      note: `Average over ${startY}–${endY}. Census permit counts; towns that skip months are estimated.` }] : []),
  ].filter((m) => m.rows.some((r) => r.municipality === HOME) && m.rows.length > 2);

  return (
    <div>
      <OpenOnHash />
      <FamilyHead family="money" at="/about" className="pb-2" name="Town by the numbers" line="Spending, taxes, savings, schools and people, year by year." />
      <SectionNav items={[
        { id: "now", label: "At a glance" }, { id: "money", label: "Spending" }, ...(hasAid ? [{ id: "state-aid", label: "State aid" }] : []), { id: "taxes", label: "Taxes" },
        { id: "reserves", label: "Savings and debt" }, { id: "schools", label: "Schools" }, { id: "people", label: "People and homes" }, ...(peers.length ? [{ id: "peers", label: "Nearby towns" }] : []),
      ]} />
      <div className="space-y-12 pt-4">
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            {popNow && <Stat icon="Users" label={`Residents, ${popNow.year}`} value={num(popNow.value)} note={hhNow ? `In ${num(hhNow.value)} households` : ""} href="#people" />}
            {income && <Stat icon="Briefcase" label="Median income" value={fullUsd(income.value)} note={`Per household, ${income.year}`} href="#people" />}
            {billNow && <Stat icon="House" label={`Average bill, FY${String(billNow.fiscal_year).slice(2)}`} value={fullUsd(billNow.value)} note={billChange} href="#taxes" />}
            {t && <Stat icon="Banknote" label={`Spending, FY${String(t.now).slice(2)}`} value={usd(t.total.now)} note={t.total.pct !== null ? `${t.total.pct >= 0 ? "+" : "−"}${Math.abs(Math.round(t.total.pct))}% since FY${t.then}` : ""} href="#money" />}
            {sbNow && <Stat icon="GraduationCap" label="PreK-8 students" value={num(sbNow.value)} note={`In ${sbNow.year}, ${sbChange < 0 ? "down" : "up"} ${Math.abs(sbChange)}% since ${sb![0].year}`} href="#schools" />}
          </StatStrip>
          <div className="grid items-stretch gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            {picks.length > 0 && (
              <PictureCard id="over-time" icon="TrendingUp" title="One figure over time" side={<RangeToggle />} className="lg:col-span-7">
                <PickOne label="Pick a figure" look="pills" start={picks[0].id} choices={picks} className="[&_figure]:border-0 [&_figure]:p-0 [&_figure]:pt-3" />
              </PictureCard>
            )}
            {t && nowByGroup && (
              <PictureCard id="each-dollar" icon="Banknote" title={`Where each dollar went, FY${String(t.now).slice(2)}`} className="lg:col-span-5">
                <div className="flex h-full flex-col"><div className="flex-1"><ShareBar title={`Where each dollar went, FY${t.now}`} items={SPENDING_GROUPS.flatMap((g) => (nowByGroup.has(g.id) ? [{ label: g.label.replace(/ \(.*\)/, ""), value: nowByGroup.get(g.id)! }] : []))} /></div>
                <p className="mt-4 border-t border-stone-100 pt-3 text-sm"><Link href="/budget#spending" className="font-medium text-[var(--brand)] hover:underline">The budget, line by line →</Link></p></div>
              </PictureCard>
            )}
          </div>
        </div>
        {!hasDemo && (
        <Empty>
          Population and housing figures come from the Census Bureau and haven&apos;t been collected yet. Add a free <code>CENSUS_API_KEY</code> to <code>.env</code>,
          then run <code>towndigest run --town southborough-ma --sources census</code>. Tax and school figures below are already available.
        </Empty>
      )}

        {t && (
          <Chapter id="money" title="What does the town spend?" answer={spendFinding}>
            <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
              <div className="lg:col-span-7">
                <Panel icon="TrendingUp" title="Then and now" note="General fund, not adjusted for inflation">
                  <ThenNowBars rows={t.rows} then={fy2(t.then)} now={fy2(t.now)} fmt={usd} />
                  {algo && educ && (
                    <p className="mt-4 text-sm text-stone-600">
                      Of the {usd(educ.now)} for education, {usd(algo.sb_assessment)} was Southborough&apos;s share of Algonquin Regional High School
                      {research && algonquin?.assessments_cite && <> (<Link href={algonquin.assessments_cite.doc ? `/documents/${algonquin.assessments_cite.doc}?page=${algonquin.assessments_cite.page ?? 1}` : algonquin.assessments_cite.url ?? "#"} className="text-[var(--brand)] hover:underline">{algonquin.assessments_cite.label ?? "regional budget book"}</Link>)</>}.
                    </p>
                  )}
                </Panel>
              </div>
              {payroll && (
                <div className="lg:col-span-5">
                  <Panel icon="Users" title="Staff and pay" note="Town and school departments together">
                    <div className="grid grid-cols-2 gap-4">
                      <Big value={payroll.e1.value.toLocaleString("en-US")} label={`employees, FY${String(payroll.e1.fiscal_year).slice(2)}`} />
                      <Big value={usd(payroll.w1.value)} label={payroll.spendShare ? `in pay, ${Math.round(payroll.spendShare)}% of spending` : "in salaries and wages"} />
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-stone-700">{payroll.finding}</p>
                  </Panel>
                </div>
              )}
            </div>
            <div className="mt-3">
              <Fold sub id="money-years" title="Spending and staff, year by year" gist="Total, each group's growth, employees, pay" open={research}>
                <div className={GRID}>
                  {totalPts.length >= 2 && <LineChart title="General fund spending" subtitle="What the town actually spent each year" points={totalPts} fmt="usd" zeroBased source={src(SCHED_A)}
                help={{ what: "Total general fund spending each fiscal year, as the town filed it with the state after the year ended.", why: "It is the town's real operating cost, as opposed to the budget voted before the year began.", lean: "neutral" }} />}
              {groupIndex.length > 1 && <IndexChart title="Each group's growth since the first year" subtitle={`Every line starts at 100 in ${groupIndex[0].points[0].label}`} series={groupIndex} source={src(SCHED_A)}
                help={{ what: "How fast each kind of spending has grown, whatever its size. A line at 150 means spending is half again what it was in the starting year.", why: "Big, steady groups like schools can grow slower than small ones; this shows which categories are pulling the total up.", lean: "neutral" }} />}
                  {staffPts.length >= 2 && <LineChart title="Employees" subtitle="People the town reported paying in the year" points={staffPts} fmt="num" zeroBased source={src(`${SCHED_A}, personnel`)}
                  help={{ what: "The number of employees the town reported to the state for the year, town and school departments together. It counts people, so part-time and seasonal staff count the same as full-time.", why: "People are the town's biggest cost: pay here, and their health insurance and pensions under fixed costs.", lean: "neutral" }} />}
                {wagePts.length >= 2 && <LineChart title="Salaries and wages" subtitle="Total pay, before benefits" points={wagePts} fmt="usd" zeroBased source={src(`${SCHED_A}, personnel`)}
                  help={{ what: "Everything the town paid its employees in salaries and wages in the year. Health insurance, pensions and other benefits are not included; they show under fixed costs.", why: "Pay raises in new contracts and added positions both show up here first.", lean: "up-bad" }} />}
                </div>
                {research && <Notes source={`${SCHED_A}, and its personnel report`}
                  cant="General fund only, not water, sewer or other enterprise funds. Schedule A is what was spent; the budget the town votes is on the Money page. Head counts include part-time and seasonal staff, so pay per employee isn't a real average salary, and the state's report doesn't split town from school staff." />}
              </Fold>
            </div>
            <MovingNow topics={moneyTopics} />
          </Chapter>
        )}

        {hasAid && (
          <Chapter id="state-aid" title="What does the state send?" answer={[aid ? stateAidFinding(aid) : null, cherryLine].filter(Boolean).join(" ")}>
            {cherry.length > 1 && cherryNow && (
              <div className={GRID}>
                <LineChart title="Net state aid" subtitle="Aid to the town minus state charges, per the cherry sheet" points={cherryPts((c) => c.net)} fmt="usd" zeroBased source={src("DLS Municipal Databank, cherry sheets (the newest year is the state's estimate)")}
                  help={{ what: "What the state sends the town (mostly school aid) minus what it charges back (such as the MBTA, charter school tuition and mosquito control).", why: "Net aid is money the town doesn't have to raise from property taxes. If it falls, taxes or cuts have to cover the gap.", good: "Rising net aid helps the budget; it grows when the state's school aid formula pays more.", watch: "Charges can grow faster than aid, especially charter school tuition and transit.", lean: "up-good", upMeans: "the state is covering more of the town's costs", downMeans: "the town has to cover more itself" }} />
                {ch70.length > 1 && <LineChart title="Chapter 70 school aid" subtitle="The state's main aid for local schools" points={ch70.map(fyLabel)} fmt="usd" zeroBased source={src("DLS Municipal Databank, cherry sheets")}
                  help={{ what: "Chapter 70 is the state's formula aid for K-12 schools. It is most of the aid the town receives.", why: "It decides how much of the schools' cost the state covers before local taxes do.", good: "Rising Chapter 70 aid reduces the pressure on local taxes.", watch: "A town with high property wealth, like Southborough, gets little more than a minimum increase each year.", lean: "up-good", upMeans: "the state pays more of the school bill", downMeans: "the state pays less of the school bill" }} />}
              </div>
            )}
            <div className="mt-3">
              {cherry.length > 1 && cherryNow && (
                <Fold sub id="cherry" title="Line by line: what comes in and what the state charges" gist={`${fy2(cherryNow.fy)} cherry sheet`} open={research}>
                  <p className="mb-3 max-w-3xl text-sm text-stone-600">
                    <strong className="font-medium text-stone-800"><Term k="cherry-sheet">The cherry sheet</Term></strong> is the state&apos;s yearly list of what it will send the town and what it will charge it.
                    Net aid is the money coming in minus the charges going out.
                  </p>
                  <div className={GRID}>
                    <CherryTable title="Aid coming to the town" lines={cherryLines(fiscal, cherryNow.fy, "receipts")} />
                    <CherryTable title="Charges going to the state" lines={cherryLines(fiscal, cherryNow.fy, "charges")} />
                  </div>
                  {research && <Notes source="MA Division of Local Services, Municipal Databank cherry sheets (Receipts, Assessments and Charges)" cant="The newest year is the state's estimate and can change when the state budget is final. Cherry sheet aid and the CTHRU payments below are different counts: one is the state's plan, the other is what it actually paid, including grants." />}
                </Fold>
              )}
              {aid && (
                <Fold sub id="state-payments" title="What the state actually paid" gist={`${usd(aid.total)} in FY${String(aid.year).slice(2)}, ${aid.payments.toLocaleString("en-US")} payments`} open={research}>
                  <Card className="overflow-x-auto">
                    <p className="flex items-center gap-1.5 font-medium text-stone-900"><Icon name="Banknote" size={16} className="text-[var(--brand)]" />Biggest state payments to the town, July {aid.year - 1} to June {aid.year}</p>
                    <table className="mt-2 w-full text-sm tabular-nums">
                  <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1.5 pr-3 font-medium">State budget line</th><th className="pr-3 font-medium">Paid by</th><th className="text-right font-medium">Amount</th></tr></thead>
                  <tbody>
                    {aid.top.map((r) => (
                      <tr key={r.label} className="border-b border-stone-100"><td className="py-1.5 pr-3">{r.label}</td>
                        <td className="pr-3 text-stone-500">{r.department.replace(/\s*\(\w+\)$/, "").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</td>
                        <td className="text-right">{fullUsd(r.amount)}</td></tr>
                    ))}
                    {aid.rest > 0.5 && <tr className="border-b border-stone-100"><td className="py-1.5 pr-3">Everything else</td><td /><td className="text-right">{fullUsd(aid.rest)}</td></tr>}
                    <tr className="font-semibold"><td className="py-1.5 pr-3">Total</td><td /><td className="text-right">{fullUsd(aid.total)}</td></tr>
                  </tbody>
                </table>
                  </Card>
                  <p className="mt-3 text-xs text-stone-500">
                    Includes grants and one-time money{aid.partialYear ? `; FY${aid.partialYear} isn't finished, so it is not shown` : ""}.
                    {research && <> Source: <a className="underline" href={CTHRU.url} target="_blank" rel="noreferrer">{CTHRU.name}</a>, payments to the Town of Southborough, state fiscal years run July to June.</>}
                  </p>
                </Fold>
              )}
            </div>
          </Chapter>
        )}

        <Chapter id="taxes" title="How big is the tax bill?" answer={taxLine}>
          <div className={`${GRID} items-start`}>
            {levy && maxLevy && levy.length > 1 && <LineChart title="Property tax levy vs. levy limit" subtitle="What was levied against the most allowed" points={fyPts(levy)} secondary={{ name: "Levy limit", points: fyPts(maxLevy) }} fmt="usd" source={src(DLS)}
              help={{ what: "The levy is the total property tax the town raised; the limit is the most it may raise under Proposition 2½ without an override. The shaded gap is the unused taxing room.", why: "It shows how close the town is to its ceiling.", lean: "neutral" }} />}
            <Panel icon="Scale" title="Behind the bill">
              <dl className="divide-y divide-stone-100 text-sm">
                {resNow && <Fact label="Tax rate" value={`${rate(resNow.value)} per $1,000`} note={split ? "For homes" : "The same for homes and businesses"} />}
                {biz && <Fact label="Paid by businesses" value={`${biz.now.value.toFixed(1)}% of the tax`} note={biz.then ? `${biz.then.value.toFixed(1)}% in FY${biz.then.fiscal_year}; homes pay the rest` : "Homes pay the rest"} />}
                {roomNow && <Fact label="Unused taxing room" value={usd(roomNow.value)} note="What the town could still add under Proposition 2½ without asking voters" />}
              </dl>
              <p className="mt-3 text-sm"><Link href="/budget" className="font-medium text-[var(--brand)] hover:underline">Work out your own bill →</Link></p>
            </Panel>
          </div>
          <div className="mt-3">
            {votes.length > 0 && (
              <Fold sub id="prop25-votes" title="Votes to go beyond Proposition 2½" gist={`${votes.length} since ${votes.at(-1)!.vote_date.slice(0, 4)}`} open={research}>
                {voteLine && <Finding>{voteLine}</Finding>}
                <VotesTable votes={votes} scroll />
                {research && <Notes source="DLS Municipal Databank, Proposition 2½ votes (override, debt exclusion and capital exclusion reports)" />}
              </Fold>
            )}
            <Fold sub id="tax-years" title="Rates, room and shares, year by year" gist="Share of income, tax rate, room, businesses" open={research}>
              <div className={GRID}>
                {line("Tax bill as a share of income", "Bill ÷ per-capita income", (billPct ?? []).map(fyLabel), pct, HELP.income, DLS)}
            {line("Residential tax rate", "Dollars per $1,000 of value", (resRate ?? []).map(fyLabel), rate, { what: "Dollars of tax per $1,000 of assessed home value.", why: "It is the multiplier that turns your home's value into your bill.", lean: "up-bad" }, DLS)}
            {split ? <>
              {line("Commercial tax rate", "Dollars per $1,000 of value", (comRate ?? []).map(fyLabel), rate, { what: "Same measure for business property.", why: "Business tax revenue lowers what homeowners need to pay.", lean: "neutral" }, DLS)}
              {line("Commercial rate vs. residential", "How many times the residential rate", ratio.map(fyLabel), FORMATS.times, HELP.ratio, DLS)}
            </> : ratio.length > 0 && (
              <Card>
                <p className="font-medium text-stone-900">One tax rate for homes and businesses</p>
                <p className="mt-1 text-sm text-stone-600">In every year on record here (FY{String(ratio[0].fiscal_year).slice(2)} on) the town has charged commercial, industrial and residential property the same rate, so businesses pay the same per $1,000 of value as homeowners.</p>
              </Card>
            )}
            {line("Unused taxing room", "Room left under the Proposition 2½ limit", fyPts(room), usd, { what: "The gap between the most the town may levy without an override (the levy limit) and what it actually levied.", why: "When it shrinks toward zero, the next budget that grows faster than 2½% a year needs voter approval.", lean: "neutral" }, DLS, true)}
            
                {biz && biz.pts.length > 1 && <>{line("Business share of the property tax levy", "Commercial, industrial and personal property ÷ total levy", biz.pts.map(fyLabel), pct,
              { what: "The share of the levy paid by business property (commercial, industrial, and equipment owned by businesses). The rest comes from homes and open space.", why: "A bigger business share means less of the town's tax bill lands on homeowners.", good: "A rising share eases the load on homes.", watch: "A share that falls while the town grows can mean homes are carrying more of the cost.", lean: "up-good", upMeans: "businesses pay a bigger part of the levy", downMeans: "homes pay a bigger part of the levy" }, DLS)}</>}
              </div>
              {research && <Notes source={`${DLS} (average single-family tax bill, tax rates by class, levy limit)`}
                cant={`Averages hide the spread: a bill is an average of single-family homes, not any one household. ${real ? "Switch to inflation-adjusted dollars on the Money page to compare years." : ""}`.trim()} />}
            </Fold>
          </div>
        </Chapter>

        {((freeCash?.length ?? 0) > 0 || debtNow || stab.length > 0) && (
          <Chapter id="reserves" title="What does it have saved, and what does it owe?" answer={[reserveLine, debtLine].filter(Boolean).join(" ")}>
            <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
              <div className="lg:col-span-5">
                <Panel icon="PiggyBank" title="Savings beside debt" note="Latest year on file for each, on one scale">
                  <div className="space-y-2.5">
                    {([["Free cash", fcNow, fcPctNow ? `${(fcPctNow.value * 100).toFixed(1)}% of the budget` : ""], ["Rainy-day fund", stab.at(-1), stabPct.at(-1) ? `${stabPct.at(-1)!.value.toFixed(1)}% of the budget` : ""],
                      ["Debt owed", debtNow, debtPer.at(-1) ? `${fullUsd(debtPer.at(-1)!.value)} per resident` : ""]] as [string, FiscalPt | undefined, string][]).filter(([, p]) => p).map(([name, p, note]) => (
                      <div key={name}>
                        <p className="flex items-baseline justify-between gap-3 text-sm"><span className="text-stone-800">{name} <span className="text-stone-500">{fy2(p!.fiscal_year)}</span></span><span className="font-semibold tabular-nums text-stone-900">{usd(p!.value)}</span></p>
                        <span aria-hidden className="mt-1 block h-3 rounded-sm bg-stone-100"><span className="block h-full rounded-sm bg-[var(--brand)]" style={{ width: `${Math.max(1, (100 * p!.value) / Math.max(fcNow?.value ?? 0, stab.at(-1)?.value ?? 0, debtNow?.value ?? 0))}%` }} /></span>
                        {note && <p className="mt-0.5 text-xs text-stone-500">{note}</p>}
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-sm"><Link href="/budget#accounts" className="font-medium text-[var(--brand)] hover:underline">What each account is for →</Link></p>
                </Panel>
              </div>
              <div className="lg:col-span-7">
                <Panel icon="Landmark" title="What the debt figure leaves out">
                  {(() => {
                // Outstanding debt counts only money already borrowed: say which recent approvals aren't in it yet.
                const since = `${new Date().getFullYear() - 3}-01-01`;
                const recent = votes.filter((v) => v.kind === "debt_exclusion" && v.won && v.vote_date >= since);
                return (
                  <p className="mt-3 text-sm text-stone-600">
                    This counts only money the town has already borrowed. Borrowing that voters or Town Meeting approved but the
                    town hasn&apos;t taken out yet is not in it{recent.length > 0 && <>, such as the {recent.length} debt
                    exclusion{recent.length > 1 ? "s" : ""} passed since {since.slice(0, 4)} ({recent.map((v) => tidyVoteText(v.description)).join("; ")})</>},
                    and neither is any new borrowing for a school building.
                  </p>
                );
              })()}
                  {debtSvc.at(-1) && <p className="mt-3 text-sm text-stone-600">Paying back what is owed took {debtSvc.at(-1)!.value.toFixed(1)}% of the general fund in FY{debtSvc.at(-1)!.fiscal_year}.</p>}
                  <p className="mt-3 text-sm"><Link href="/capital#borrowing" className="font-medium text-[var(--brand)] hover:underline">What the town may borrow next →</Link></p>
                </Panel>
              </div>
            </div>
            <div className="mt-3">
              <Fold sub id="savings-years" title="Savings, year by year" gist="Free cash and the rainy-day fund" open={research}>
                <div className={GRID}>
                  {line("Free cash", "Certified savings as of July 1", fyPts(freeCash), usd, { what: "Free cash is money left over from the last year (unspent budget and extra revenue) that the state certifies each July. The town can spend it with a Town Meeting vote.", why: "It pays for one-time costs without borrowing or raising taxes, so it is the town's cushion.", lean: "neutral" }, DLS, true)}
                  {stab.length > 1 && <LineChart title="Stabilization fund" subtitle="Rainy-day savings, all stabilization funds" points={fyPts(stab)} fmt="usd" zeroBased source={src(`${DLS}, stabilization funds`)}
              help={{ what: "The balance of the town's stabilization funds: savings set aside for emergencies and big needs, which Town Meeting can spend only by a two-thirds vote.", why: "It is the town's cushion for a bad year or a large one-time cost.", good: "A bigger balance, compared with the budget, means more room to absorb a shock.", watch: "A fund that shrinks while the budget grows is a cushion getting thinner.", lean: "up-good", upMeans: "a bigger cushion", downMeans: "a thinner cushion" }} />}
            {stabPct.length > 1 && <LineChart title="Stabilization fund as a share of the budget" subtitle="Fund balance ÷ operating budget" points={fyPts(stabPct)} fmt="pct" zeroBased source={src(`${DLS}, stabilization funds`)}
              help={{ what: "The stabilization balance compared with the size of the budget, so years of different size can be compared.", why: "Rating agencies and the state's advice look at the cushion as a share of the budget, not in dollars.", good: "Many towns aim for 5% or more.", watch: "Under 2% leaves little cushion.", lean: "up-good", upMeans: "a bigger cushion relative to spending", downMeans: "a thinner cushion relative to spending" }} />}
                  {line("Free cash as a share of the budget", "Certified free cash ÷ operating budget", fyPts(freeCashPct, 100), pct, { what: "Free cash compared with the size of the budget, so years of different size can be compared.", why: "A common rule of thumb is to keep free cash around 3–5% of the budget; the state does not set a minimum.", lean: "neutral" }, DLS)}
                </div>
                {stabLine && <p className="mt-3 max-w-3xl text-sm text-stone-600">{stabLine}</p>}
              </Fold>
              {debtNow && (
                <Fold sub id="debt-years" title="Debt, year by year" gist={`${usd(debtNow.value)} owed in ${fy2(debtNow.fiscal_year)}`} open={research}>
                  <div className={GRID}>
                    {line("Debt owed", "Long-term debt outstanding at year end", fyPts(debt), usd, { what: "What the town still owes on bonds and loans, such as for schools and the public safety building, as it reported to the state.", why: "Borrowing spreads the cost of big projects over many years, and the payments come out of future budgets.", good: "Falling debt means payments are shrinking; some debt is normal for a growing town.", watch: "New projects can push it up quickly. Much of it is paid by voter-approved debt exclusions, on top of the normal levy limit.", lean: "up-bad", upMeans: "the town owes more", downMeans: "the town owes less" }, DLS, true)}
                {line("Debt payments as a share of the budget", "General fund debt payments ÷ total budget", fyPts(debtSvc), pct, { what: "How much of each budget dollar goes to paying back borrowed money (principal and interest).", why: "Money spent on debt payments can't be spent on services.", good: "Lower leaves more for services.", watch: "Many finance advisors treat 10% or more as a heavy load.", lean: "up-bad", upMeans: "more of the budget goes to past borrowing", downMeans: "more of the budget is free for services" }, DLS, true)}
                {line("Debt per resident", "Debt owed ÷ population", fyPts(debtPer), fullUsd, { what: "Debt owed divided by the number of residents the state counts.", why: "It puts the debt in terms of what each resident would owe if it were paid at once.", lean: "up-bad", upMeans: "each resident's share of debt is larger", downMeans: "each resident's share is smaller" }, DLS, true)}
                {line("Debt compared with the value of all property", "Debt owed ÷ equalized value", fyPts(debtEqv), pct, { what: "Debt owed as a share of the state's estimate of what all taxable property in town is worth.", why: "A town with a big, growing tax base can carry more debt with less strain.", good: "Lower is lighter; state law caps borrowing at 5% for most towns.", lean: "up-bad", upMeans: "debt is growing faster than the tax base", downMeans: "the tax base is carrying the debt more easily" }, DLS, true)}
                  </div>
                </Fold>
              )}
            </div>
            {research && <Notes source={`${DLS} (certified free cash, levy limit, stabilization funds, long-term debt)`} cant="Debt shown is what the town reports in Schedule A, not the regional school district's own debt, which Southborough pays for through its Algonquin assessment." />}
          </Chapter>
        )}

        <Chapter id="schools" title="How many students are there?" answer={enrollLine}>
          <div className={`${GRID} items-start`}>
            {schools.length > 0 && <BarChart title="K-8 students by school" subtitle={`FY${k8Now!.fy} enrollment`} items={schools} fmt={num} source={src("District budget books")} help={{ what: "Students enrolled in each of Southborough's K-8 schools.", why: "Each school's size affects staffing, class sizes and whether buildings are crowded or underused.", lean: "neutral" }} />}
            <Panel icon="GraduationCap" title="In the schools">
              <dl className="divide-y divide-stone-100 text-sm">
                {sbNow && <Fact label="PreK-8 students" value={num(sbNow.value)} note={`The state's October count, ${schoolYear(sbNow.year)}`} />}
                {absNow && <Fact label="Chronic absence" value={`${absNow.value.toFixed(1)}%`} note={`Missed 10% or more of the year, ${schoolYear(absNow.year)}`} />}
                {educ && t && <Fact label="Share of town spending" value={`${Math.round((100 * educ.now) / t.total.now)}%`} note={`${usd(educ.now)} of ${usd(t.total.now)}, Algonquin included`} />}
              </dl>
              <p className="mt-3 text-sm"><Link href="/schools" className="font-medium text-[var(--brand)] hover:underline">Classes, staff and the school budget →</Link></p>
            </Panel>
          </div>
          {(enroll.get("Southborough")?.length ?? 0) > 1 && (
            <div className="mt-3"><Fold sub id="enrollment" title="Enrollment over time" gist="Beside Algonquin and nearby districts" open={research}><EnrollmentHistory enroll={enroll} research={research} /></Fold></div>
          )}
          <MovingNow topics={schoolTopics} />
        </Chapter>

        <Chapter id="people" title="Who lives here, and in what homes?" answer={[popLine, homesLine].filter(Boolean).join(" ")}>
          <div className={`${GRID} items-start`}>
            {line("New homes permitted each year", `Housing units authorized, ${permitPts[0]?.label}–${permitPts.at(-1)?.label}`, permitPts, num,
            { what: "New housing units the town authorized by building permit each year (houses, two-families, apartments). Census estimates years when the town didn't report every month. It counts new units only, not teardowns or additions.", lean: "neutral" }, "U.S. Census Bureau, Building Permits Survey", true)}
            <Panel icon="Users" title="Out of every 100">
              <div className="space-y-4">
                {([["residents", "are under 18", at(share(demo.get("population-under-18"), pop))?.value], ["residents", "are 65 or older", at(share(demo.get("population-65-plus"), pop))?.value],
                  ["homes", "are owned by the people in them", owner && renter ? (100 * owner.value) / (owner.value + renter.value) : undefined],
                  ["homes", "count as affordable (state goal: 10)", shi?.at(-1)?.value]] as [string, string, number | undefined][]).filter(([, , v]) => v !== undefined).map(([of, what, v]) => (
                  <div key={what}>
                    <p className="flex items-baseline gap-2 text-sm text-stone-700"><span className="font-display text-xl font-semibold tabular-nums text-[var(--brand-ink)]">{Math.round(v!)}</span>{of} {what}</p>
                    <span aria-hidden className="relative mt-1 block h-3 rounded-sm bg-stone-100"><span className="block h-full rounded-sm bg-[var(--brand)]" style={{ width: `${v}%` }} />
                      {what.includes("goal") && <span className="absolute -inset-y-1 left-[10%] w-0.5 bg-stone-700" />}</span>
                  </div>
                ))}
              </div>
              {shi?.length ? <p className="mt-3 text-xs text-stone-500">{shi.at(-1)!.value >= 10 ? "At or above the state's affordable housing goal." : "Below the state's goal, which can leave the town open to Chapter 40B comprehensive permits."}{shiUnits ? ` ${num(shiUnits.value)} homes count.` : ""}</p> : null}
            </Panel>
          </div>
          <div className="mt-3">
            <Fold sub id="people-years" title="People and homes, year by year" gist="Population, ages, income, home values, rent" open={research}>
              <div className={GRID}>
                {hasDemo && line("Population", "Residents in town", (pop ?? []).filter((p) => p.year >= 2012).map(label), num, HELP.population, CENSUS)}
                {hasDemo && <>
              {line("Households", "Occupied homes", (hh ?? []).map(label), num, { what: "Occupied homes. The count can grow faster than population when household size shrinks.", why: "Households, not people, are what pay property tax and demand housing, so this tracks housing need more closely than population.", lean: "neutral" }, CENSUS)}
              {line("Retirement age (65 and older)", "Share of the population", share(demo.get("population-65-plus"), pop).map(label), pct, HELP.old, CENSUS)}
              {line("School age and younger (under 18)", "Share of the population", share(demo.get("population-under-18"), pop).map(label), pct, HELP.young, CENSUS)}
              {line("Median household income", "Survey estimate, not adjusted for inflation", (demo.get("median-household-income") ?? []).map(label), fullUsd, { what: "The middle household income in town. Half of households earn more, half less.", why: "Income is how well residents can afford the tax bill and housing costs.", lean: "neutral" }, CENSUS)}
              {line("Adults with a bachelor's degree or higher", "Share of residents 25 and older", (demo.get("bachelors-degree-or-higher") ?? []).map(label), pct, { what: "A common marker of the town's education level.", why: "Education level is linked to income and to how much residents value school quality.", lean: "neutral" }, CENSUS)}
            </>}
            {all10 > 0 && (
              <Card>
                <p className="font-medium text-stone-900">New homes, last 10 years</p>
                <p className="text-xs text-stone-500">{last10[0]}–{last10.at(-1)}</p>
                <p className="mt-3 text-2xl font-semibold">{num(all10)} <span className="text-base font-normal text-stone-600">homes, about {Math.round(all10 / last10.length)} a year</span></p>
                <p className="text-sm text-stone-600">{multi10 === 0 ? "All were single-family houses." : `${Math.round((100 * (all10 - multi10)) / all10)}% single-family; ${num(multi10)} in two-family or larger buildings.`}</p>
              </Card>
            )}
            {unitMix.length > 0 && <BarChart title="Homes by building type" subtitle={`Housing units, ${unitMix[0].year} estimate`} items={unitMix} fmt={num} source={src(CENSUS)} help={{ what: "How many homes are in single-family houses versus buildings with 2–4, 5–19 or 20+ units. A town with few multi-unit buildings has fewer rental and starter-home options.", why: "The mix of homes decides who can afford to live here and how much the tax base can grow.", lean: "neutral" }} />}
            {(owner || renter) && (
              <Card>
                <p className="font-medium text-stone-900">Own or rent</p>
                <p className="text-xs text-stone-500">Occupied homes, {(owner ?? renter)!.year} estimate</p>
                <p className="mt-3 text-2xl font-semibold">{owner && renter ? `${Math.round((100 * owner.value) / (owner.value + renter.value))}% own` : owner ? num(owner.value) + " owner-occupied" : num(renter!.value) + " renter-occupied"}</p>
                {owner && renter && <p className="text-sm text-stone-600">{num(owner.value)} owner-occupied · {num(renter.value)} renter-occupied</p>}
              </Card>
            )}
            {line("Housing units", "All homes, occupied or not", (units ?? []).map(label), num, { what: "Total homes built in town.", why: "The housing stock limits who can live here and how big the tax base can grow.", lean: "neutral" }, CENSUS)}
            {line("Single-family properties", "Taxable parcels", (parcels ?? []).map(fyLabel), num, HELP.parcels, DLS)}
            {line("Median home value", "Owner-reported survey estimate", (demo.get("median-home-value") ?? []).map(label), fullUsd, { what: "What owners say their home is worth (survey), the middle value in town.", why: "Home values drive your assessed value and tax bill, and are the biggest part of most households' wealth.", lean: "neutral" }, CENSUS)}
            {line("Median rent", "Gross rent, survey estimate", (demo.get("median-gross-rent") ?? []).map(label), fullUsd, { what: "Middle monthly rent including utilities.", why: "Rent shows how affordable it is for people who don't own to live in town.", lean: "up-bad" }, CENSUS)}
              </div>
              {research && <Notes source={`${CENSUS}; U.S. Census Bureau Building Permits Survey; MassHousing Subsidized Housing Inventory`} cant="Survey estimates have a margin of error, move slowly and lag real change." />}
            </Fold>
          </div>
          <MovingNow topics={devTopics} more={{ href: "/development", label: "Development projects" }} />
        </Chapter>

        {peers.length > 0 && (
          <Chapter id="peers" title="How does it compare with nearby towns?" answer="Each ring is a town. The solid dot is Southborough, with the lowest and highest town named at the ends.">
            <ul className="grid gap-x-10 rounded-2xl border border-stone-200 bg-white px-4 py-2 md:grid-cols-2 md:px-5 [&>*]:min-w-0">
              {peers.map((m) => <TownStrip key={m.key} label={m.title} year={m.calendar ? String(m.year) : fy2(m.year)} rows={m.rows} fmt={m.fmt} />)}
            </ul>
            <div className="mt-3">
              <Fold sub id="peer-tables" title="Every town's figure" gist={`${peers.length} tables`} open={research}>
                <div className={GRID}>{peers.map((m) => <PeerTable key={m.key} title={m.title} year={m.year} fmt={m.fmt} calendar={m.calendar} rows={m.rows} note={research ? m.note : undefined} />)}</div>
              </Fold>
            </div>
          </Chapter>
        )}
        <SimpleFoot research={research} />
      </div>
    </div>
  );
}

const GRID = "grid gap-4 lg:grid-cols-2 [&>*]:min-w-0";

/** One figure large, with what it counts under it. */
function Big({ value, label }: { value: string; label: string }) {
  return <p><span className="block font-display text-2xl font-semibold leading-tight tabular-nums text-[var(--brand-ink)]">{value}</span><span className="block text-sm text-stone-600">{label}</span></p>;
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0">
      <dt className="text-stone-800">{label}{note && <span className="block text-xs text-stone-500">{note}</span>}</dt>
      <dd className="shrink-0 text-base font-semibold tabular-nums text-stone-900">{value}</dd>
    </div>
  );
}

const SPEND_HELP: ChartHelp = { what: "Total general fund spending each fiscal year, as the town filed it with the state after the year ended.", why: "It is the town's real operating cost, as opposed to the budget voted before the year began.", lean: "neutral" };
const SAVE_HELP: ChartHelp = { what: "Money left over from the last year (unspent budget and extra revenue) that the state certifies each July.", why: "It pays for one-time costs without borrowing or raising taxes, so it is the town's cushion.", lean: "neutral" };
const DEBT_HELP: ChartHelp = { what: "What the town still owes on bonds and loans, as it reported to the state.", why: "Borrowing spreads the cost of big projects over many years, and the payments come out of future budgets.", lean: "neutral" };

const ENROLL_HELP: ChartHelp = { what: "Students in the Southborough district, preschool through grade 8, from the state's October enrollment count. Years before 2005 are every five years.", why: "Enrollment drives the biggest part of the budget: staffing, buildings and busing.", lean: "neutral" };

const PEER_COLORS = ["#2a78d6", "#d9822b", "#2f9e6e", "#8a5cc2", "#c4423b", "#6b7280", "#b8a02a"];

/** Enrollment over time for the district and nearby districts, each rescaled so the first shared year is 100. */
function EnrollmentHistory({ enroll, research }: { enroll: Map<string, DemoPoint[]>; research: boolean }) {
  const home = enroll.get("Southborough")!;
  const regional = enroll.get("Northboro-Southboro Regional");
  const years = home.map((p) => p.year).filter((y) => y >= 2005);
  const series = [...enroll].filter(([, pts]) => years.every((y) => pts.some((p) => p.year === y)) && years.length > 1).map(([name, pts], i) => {
    const base = pts.find((p) => p.year === years[0])!.value;
    return { name: name === "Northboro-Southboro Regional" ? "Algonquin (9-12)" : name, color: name === "Southborough" ? PEER_COLORS[0] : PEER_COLORS[(i % (PEER_COLORS.length - 1)) + 1],
      points: years.map((y) => ({ label: String(y), value: (100 * pts.find((p) => p.year === y)!.value) / base })) };
  });
  return (
      <div className={GRID}>
        <LineChart title="Southborough schools (PreK-8)" subtitle="Students enrolled, October count" points={home.map((p) => ({ label: String(p.year), value: p.value }))} fmt="num"
          help={{ what: "Students in the Southborough district, preschool through grade 8, from the state's October enrollment count. Years before 2005 are every five years.", why: "Enrollment drives the biggest part of the budget: staffing, buildings and busing.", lean: "neutral" }} source={research ? "Massachusetts DESE" : undefined} />
        {regional && regional.length > 1 && <LineChart title="Algonquin Regional High School" subtitle="Grades 9-12, Northborough and Southborough combined" points={regional.map((p) => ({ label: String(p.year), value: p.value }))} fmt="num"
          help={{ what: "Students at the shared regional high school, from both towns.", why: "High school enrollment sets the assessment each town pays for Algonquin.", lean: "neutral" }} source={research ? "Massachusetts DESE" : undefined} />}
        {series.length > 1 && <div className="lg:col-span-2"><IndexChart title="Enrollment growth compared with nearby districts" subtitle={`Each line starts at 100 in ${years[0]}`} series={series} source={research ? "Massachusetts DESE" : undefined}
          help={{ what: "Shows how fast each district's enrollment has grown or shrunk since the starting year, whatever its size. Districts with different grades (K-8 vs. K-12) are still comparable as a trend.", why: "Falling enrollment can mean fewer classrooms to fund, while fast growth means more spending on space and staff.", lean: "neutral" }} /></div>}
      </div>
  );
}

/** One metric across the town and its peers, sorted high to low with the town marked. */
function PeerTable({ title, year, rows, fmt, calendar, note }: { title: string; year: number; rows: { municipality: string; value: number | null }[]; fmt: Fmt; calendar?: boolean; note?: string }) {
  const sorted = [...rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const home = sorted.findIndex((r) => r.municipality === "Southborough");
  return (
    <Card>
      <p className="font-medium text-stone-900">{title}</p>
      <p className="text-xs text-stone-500">{calendar ? year : `FY${year}`}{home >= 0 ? ` · Southborough is ${home + 1} of ${sorted.length}, highest first` : ""}</p>
      {note && <p className="text-xs text-stone-400">{note}</p>}
      <table className="mt-2 w-full text-sm tabular-nums">
        <tbody>
          {sorted.map((r) => (
            <tr key={r.municipality} className={`border-t border-stone-100 ${r.municipality === "Southborough" ? "bg-sky-50 font-semibold" : ""}`}>
              <td className="py-1 pl-1">{r.municipality}</td><td className="py-1 pr-1 text-right">{r.value === null ? "—" : fmt(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}