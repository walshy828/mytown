import Link from "next/link";
import { Suspense } from "react";
import { BarChart, IndexChart, LineChart, type Fmt } from "@/components/charts";
import { RangeToggle } from "@/components/range";
import { SectionNav } from "@/components/section-nav";
import { SimpleFoot } from "@/components/view";
import { FORMATS, type FmtName } from "@/lib/fmt";
import { FamilyHead } from "@/components/family-tabs";
import { Card, Empty, Loading, PageHeader, Section, Stat } from "@/components/ui";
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

import { CherryTable, Finding, MovingNow, Notes, ShareBar, ThenNowTable, VotesTable } from "./parts";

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
  const line = (title: string, subtitle: string, pts: { label: string; value: number }[], fmt: Fmt, help: ChartHelp, source: string, zero = false) =>
    pts.length >= 2 ? <LineChart title={title} subtitle={subtitle} points={pts} fmt={fmtName(fmt)} zeroBased={zero} help={help} source={src(source)} /> : null;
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

  return (
    <div className="space-y-10">
      <div>
      <FamilyHead family="money" at="/about" className="pb-4" />
      <PageHeader title="Town by the numbers" intro="Spending, taxes, savings, schools and people, year by year. Updated when the state and the town publish new figures, not week to week.">
        <RangeToggle />
      </PageHeader>
      </div>

      <SectionNav items={[
        { id: "glance", label: "At a glance" }, { id: "money", label: "Where the money goes" }, ...(hasAid ? [{ id: "state-aid", label: "State aid" }] : []), { id: "taxes", label: "Taxes" },
        { id: "reserves", label: "Savings and debt" }, { id: "schools", label: "Schools" }, { id: "people", label: "People and homes" },
        { id: "peers", label: "Nearby towns" },
      ]} />

      {!hasDemo && (
        <Empty>
          Population and housing figures come from the Census Bureau and haven&apos;t been collected yet. Add a free <code>CENSUS_API_KEY</code> to <code>.env</code>,
          then run <code>towndigest run --town southborough-ma --sources census</code>. Tax and school figures below are already available.
        </Empty>
      )}

      <section id="glance" className="scroll-mt-28">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {billNow && <Stat label={`Average single-family tax bill, FY${billNow.fiscal_year}`} value={fullUsd(billNow.value)} note={billChange} href="#taxes" />}
          {t && <Stat label={`General fund spending, FY${t.now}`} value={usd(t.total.now)} note={t.total.pct !== null ? `${t.total.pct >= 0 ? "+" : "−"}${Math.abs(Math.round(t.total.pct))}% since FY${t.then}` : undefined} href="#money" />}
          {educ && t && <Stat label={`Schools' share of spending, FY${t.now}`} value={`${Math.round((100 * educ.now) / t.total.now)}%`} note={`${usd(educ.now)} of ${usd(t.total.now)}`} href="#money" />}
          {roomNow && <Stat label={`Unused taxing room, FY${roomNow.fiscal_year}`} value={usd(roomNow.value)} note="room under the Proposition 2½ limit" href="#reserves" />}
          {fcNow && <Stat label={`Free cash, FY${fcNow.fiscal_year}`} value={usd(fcNow.value)} note={fcPctNow ? `${(fcPctNow.value * 100).toFixed(1)}% of the budget` : undefined} href="#reserves" />}
          {popNow && <Stat label={`Residents, ${popNow.year}`} value={num(popNow.value)} href="#people" />}
          {k8Now && <Stat label={`K-8 students, FY${k8Now.fy}`} value={num(k8Now.v)} note="in Southborough's own PreK-8 schools" href="#schools" />}
          {income && <Stat label={`Median household income, ${income.year}`} value={fullUsd(income.value)} href="#people" />}
        </div>
        {(taxYear || spendYear) && (
          <p className="mt-3 text-xs text-stone-500">
            Figures as of {[taxYear && `FY${String(taxYear).slice(2)} tax year`, spendYear && `FY${String(spendYear).slice(2)} spending`].filter(Boolean).join(" and ")}; updated when the state publishes them.
          </p>
        )}
      </section>

      {t && (
        <Section id="money" title="Where the money goes" action={<Link href="/budget" className="text-sm text-[var(--brand)] hover:underline">The budget, line by line →</Link>}>
          {spendFinding && <Finding>{spendFinding}</Finding>}
          <div className="grid gap-4 md:grid-cols-2">
            <ThenNowTable t={t} />
            {nowByGroup && <ShareBar title={`Where each dollar went, FY${t.now}`} subtitle={`${usd(t.total.now)} of general fund spending`}
              items={SPENDING_GROUPS.flatMap((g) => (nowByGroup.has(g.id) ? [{ label: g.label.replace(/ \(.*\)/, ""), value: nowByGroup.get(g.id)! }] : []))} />}
          </div>
          {algo && educ && (
            <p className="mt-3 text-sm text-stone-700">
              Of the {usd(educ.now)} for education, {usd(algo.sb_assessment)} was Southborough&apos;s assessment to Algonquin Regional High School
              {research && algonquin?.assessments_cite && <> (<Link href={algonquin.assessments_cite.doc ? `/documents/${algonquin.assessments_cite.doc}?page=${algonquin.assessments_cite.page ?? 1}` : algonquin.assessments_cite.url ?? "#"} className="text-[var(--brand)] hover:underline">{algonquin.assessments_cite.label ?? "regional budget book"}</Link>)</>}
              {!research && " (regional budget book)"}.
            </p>
          )}
          {payroll && (
            <div className="mt-8">
              <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-stone-900"><Icon name="Users" size={16} className="text-[var(--brand)]" />Staff and pay</h3>
              <Finding>{payroll.finding}</Finding>
              <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label={`Employees, FY${payroll.e1.fiscal_year}`} value={payroll.e1.value.toLocaleString("en-US")} note="town and school departments" />
                <Stat label={`Salaries and wages, FY${payroll.w1.fiscal_year}`} value={usd(payroll.w1.value)} note={payroll.spendShare ? `${Math.round(payroll.spendShare)}% of general fund spending` : undefined} />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {staffPts.length >= 2 && <LineChart title="Employees" subtitle="People the town reported paying in the year" points={staffPts} fmt="num" zeroBased source={src(`${SCHED_A}, personnel`)}
                  help={{ what: "The number of employees the town reported to the state for the year, town and school departments together. It counts people, so part-time and seasonal staff count the same as full-time.", why: "People are the town's biggest cost: pay here, and their health insurance and pensions under fixed costs.", lean: "neutral" }} />}
                {wagePts.length >= 2 && <LineChart title="Salaries and wages" subtitle="Total pay, before benefits" points={wagePts} fmt="usd" zeroBased source={src(`${SCHED_A}, personnel`)}
                  help={{ what: "Everything the town paid its employees in salaries and wages in the year. Health insurance, pensions and other benefits are not included; they show under fixed costs.", why: "Pay raises in new contracts and added positions both show up here first.", lean: "up-bad" }} />}
              </div>
              {research && <Notes source={`${SCHED_A}, personnel expenditures`}
                cant="Head counts include part-time and seasonal staff, so pay per employee isn't a real average salary. The state's report doesn't split town from school staff." />}
            </div>
          )}
          {research && (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {totalPts.length >= 2 && <LineChart title="General fund spending" subtitle="What the town actually spent each year" points={totalPts} fmt="usd" zeroBased source={SCHED_A}
                help={{ what: "Total general fund spending each fiscal year, as the town filed it with the state after the year ended.", why: "It is the town's real operating cost, as opposed to the budget voted before the year began.", lean: "neutral" }} />}
              {groupIndex.length > 1 && <IndexChart title="Each group's growth since the first year" subtitle={`Every line starts at 100 in ${groupIndex[0].points[0].label}`} series={groupIndex} source={SCHED_A}
                help={{ what: "How fast each kind of spending has grown, whatever its size. A line at 150 means spending is half again what it was in the starting year.", why: "Big, steady groups like schools can grow slower than small ones; this shows which categories are pulling the total up.", lean: "neutral" }} />}
            </div>
          )}
          {research && <Notes source={SCHED_A}
            cant="General fund only, not water, sewer or other enterprise funds. Schedule A is what was spent; the budget the town votes is on the Money page." />}
          <MovingNow topics={moneyTopics} />
        </Section>
      )}

      {hasAid && (
        <Section id="state-aid" title="State aid">
          <Finding>{[aid ? stateAidFinding(aid) : null, cherryLine].filter(Boolean).join(" ")}</Finding>
          {cherry.length > 1 && cherryNow && (
            <div className="mb-4">
              <p className="mb-3 max-w-3xl text-sm text-stone-600">
                <strong className="font-medium text-stone-800"><Term k="cherry-sheet">The cherry sheet</Term></strong> is the state&apos;s yearly list of what it will send the town and what it will charge it.
                Net aid is the money coming in minus the charges going out.
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                <LineChart title="Net state aid" subtitle="Aid to the town minus state charges, per the cherry sheet" points={cherryPts((c) => c.net)} fmt="usd" zeroBased source={src("DLS Municipal Databank, cherry sheets (the newest year is the state's estimate)")}
                  help={{ what: "What the state sends the town (mostly school aid) minus what it charges back (such as the MBTA, charter school tuition and mosquito control).", why: "Net aid is money the town doesn't have to raise from property taxes. If it falls, taxes or cuts have to cover the gap.", good: "Rising net aid helps the budget; it grows when the state's school aid formula pays more.", watch: "Charges can grow faster than aid, especially charter school tuition and transit.", lean: "up-good", upMeans: "the state is covering more of the town's costs", downMeans: "the town has to cover more itself" }} />
                {ch70.length > 1 && <LineChart title="Chapter 70 school aid" subtitle="The state's main aid for local schools" points={ch70.map(fyLabel)} fmt="usd" zeroBased source={src("DLS Municipal Databank, cherry sheets")}
                  help={{ what: "Chapter 70 is the state's formula aid for K-12 schools. It is most of the aid the town receives.", why: "It decides how much of the schools' cost the state covers before local taxes do.", good: "Rising Chapter 70 aid reduces the pressure on local taxes.", watch: "A town with high property wealth, like Southborough, gets little more than a minimum increase each year.", lean: "up-good", upMeans: "the state pays more of the school bill", downMeans: "the state pays less of the school bill" }} />}
              </div>
              {research && (
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <CherryTable title={`Aid coming to the town, ${fy2(cherryNow.fy)} cherry sheet`} lines={cherryLines(fiscal, cherryNow.fy, "receipts")} />
                  <CherryTable title={`Charges going to the state, ${fy2(cherryNow.fy)} cherry sheet`} lines={cherryLines(fiscal, cherryNow.fy, "charges")} />
                </div>
              )}
              {research && <Notes source="MA Division of Local Services, Municipal Databank cherry sheets (Receipts, Assessments and Charges)" cant="The newest year is the state's estimate and can change when the state budget is final. Cherry sheet aid and the CTHRU payments below are different counts: one is the state's plan, the other is what it actually paid, including grants." />}
            </div>
          )}
          {aid && <div className="grid gap-4 md:grid-cols-[minmax(0,16rem)_1fr]">
            <Stat label={`Paid by the state, FY${aid.year}`} value={<><span aria-hidden className="mr-0.5 text-stone-400">$</span>{Math.round(aid.total).toLocaleString("en-US")}</>}
              note={`${aid.payments.toLocaleString("en-US")} payments, July ${aid.year - 1} to June ${aid.year}`} />
            {research && (
              <Card className="overflow-x-auto">
                <p className="flex items-center gap-1.5 font-medium text-stone-900"><Icon name="Banknote" size={16} className="text-[var(--brand)]" />Biggest state payments to the town, FY{aid.year}</p>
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
            )}
          </div>}
          {aid && <p className="mt-3 text-xs text-stone-500">
            Includes grants and one-time money; the latest fiscal year is partial{aid.partialYear ? ` (FY${aid.partialYear} is not counted above)` : ""}.
            {research && <> Source: <a className="underline" href={CTHRU.url} target="_blank" rel="noreferrer">{CTHRU.name}</a>, payments to the Town of Southborough, state fiscal years run July to June.</>}
          </p>}
        </Section>
      )}

      <Section id="taxes" title="Taxes" action={<Link href="/budget" className="text-sm text-[var(--brand)] hover:underline">Your tax bill, in full →</Link>}>
        {taxLine && <Finding>{taxLine}</Finding>}
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {billNow && <Stat label={`Average single-family bill, FY${billNow.fiscal_year}`} value={fullUsd(billNow.value)} />}
          {resNow && <Stat label="Residential rate per $1,000" value={rate(resNow.value)} />}
          {billPct?.at(-1) && <Stat label="Bill as share of income" value={`${billPct.at(-1)!.value.toFixed(1)}%`} note="per-capita income" />}
          {roomNow && <Stat label="Unused taxing room" value={usd(roomNow.value)} />}
          {biz && <Stat label={`Businesses' share of the levy, FY${biz.now.fiscal_year}`} value={`${biz.now.value.toFixed(1)}%`}
            note={biz.then ? `${biz.then.value.toFixed(1)}% in FY${biz.then.fiscal_year}; the rest is paid by homes` : "the rest is paid by homes"}
            help="The share of all property tax dollars paid by commercial, industrial and business equipment property. A higher share means homes carry less." />}
        </div>
        {roomNow && <p className="mb-4 max-w-3xl text-sm text-stone-600"><strong className="font-medium text-stone-800">Unused taxing room</strong> is how much more the town could raise in property taxes under Proposition 2½ without a vote of the voters. Less room means a bigger budget increase would need an override.</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {line("Average single-family tax bill", "Typical yearly bill", (bill ?? []).map(fyLabel), fullUsd, HELP.bill, DLS, true)}
          {research && <>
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
            {levy && maxLevy && levy.length > 1 && <LineChart title="Property tax levy vs. levy limit" subtitle="What was levied against the most allowed" points={fyPts(levy)} secondary={{ name: "Levy limit", points: fyPts(maxLevy) }} fmt="usd" source={DLS}
              help={{ what: "The levy is the total property tax the town raised; the limit is the most it may raise under Proposition 2½ without an override. The shaded gap is the unused taxing room.", why: "It shows how close the town is to its ceiling.", lean: "neutral" }} />}
          </>}
        </div>
        {research && biz && biz.pts.length > 1 && (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {line("Business share of the property tax levy", "Commercial, industrial and personal property ÷ total levy", biz.pts.map(fyLabel), pct,
              { what: "The share of the levy paid by business property (commercial, industrial, and equipment owned by businesses). The rest comes from homes and open space.", why: "A bigger business share means less of the town's tax bill lands on homeowners.", good: "A rising share eases the load on homes.", watch: "A share that falls while the town grows can mean homes are carrying more of the cost.", lean: "up-good", upMeans: "businesses pay a bigger part of the levy", downMeans: "homes pay a bigger part of the levy" }, DLS)}
          </div>
        )}
        {votes.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-stone-900"><Icon name="Vote" size={16} className="text-[var(--brand)]" />Votes to go beyond Proposition 2½</h3>
            {voteLine && <Finding>{voteLine}</Finding>}
            <VotesTable votes={research ? votes : votes.slice(0, 5)} scroll={research} />
            {!research && votes.length > 5 && <p className="mt-2 text-xs text-stone-500">The latest 5 of {votes.length} votes since {votes.at(-1)!.vote_date.slice(0, 4)}. Switch to Research for all of them.</p>}
            {research && <Notes source="DLS Municipal Databank, Proposition 2½ votes (override, debt exclusion and capital exclusion reports)" />}
          </div>
        )}
        {research && <Notes source={`${DLS} (average single-family tax bill, tax rates by class, levy limit)`}
          cant={`Averages hide the spread: a bill is an average of single-family homes, not any one household. ${real ? "Switch to inflation-adjusted dollars on the Money page to compare years." : ""}`.trim()} />}
      </Section>

      {((freeCash?.length ?? 0) > 0 || debtNow || stab.length > 0) && (
        <Section id="reserves" title="Savings and debt" action={<Link href="/learn" className="text-sm text-[var(--brand)] hover:underline">What is free cash? →</Link>}>
          {(reserveLine || stabLine) && <Finding>{[reserveLine, stabLine].filter(Boolean).join(" ")}</Finding>}
          <div className="grid gap-4 md:grid-cols-2">
            {line("Free cash", "Certified savings as of July 1", fyPts(freeCash), usd, { what: "Free cash is money left over from the last year (unspent budget and extra revenue) that the state certifies each July. The town can spend it with a Town Meeting vote.", why: "It pays for one-time costs without borrowing or raising taxes, so it is the town's cushion.", lean: "neutral" }, DLS, true)}
            {stab.length > 1 && <LineChart title="Stabilization fund" subtitle="Rainy-day savings, all stabilization funds" points={fyPts(stab)} fmt="usd" zeroBased source={src(`${DLS}, stabilization funds`)}
              help={{ what: "The balance of the town's stabilization funds: savings set aside for emergencies and big needs, which Town Meeting can spend only by a two-thirds vote.", why: "It is the town's cushion for a bad year or a large one-time cost.", good: "A bigger balance, compared with the budget, means more room to absorb a shock.", watch: "A fund that shrinks while the budget grows is a cushion getting thinner.", lean: "up-good", upMeans: "a bigger cushion", downMeans: "a thinner cushion" }} />}
            {stabPct.length > 1 && <LineChart title="Stabilization fund as a share of the budget" subtitle="Fund balance ÷ operating budget" points={fyPts(stabPct)} fmt="pct" zeroBased source={src(`${DLS}, stabilization funds`)}
              help={{ what: "The stabilization balance compared with the size of the budget, so years of different size can be compared.", why: "Rating agencies and the state's advice look at the cushion as a share of the budget, not in dollars.", good: "Many towns aim for 5% or more.", watch: "Under 2% leaves little cushion.", lean: "up-good", upMeans: "a bigger cushion relative to spending", downMeans: "a thinner cushion relative to spending" }} />}
            {research && line("Free cash as a share of the budget", "Certified free cash ÷ operating budget", fyPts(freeCashPct, 100), pct, { what: "Free cash compared with the size of the budget, so years of different size can be compared.", why: "A common rule of thumb is to keep free cash around 3–5% of the budget; the state does not set a minimum.", lean: "neutral" }, DLS)}
          </div>
          {debtNow && (
            <div className="mt-8">
              <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-stone-900"><Icon name="Landmark" size={16} className="text-[var(--brand)]" />Debt</h3>
              {debtLine && <Finding>{debtLine}</Finding>}
              {(() => {
                // Outstanding debt counts only money already borrowed: say which recent approvals aren't in it yet.
                const since = `${new Date().getFullYear() - 3}-01-01`;
                const recent = votes.filter((v) => v.kind === "debt_exclusion" && v.won && v.vote_date >= since);
                return (
                  <p className="mb-3 max-w-3xl text-sm text-stone-600">
                    This counts only money the town has already borrowed. Borrowing that voters or Town Meeting approved but the
                    town hasn&apos;t taken out yet is not in it{recent.length > 0 && <>, such as the {recent.length} debt
                    exclusion{recent.length > 1 ? "s" : ""} passed since {since.slice(0, 4)} ({recent.map((v) => tidyVoteText(v.description)).join("; ")})</>},
                    and neither is any new borrowing for a school building.
                  </p>
                );
              })()}
              <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label={`Debt owed, FY${debtNow.fiscal_year}`} value={usd(debtNow.value)} note="long-term debt outstanding" />
                {debtPer.at(-1) && <Stat label="Debt per resident" value={fullUsd(debtPer.at(-1)!.value)} note={`FY${debtPer.at(-1)!.fiscal_year}`} />}
                {debtSvc.at(-1) && <Stat label="Debt payments, share of budget" value={`${debtSvc.at(-1)!.value.toFixed(1)}%`} note={`FY${debtSvc.at(-1)!.fiscal_year}, general fund`} />}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {line("Debt owed", "Long-term debt outstanding at year end", fyPts(debt), usd, { what: "What the town still owes on bonds and loans, such as for schools and the public safety building, as it reported to the state.", why: "Borrowing spreads the cost of big projects over many years, and the payments come out of future budgets.", good: "Falling debt means payments are shrinking; some debt is normal for a growing town.", watch: "New projects can push it up quickly. Much of it is paid by voter-approved debt exclusions, on top of the normal levy limit.", lean: "up-bad", upMeans: "the town owes more", downMeans: "the town owes less" }, DLS, true)}
                {line("Debt payments as a share of the budget", "General fund debt payments ÷ total budget", fyPts(debtSvc), pct, { what: "How much of each budget dollar goes to paying back borrowed money (principal and interest).", why: "Money spent on debt payments can't be spent on services.", good: "Lower leaves more for services.", watch: "Many finance advisors treat 10% or more as a heavy load.", lean: "up-bad", upMeans: "more of the budget goes to past borrowing", downMeans: "more of the budget is free for services" }, DLS, true)}
                {research && line("Debt per resident", "Debt owed ÷ population", fyPts(debtPer), fullUsd, { what: "Debt owed divided by the number of residents the state counts.", why: "It puts the debt in terms of what each resident would owe if it were paid at once.", lean: "up-bad", upMeans: "each resident's share of debt is larger", downMeans: "each resident's share is smaller" }, DLS, true)}
                {research && line("Debt compared with the value of all property", "Debt owed ÷ equalized value", fyPts(debtEqv), pct, { what: "Debt owed as a share of the state's estimate of what all taxable property in town is worth.", why: "A town with a big, growing tax base can carry more debt with less strain.", good: "Lower is lighter; state law caps borrowing at 5% for most towns.", lean: "up-bad", upMeans: "debt is growing faster than the tax base", downMeans: "the tax base is carrying the debt more easily" }, DLS, true)}
              </div>
            </div>
          )}
          {research && <Notes source={`${DLS} (certified free cash, levy limit, stabilization funds, long-term debt)`} cant="Debt shown is what the town reports in Schedule A, not the regional school district's own debt, which Southborough pays for through its Algonquin assessment." />}
        </Section>
      )}

      <Section id="schools" title="Schools" action={<Link href="/schools" className="text-sm text-[var(--brand)] hover:underline">Students, staff and the school budget →</Link>}>
        {enrollLine && <Finding>{enrollLine}</Finding>}
        {absNow && (
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label={`Chronic absence, ${schoolYear(absNow.year)}`} value={`${absNow.value.toFixed(1)}%`}
              note="of students missed 10% or more of the school year" href="/schools#doing" />
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {!research && sb && sb.length > 1 && <LineChart title="Southborough schools (PreK-8)" subtitle="Students enrolled, October count" points={sb.map((p) => ({ label: String(p.year), value: p.value }))} fmt="num" help={ENROLL_HELP} />}
          {research && schools.length > 0 && <BarChart title="K-8 students by school" subtitle={`FY${k8Now!.fy} enrollment`} items={schools} fmt={num} source="District budget books" help={{ what: "Students enrolled in each of Southborough's K-8 schools.", why: "Each school's size affects staffing, class sizes and whether buildings are crowded or underused.", lean: "neutral" }} />}
          {k8.length > 1 && <Card><p className="font-medium text-stone-900">K-8 enrollment</p><p className="mt-2 text-2xl font-semibold">{num(k8.at(-1)!.v)}</p><p className="text-sm text-stone-600">{k8.at(-1)!.v >= k8[0].v ? "up" : "down"} {num(Math.abs(k8.at(-1)!.v - k8[0].v))} since FY{k8[0].fy}.</p></Card>}
        </div>
        {research && (enroll.get("Southborough")?.length ?? 0) > 1 && <div className="mt-4"><EnrollmentHistory enroll={enroll} /></div>}
        <MovingNow topics={schoolTopics} />
      </Section>

      <Section id="people" title="People and homes">
        {(popLine || homesLine) && <Finding>{[popLine, homesLine].filter(Boolean).join(" ")}</Finding>}
        <div className="grid gap-4 md:grid-cols-2">
          {hasDemo && line("Population", "Residents in town", (pop ?? []).filter((p) => p.year >= 2012).map(label), num, HELP.population, CENSUS)}
          {line("New homes permitted each year", `Housing units authorized, ${permitPts[0]?.label}–${permitPts.at(-1)?.label}`, permitPts, num,
            { what: "New housing units the town authorized by building permit each year (houses, two-families, apartments). Census estimates years when the town didn't report every month. It counts new units only, not teardowns or additions.", lean: "neutral" }, "U.S. Census Bureau, Building Permits Survey", true)}
          {shi && shi.length > 0 && (
            <Card>
              <p className="font-medium text-stone-900">Affordable housing</p>
              <p className="text-xs text-stone-500">Share of year-round homes on the state&apos;s Subsidized Housing Inventory, {shi.at(-1)!.year}</p>
              <p className="mt-3 text-2xl font-semibold">{shi.at(-1)!.value.toFixed(1)}% <span className="text-base font-normal text-stone-600">of the 10% state goal{shiUnits ? ` · ${num(shiUnits.value)} units` : ""}</span></p>
              <div className="mt-2 h-2 rounded bg-stone-100"><div className="h-2 rounded bg-[var(--brand)]" style={{ width: `${Math.min(100, shi.at(-1)!.value * 10)}%` }} /></div>
              <p className="mt-1 text-xs text-stone-500">{shi.at(-1)!.value >= 10 ? "At or above the goal." : "Below the goal, which can leave the town open to Chapter 40B comprehensive permits."}</p>
            </Card>
          )}
          {research && <>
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
            {unitMix.length > 0 && <BarChart title="Homes by building type" subtitle={`Housing units, ${unitMix[0].year} estimate`} items={unitMix} fmt={num} source={CENSUS} help={{ what: "How many homes are in single-family houses versus buildings with 2–4, 5–19 or 20+ units. A town with few multi-unit buildings has fewer rental and starter-home options.", why: "The mix of homes decides who can afford to live here and how much the tax base can grow.", lean: "neutral" }} />}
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
          </>}
        </div>
        {research && <Notes source={`${CENSUS}; U.S. Census Bureau Building Permits Survey; MassHousing Subsidized Housing Inventory`} cant="Survey estimates have a margin of error, move slowly and lag real change." />}
        <MovingNow topics={devTopics} more={{ href: "/development", label: "Development projects" }} />
      </Section>

      {research && (
        <Section id="peers" title="Compared with nearby towns">
          {!peerTables.some((m) => m.metric.startsWith("average-single") || m.metric.startsWith("tax-rates")) && (
            <Empty>
              Tax comparisons need the Municipal Databank reports exported for <strong>all municipalities</strong> (not just Southborough), uploaded on
              Admin → Budget data. The peer towns kept are listed under <code>peers</code> in the town file.
            </Empty>
          )}
          {(peerTables.length > 0 || permitRows.length > 2) && (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {permitRows.length > 2 && <PeerTable title="New homes a year per 1,000 residents" year={endY!} fmt={(n) => n.toFixed(1)} calendar rows={permitRows as { municipality: string; value: number }[]} note={`Average over ${startY}–${endY}. Census permit counts; towns that skip months are estimated.`} />}
              {peerTables.map((m) => <PeerTable key={m.metric} title={m.title} year={m.data!.year} fmt={m.fmt} calendar={m.calendar}
                rows={[...m.data!.rows, ...((f(m.metric) ?? (demo.get(m.home ?? m.metric) ?? []).map((p) => ({ fiscal_year: p.year, value: p.value })))?.filter((p) => p.fiscal_year === m.data!.year).map((p) => ({ municipality: "Southborough", value: p.value })) ?? [])]} />)}
            </div>
          )}
        </Section>
      )}

      <SimpleFoot research={research} />
    </div>
  );
}

const ENROLL_HELP: ChartHelp = { what: "Students in the Southborough district, preschool through grade 8, from the state's October enrollment count. Years before 2005 are every five years.", why: "Enrollment drives the biggest part of the budget: staffing, buildings and busing.", lean: "neutral" };

const PEER_COLORS = ["#2a78d6", "#d9822b", "#2f9e6e", "#8a5cc2", "#c4423b", "#6b7280", "#b8a02a"];

/** Enrollment over time for the district and nearby districts, each rescaled so the first shared year is 100. */
function EnrollmentHistory({ enroll }: { enroll: Map<string, DemoPoint[]> }) {
  const home = enroll.get("Southborough")!;
  const regional = enroll.get("Northboro-Southboro Regional");
  const years = home.map((p) => p.year).filter((y) => y >= 2005);
  const series = [...enroll].filter(([, pts]) => years.every((y) => pts.some((p) => p.year === y)) && years.length > 1).map(([name, pts], i) => {
    const base = pts.find((p) => p.year === years[0])!.value;
    return { name: name === "Northboro-Southboro Regional" ? "Algonquin (9-12)" : name, color: name === "Southborough" ? PEER_COLORS[0] : PEER_COLORS[(i % (PEER_COLORS.length - 1)) + 1],
      points: years.map((y) => ({ label: String(y), value: (100 * pts.find((p) => p.year === y)!.value) / base })) };
  });
  return (
    <Section title="School enrollment over time">
      <div className="grid gap-4 md:grid-cols-2">
        <LineChart title="Southborough schools (PreK-8)" subtitle="Students enrolled, October count" points={home.map((p) => ({ label: String(p.year), value: p.value }))} fmt="num"
          help={{ what: "Students in the Southborough district, preschool through grade 8, from the state's October enrollment count. Years before 2005 are every five years.", why: "Enrollment drives the biggest part of the budget: staffing, buildings and busing.", lean: "neutral" }} source="Massachusetts DESE" />
        {regional && regional.length > 1 && <LineChart title="Algonquin Regional High School" subtitle="Grades 9-12, Northborough and Southborough combined" points={regional.map((p) => ({ label: String(p.year), value: p.value }))} fmt="num"
          help={{ what: "Students at the shared regional high school, from both towns.", why: "High school enrollment sets the assessment each town pays for Algonquin.", lean: "neutral" }} source="Massachusetts DESE" />}
        {series.length > 1 && <div className="md:col-span-2"><IndexChart title="Enrollment growth compared with nearby districts" subtitle={`Each line starts at 100 in ${years[0]}`} series={series} source="Massachusetts DESE"
          help={{ what: "Shows how fast each district's enrollment has grown or shrunk since the starting year, whatever its size. Districts with different grades (K-8 vs. K-12) are still comparable as a trend.", why: "Falling enrollment can mean fewer classrooms to fund, while fast growth means more spending on space and staff.", lean: "neutral" }} /></div>}
      </div>
    </Section>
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