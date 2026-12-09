import Link from "next/link";
import { Suspense } from "react";
import { BarChart, IndexChart, LineChart, type Fmt } from "@/components/charts";
import { RangeToggle } from "@/components/range";
import { FORMATS, type FmtName } from "@/lib/fmt";
import { Card, Empty, Loading, PageHeader, Section, Stat, usd } from "@/components/ui";
import { at, getDemographics, getDistrictEnrollment, getPeerRows, getPeerSeries, share, type DemoPoint } from "@/lib/about";
import type { ChartHelp } from "@/lib/budget-help";
import { getFiscalMetrics, getSchoolStats } from "@/lib/dashboard";
import { toRealDollars } from "@/lib/inflation";

import { Spending, type SpendRow } from "./spending";

export const metadata = { title: "About the town" };

export default function AboutPage() {
  return (
    <Suspense fallback={<Loading />}>
      <About />
    </Suspense>
  );
}

const { num, pct, fullUsd, rate } = FORMATS;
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
  const [demo, fiscal, school, enroll, peerUnits, peerPop] = await Promise.all([
    getDemographics(), getFiscalMetrics(), getSchoolStats(), getDistrictEnrollment(), getPeerSeries("building-permits:units"), getPeerSeries("census:population")]);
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
  // Where the operating budget goes, by function (voted budgets only): latest year vs. the first year on record.
  const FUNCS: Record<string, string> = {
    education: "Schools", "public-safety": "Police, fire & public safety", "unclassified-benefits": "Employee benefits", "general-government": "General government",
    "public-works": "Public works", "debt-service-gen-fund": "Debt service", "human-services": "Human services (senior, health, veterans)",
    "culture-and-recreation": "Library, culture & recreation", "liability-insurance": "Liability insurance",
  };
  const total = f("budget-by-function:grand-total");
  const spendYear = total?.at(-1)?.fiscal_year;
  const spend: SpendRow[] | null = total && spendYear && total.length > 1 ? Object.keys(FUNCS).flatMap((k) => {
    const pts = f(`budget-by-function:${k}`);
    const now = pts?.find((p) => p.fiscal_year === spendYear), then = pts?.[0];
    const t0 = total.find((p) => p.fiscal_year === then?.fiscal_year);
    if (!now || !then || !t0) return [];
    const years = now.fiscal_year - then.fiscal_year;
    return [{ name: FUNCS[k], now: now.value, share: (100 * now.value) / total.at(-1)!.value, share0: (100 * then.value) / t0.value,
      cagr: years > 0 && then.value > 0 ? (Math.pow(now.value / then.value, 1 / years) - 1) * 100 : null, from: then.fiscal_year, year: spendYear, total: total.at(-1)!.value }];
  }).sort((a, b) => b.now - a.now) : null;
  const split = ratio.some((r) => Math.abs(r.value - 1) > 0.001);

  // K-8 enrollment: the latest year we have, against residents under 18
  const k8 = [...school].filter(([k]) => k.startsWith("enrollment|") && k.endsWith("|All K-8|")).map(([k, v]) => ({ fy: Number(k.split("|")[1]), v })).sort((a, b) => a.fy - b.fy);
  const k8Now = k8.at(-1);
  const kids = at(demo.get("population-under-18"));
  const schools = k8Now ? ["Woodward", "Finn", "Neary", "Trottier"].flatMap((s) => { const v = school.get(`enrollment|${k8Now.fy}|${s}|`); return v ? [{ label: s, value: v }] : []; }) : [];

  const unitMix = [...demo.keys()].filter((k) => k.startsWith("housing-units:")).flatMap((k) => { const p = at(demo.get(k)); return p ? [{ label: k.split(":")[1], value: p.value, year: p.year }] : []; });
  const owner = at(demo.get("owner-occupied-homes")), renter = at(demo.get("renter-occupied-homes"));
  const hasDemo = demo.has("population");
  const popNow = at(pop), hhNow = at(hh);

  const line = (title: string, subtitle: string, pts: { label: string; value: number }[], fmt: Fmt, help: ChartHelp, source: string, zero = false) =>
    pts.length >= 2 ? <LineChart title={title} subtitle={subtitle} points={pts} fmt={fmtName(fmt)} zeroBased={zero} help={help} source={source} /> : null;
  const CENSUS = "U.S. Census Bureau (decennial census and American Community Survey 5-year estimates)";
  const DLS = "Massachusetts DLS Municipal Databank";

  // Plain-language highlights, computed from the same numbers as the charts below (no AI, so they can't drift from the data).
  const glance: string[] = [];
  if (popNow && hhNow) {
    const p0 = pop?.find((p) => p.year === 2000), old = at(share(demo.get("population-65-plus"), pop)), young = at(share(demo.get("population-under-18"), pop)), inc = at(demo.get("median-household-income"));
    glance.push(`${num(popNow.value)} people live in ${num(hhNow.value)} households (${popNow.year})${p0 ? `, up ${Math.round((popNow.value / p0.value - 1) * 100)}% since the 2000 census` : ""}.${old && young ? ` ${old.value.toFixed(0)}% of residents are 65 or older and ${young.value.toFixed(0)}% are under 18.` : ""}${inc ? ` Median household income is ${fullUsd(inc.value)}.` : ""}`);
  }
  if (bill && bill.length > 10) {
    const now = bill.at(-1)!, then = bill.at(-11)!;
    const real = toRealDollars(bill);
    // the newest year may not have price data yet, so the inflation-adjusted change runs to the latest year that does
    const rNow = real?.points.at(-1), rThen = real?.points.find((p) => p.fiscal_year === then.fiscal_year);
    const adj = rNow && rThen && rNow.fiscal_year > rThen.fiscal_year ? Math.round((rNow.value / rThen.value - 1) * 100) : null;
    // same window for both figures: through the latest priced year when there is one
    const endPt = (adj !== null && bill.find((p) => p.fiscal_year === rNow!.fiscal_year)) || now;
    const nominal = Math.round((endPt.value / then.value - 1) * 100);
    glance.push(`The average single-family tax bill is ${fullUsd(now.value)} (FY${now.fiscal_year}). From FY${then.fiscal_year} to FY${endPt.fiscal_year} it rose ${nominal}%${adj !== null ? `, or ${adj >= 0 ? "+" : "−"}${Math.abs(adj)}% after inflation` : ""}.${billPct?.at(-1) ? ` That is ${billPct.at(-1)!.value.toFixed(1)}% of per-capita income.` : ""}`);
  }
  if (resRate?.at(-1)) glance.push(`The residential tax rate is ${rate(resRate.at(-1)!.value)} per $1,000${!split && ratio.length ? ", and businesses are taxed at the same rate" : ""}.`);
  const sb = enroll.get("Southborough")?.filter((p) => p.year >= 2005);
  if (sb && sb.length > 1) {
    const chg = (pts: DemoPoint[]) => pts.at(-1)!.value / pts.find((p) => p.year === sb[0].year)!.value - 1;
    const peers = [...enroll].filter(([n, pts]) => n !== "Southborough" && n !== "Northboro-Southboro Regional" && pts.some((p) => p.year === sb[0].year));
    const shrank = peers.filter(([, pts]) => chg(pts) < 0).length;
    glance.push(`PreK-8 enrollment is ${num(sb.at(-1)!.value)}, ${chg(sb) < 0 ? "down" : "up"} ${Math.abs(Math.round(chg(sb) * 100))}% since ${sb[0].year}${peers.length ? `; ${shrank} of ${peers.length} nearby districts shrank over the same period` : ""}.`);
  }
  if (all10 > 0) glance.push(`About ${Math.round(all10 / last10.length)} new homes a year were permitted in ${last10[0]}–${last10.at(-1)}, ${multi10 === 0 ? "all single-family" : `${Math.round((100 * (all10 - multi10)) / all10)}% single-family`}.`);
  if (shi?.length) glance.push(`${shi.at(-1)!.value.toFixed(1)}% of homes count as affordable under Chapter 40B (goal: 10%).`);
  if (spend?.length) glance.push(`${spend[0].name} take ${spend[0].share.toFixed(0)}% of the FY${spend[0].year} operating budget; the fastest-growing slice since FY${spend[0].from} is ${[...spend].filter((r) => r.cagr !== null).sort((a, b) => b.cagr! - a.cagr!)[0]?.name.toLowerCase()}.`);

  return (
    <div className="space-y-10">
      <PageHeader title="About Southborough" intro="Who lives here, what the housing looks like, what taxes cost, and how each has changed over time.">
        <RangeToggle />
      </PageHeader>

      {!hasDemo && (
        <Empty>
          Population and housing figures come from the Census Bureau and haven&apos;t been collected yet. Add a free <code>CENSUS_API_KEY</code> to <code>.env</code>,
          then run <code>towndigest run --town southborough-ma --sources census</code>. Tax and school figures below are already available.
        </Empty>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {popNow && <Stat label={`Residents, ${popNow.year}`} value={num(popNow.value)} />}
        {hhNow && <Stat label={`Households, ${hhNow.year}`} value={num(hhNow.value)} note={popNow ? `${(popNow.value / hhNow.value).toFixed(2)} people each` : undefined} />}
        {at(demo.get("median-age")) && <Stat label="Median age" value={at(demo.get("median-age"))!.value.toFixed(1)} />}
        {at(demo.get("median-household-income")) && <Stat label="Median household income" value={fullUsd(at(demo.get("median-household-income"))!.value)} />}
        {bill && <Stat label={`Average single-family tax bill, FY${bill.at(-1)!.fiscal_year}`} value={fullUsd(bill.at(-1)!.value)} href="/budget" />}
        {k8Now && <Stat label={`K-8 students, FY${k8Now.fy}`} value={num(k8Now.v)} note={kids ? `${((100 * k8Now.v) / kids.value).toFixed(0)} per 100 residents under 18` : undefined} />}
      </div>

      {glance.length > 0 && (
        <Card>
          <p className="font-medium text-stone-900">At a glance</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">{glance.map((g) => <li key={g}>{g}</li>)}</ul>
        </Card>
      )}

      {hasDemo && <Section title="People">
        <div className="grid gap-4 md:grid-cols-2">
          {line("Population", "Residents in town", (pop ?? []).filter((p) => p.year >= 2012).map(label), num, HELP.population, CENSUS)}
          {line("Households", "Occupied homes", (hh ?? []).map(label), num, { what: "Occupied homes. The count can grow faster than population when household size shrinks.", why: "Households, not people, are what pay property tax and demand housing, so this tracks housing need more closely than population.", lean: "neutral" }, CENSUS)}
          {line("Retirement age (65 and older)", "Share of the population", share(demo.get("population-65-plus"), pop).map(label), pct, HELP.old, CENSUS)}
          {line("School age and younger (under 18)", "Share of the population", share(demo.get("population-under-18"), pop).map(label), pct, HELP.young, CENSUS)}
          {line("Median household income", "Survey estimate, not adjusted for inflation", (demo.get("median-household-income") ?? []).map(label), fullUsd, { what: "The middle household income in town. Half of households earn more, half less.", why: "Income is how well residents can afford the tax bill and housing costs.", lean: "neutral" }, CENSUS)}
          {line("Adults with a bachelor's degree or higher", "Share of residents 25 and older", (demo.get("bachelors-degree-or-higher") ?? []).map(label), pct, { what: "A common marker of the town's education level.", why: "Education level is linked to income and to how much residents value school quality.", lean: "neutral" }, CENSUS)}
        </div>
      </Section>}

      <Section title="Homes">
        <div className="grid gap-4 md:grid-cols-2">
          {line("New homes permitted each year", `Housing units authorized, ${permitPts[0]?.label}–${permitPts.at(-1)?.label}`, permitPts, num,
            { what: "New housing units the town authorized by building permit each year (houses, two-families, apartments). Census estimates years when the town didn't report every month. It counts new units only, not teardowns or additions.", lean: "neutral" }, "U.S. Census Bureau, Building Permits Survey", true)}
          {all10 > 0 && (
            <Card>
              <p className="font-medium text-stone-900">New homes, last 10 years</p>
              <p className="text-xs text-stone-500">{last10[0]}–{last10.at(-1)}</p>
              <p className="mt-3 text-2xl font-semibold">{num(all10)} <span className="text-base font-normal text-stone-600">homes, about {Math.round(all10 / last10.length)} a year</span></p>
              <p className="text-sm text-stone-600">{multi10 === 0 ? "All were single-family houses." : `${Math.round((100 * (all10 - multi10)) / all10)}% single-family; ${num(multi10)} in two-family or larger buildings.`}</p>
            </Card>
          )}
          {shi && shi.length > 0 && (
            <Card>
              <p className="font-medium text-stone-900">Affordable housing</p>
              <p className="text-xs text-stone-500">Share of year-round homes on the state&apos;s Subsidized Housing Inventory, {shi.at(-1)!.year}</p>
              <p className="mt-3 text-2xl font-semibold">{shi.at(-1)!.value.toFixed(1)}% <span className="text-base font-normal text-stone-600">of the 10% state goal{shiUnits ? ` · ${num(shiUnits.value)} units` : ""}</span></p>
              <div className="mt-2 h-2 rounded bg-stone-100"><div className="h-2 rounded bg-[var(--brand)]" style={{ width: `${Math.min(100, shi.at(-1)!.value * 10)}%` }} /></div>
              <p className="mt-1 text-xs text-stone-500">{shi.at(-1)!.value >= 10 ? "At or above the goal." : "Below the goal, which can leave the town open to Chapter 40B comprehensive permits."}</p>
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
        </div>
      </Section>

      <Section title="Taxes" action={<Link href="/budget" className="text-sm text-[var(--brand)] hover:underline">Full budget &amp; taxes →</Link>}>
        <div className="grid gap-4 md:grid-cols-2">
          {line("Average single-family tax bill", "Typical yearly bill", (bill ?? []).map(fyLabel), fullUsd, HELP.bill, DLS, true)}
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
        </div>
      </Section>

      <Section title="Schools">
        <div className="grid gap-4 md:grid-cols-2">
          {schools.length > 0 && <BarChart title="K-8 students by school" subtitle={`FY${k8Now!.fy} enrollment`} items={schools} fmt={num} source="District budget books" help={{ what: "Students enrolled in each of Southborough's K-8 schools.", why: "Each school's size affects staffing, class sizes and whether buildings are crowded or underused.", lean: "neutral" }} />}
          {k8.length > 1 && <Card><p className="font-medium text-stone-900">K-8 enrollment</p><p className="mt-2 text-2xl font-semibold">{num(k8.at(-1)!.v)}</p><p className="text-sm text-stone-600">{k8.at(-1)!.v >= k8[0].v ? "up" : "down"} {num(Math.abs(k8.at(-1)!.v - k8[0].v))} since FY{k8[0].fy}. Longer history is below.</p></Card>}
        </div>
      </Section>

      {spend && <Spending spend={spend} pop={popNow} />}

      {(enroll.get("Southborough")?.length ?? 0) > 1 && <EnrollmentHistory enroll={enroll} />}

      <Section title="Compared with nearby towns">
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

      <Card className="text-sm text-stone-600">
        <p className="font-medium text-stone-900">Still to come</p>
        <p className="mt-1">Commercial property counts.</p>
      </Card>
    </div>
  );
}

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
