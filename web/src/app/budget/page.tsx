import Link from "next/link";
import { SourceTag } from "@/components/source";
import { Suspense } from "react";
import { MoneyRow } from "@/components/blocks";
import { BarChart, IndexChart, LineChart, type Fmt, type IndexSeries } from "@/components/charts";
import { DRILL_HELP, DrillDownChart } from "@/components/drilldown";
import { HowToRead } from "@/components/help";
import { RangeToggle } from "@/components/range";
import { WaffleDrill } from "@/components/waffle-drill";
import { Term } from "@/components/help";
import { DollarsToggle } from "@/components/nav";
import { SectionNav } from "@/components/section-nav";
import { Card, Empty, Loading, Section, Stat, usd } from "@/components/ui";
import { buildDrill } from "@/lib/budget-detail";
import { buildTree } from "@/lib/budget-tree";
import { drillYears } from "@/lib/budget-detail";
import { FORMATS, type FmtName } from "@/lib/fmt";
import { genericHelp, SERIES_HELP, type ChartHelp } from "@/lib/budget-help";
import { getFiscalMetrics, getProposedFiscal, getMoneyItems, getSchoolLines, getSchoolStats, getTopics, type FiscalPoint } from "@/lib/dashboard";
import { q, TOWN } from "@/lib/db";
import { cpiForFY, isMoney, lastCpiYear, toRealDollars } from "@/lib/inflation";
import { SearchBox } from "@/components/search-box";
import { BudgetLineHits, ItemHits, Pager, WholeSiteLink } from "@/components/search-results";
import { searchBudgetLines, searchItems, sectionQuery } from "@/lib/search";
import { getDollars, getView } from "@/lib/view";
import { MoneyStory } from "./story";
import { EditorPlaced } from "@/components/editor-placed";

export const metadata = { title: "Money" };

export default function BudgetPage({ searchParams }: PageProps<"/budget">) {
  return (
    <Suspense fallback={<Loading />}>
      <BudgetOrSearch searchParams={searchParams} />
    </Suspense>
  );
}

async function BudgetOrSearch({ searchParams }: { searchParams: PageProps<"/budget">["searchParams"] }) {
  const sp = await searchParams;
  const query = sectionQuery(sp);
  return query ? <MoneySearch query={query} page={Math.max(0, Math.floor(Number(sp.page) || 0))} /> : <Budget />;
}

function MoneySearchBox({ query = "" }: { query?: string }) {
  return (
    <div className="max-w-xl">
      <SearchBox action="/budget" defaultValue={query} label="Search money"
        placeholder="Search spending, grants, budget lines and tax impacts" />
    </div>
  );
}

const MONEY_PER_PAGE = 25;

/** Money items from meeting summaries (amounts, the money category, tax impact) and matching school budget lines. */
async function MoneySearch({ query, page }: { query: string; page: number }) {
  const [view, items, lines] = await Promise.all([
    getView(), searchItems(query, "money", { limit: MONEY_PER_PAGE, offset: page * MONEY_PER_PAGE }),
    page ? Promise.resolve([]) : searchBudgetLines(query),
  ]);
  const href = (n: number) => `/budget?${new URLSearchParams({ q: query, ...(n ? { page: String(n) } : {}) })}`;
  return (
    <div className="space-y-8">
      <header className="max-w-3xl space-y-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.16em] text-[var(--accent)]">Money</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[var(--brand-ink)]">Money matters that mention &ldquo;{query}&rdquo;</h1>
          <p className="mt-1 text-sm text-stone-600"><Link href="/budget" className="text-[var(--brand)] hover:underline">← Back to the budget</Link></p>
        </div>
        <MoneySearchBox query={query} />
      </header>
      <Section title={`In meetings (${items.total})`}>
        {items.hits.length ? <ItemHits hits={items.hits} view={view} money />
          : <Empty>No spending, grants or tax items in the meeting summaries mention {query}.</Empty>}
        <div className="mt-4"><Pager page={page} pages={Math.ceil(items.total / MONEY_PER_PAGE)} href={href} /></div>
      </Section>
      {lines.length > 0 && (
        <Section title="School budget lines">
          <p className="mb-2 text-sm text-stone-600">From the district budget books: the newest year for each district, with the year before.</p>
          <BudgetLineHits lines={lines} />
        </Section>
      )}
      <WholeSiteLink q={query} />
    </div>
  );
}

const fmtNameFor = (unit: string): FmtName => (unit === "usd_per_1000" ? "rate" : unit === "pct" ? "pct" : unit === "count" ? "num" : "usd");
const fmtFor = (unit: string): Fmt => FORMATS[fmtNameFor(unit)];

const prettyMetric = (m: string) =>
  m.split(":").map((p) => p.replace(/-/g, " ")).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" — ");

/** Well-known series, matched by name. Patterns are tried in order: state Databank exports first, then the
 * town's own budget documents (budget-recap / tax-history), so either source lights them up. */
const KEY_SERIES: { match: RegExp[]; title: string; subtitle: string; zero?: boolean }[] = [
  { match: [/tax-rate.*:residential$/, /^tax-history:tax-rate$/, /^budget-recap:tax-rate$/], title: "Residential tax rate", subtitle: "Dollars of tax per $1,000 of assessed home value" },
  { match: [/^levy-limit:maximum-levy-limit$/, /^levy-limit:levy-limit$/, /^budget-recap:total-levy-limit$/, /^levy-limit:/], title: "Levy limit", subtitle: "The most the town may raise from property taxes under Proposition 2½", zero: true },
  { match: [/(^|:)(total-)?(tax-)?levy$/], title: "Property tax levy", subtitle: "Total raised from property taxes", zero: true },
  { match: [/^average-single-family-tax-bill:single-family-tax-bill$/, /^average-single-family-tax-bill/, /^tax-history:average-single-family-bill$/, /avg.*tax-bill/], title: "Average single-family tax bill", subtitle: "Typical yearly bill", zero: true },
  // Databank only: the town recap's "certified free cash" line is the part spent in the budget, not the total certified.
  { match: [/^free-cash/], title: "Free cash", subtitle: "Certified leftover money from the prior year", zero: true },
  { match: [/^budget-by-function:grand-total$/], title: "Operating budget", subtitle: "Total voted at Town Meeting (town departments, schools, benefits, debt)", zero: true },
  { match: [/new-growth/], title: "New growth", subtitle: "Extra levy capacity from new construction", zero: true },
  { match: [/excess-levy/, /^budget-recap:levy-balance$/], title: "Excess levy capacity", subtitle: "Room left under the levy limit", zero: true },
];

const sourceLabel = (source: string) =>
  source.startsWith("dls_databank:") ? "Massachusetts DLS Municipal Databank" : source.startsWith("town_budget") ? "Town budget documents" : source;

const fy = (y: number) => `FY${String(y).slice(2)}`;
const toLabeled = (pts: { fiscal_year: number; value: number }[]) => pts.map((p) => ({ label: fy(p.fiscal_year), value: p.value }));

/** The points to draw for a series: as reported, or in today's dollars with the reported line kept as a ghost. */
function chartPoints(points: FiscalPoint[], real: boolean) {
  const adj = real && isMoney(points[0].unit) ? toRealDollars(points) : null;
  if (!adj) return { points: toLabeled(points) };
  const kept = points.filter((p) => adj.points.some((a) => a.fiscal_year === p.fiscal_year));
  return {
    points: toLabeled(adj.points), compare: toLabeled(kept), compareName: "As reported",
    suffix: ` · in ${fy(adj.baseFy)} dollars`, trendPrefix: "After inflation: ",
  };
}

/** The levy and the limit over the years both have, plus the levy as a share of the limit and the room left each year. */
function levyVsLimit(levy: FiscalPoint[], limit: FiscalPoint[], real: boolean) {
  const lim = new Map(limit.map((p) => [p.fiscal_year, p.value]));
  const both = levy.filter((p) => (lim.get(p.fiscal_year) ?? 0) > 0);
  if (both.length < 2) return null;
  const limPts = both.map((p) => ({ ...p, value: lim.get(p.fiscal_year)! }));
  const l = chartPoints(both, real), m = chartPoints(limPts, real);
  const ratio = both.map((p) => ({ label: fy(p.fiscal_year), value: (100 * p.value) / lim.get(p.fiscal_year)! }));
  const details: Record<string, { k: string; v: string }[]> = {};
  for (const p of l.points) {
    const cap = m.points.find((q) => q.label === p.label);
    if (cap) details[p.label] = [{ k: "Room under limit", v: usd(cap.value - p.value) }];
  }
  return { levy: l, limit: m.points, ratio, details };
}

/** Growth since a shared starting year (=100) for the money series and for prices, over the longest window they share. */
function growthVsInflation(key: { title: string; points: FiscalPoint[] }[]) {
  const wanted = ["Average single-family tax bill", "Property tax levy", "Operating budget"];
  let cands = wanted.flatMap((t) => { const k = key.find((x) => x.title === t); return k ? [k] : []; })
    .filter((k) => isMoney(k.points[0].unit)).sort((a, b) => b.points.length - a.points.length);
  const window = (set: typeof cands) => {
    const years = set.map((k) => new Set(k.points.filter((p) => p.value > 0 && cpiForFY(p.fiscal_year)).map((p) => p.fiscal_year)));
    return set.length ? [...years[0]].filter((y) => years.every((s) => s.has(y))).sort((a, b) => a - b) : [];
  };
  while (cands.length > 1 && window(cands).length < 8) cands = cands.slice(0, -1);
  const yrs = window(cands);
  if (!cands.length || yrs.length < 3) return null;
  const idx = (f: (y: number) => number) => yrs.map((y) => ({ label: fy(y), value: (f(y) / f(yrs[0])) * 100 }));
  const colors = ["#2a78d6", "#c46a1a", "#1b8a6b"];
  const series: IndexSeries[] = cands.map((k, i) => ({
    name: k.title.replace("Average single-family tax bill", "Tax bill").replace("Property tax levy", "Levy").replace("Operating budget", "Budget"),
    color: colors[i % colors.length], points: idx((y) => k.points.find((p) => p.fiscal_year === y)!.value),
  }));
  series.push({ name: "Prices", color: "#52514e", dashed: true, points: idx((y) => cpiForFY(y)!) });
  return { series, from: yrs[0], to: yrs.at(-1)! };
}

const GROWTH_HELP: ChartHelp = {
  what: "Every line starts at 100 in the first year, so you can compare growth rates directly even though the dollar amounts differ. The dashed line is general inflation (the Consumer Price Index).",
  why: "If the tax bill grows faster than prices year after year, it takes a bigger share of household budgets even before any new spending is approved.",
  good: "A line that stays on or below the dashed inflation line is growing no faster than prices: that cost is flat in real terms.",
  watch: "A line well above the dashed one is growing faster than prices; a gap that keeps widening is where the pressure on household budgets is coming from. A tax bill that outruns the levy usually means home values (and your share of the tax base) rose.",
  lean: "up-bad",
};

async function Budget() {
  const view = await getView();
  const real = (await getDollars()) === "real";
  const deep = view === "research";
  const fiscal = await getFiscalMetrics();
  const series = [...fiscal.entries()].filter(([, pts]) => pts.length >= 2);
  const used = new Set<string>();
  const key = KEY_SERIES.flatMap((k) => {
    let hit: (typeof series)[number] | undefined;
    for (const re of k.match) if ((hit = series.find(([name]) => re.test(name) && !used.has(name)))) break;
    if (!hit) return [];
    used.add(hit[0]);
    return [{ ...k, name: hit[0], points: hit[1] }];
  });
  const others = series.filter(([name]) => !used.has(name) && !name.startsWith("budget-line:"));
  // The waffle uses voted town figures, plus the Town Meeting request for years that have no voted document yet.
  const withRequests: typeof fiscal = new Map([...fiscal].map(([m, pts]) => [m, [...pts]]));
  const requestedYears = new Set<number>();
  for (const [m, pts] of await getProposedFiscal()) {
    const have = new Set((withRequests.get(m) ?? []).map((p) => p.fiscal_year));
    for (const p of pts) if (!have.has(p.fiscal_year)) { withRequests.set(m, [...(withRequests.get(m) ?? []), p]); if (m.startsWith("budget-by-function:")) requestedYears.add(p.fiscal_year); }
  }
  const treeYears = drillYears(withRequests).filter((y) => y >= 2022 && y <= 2026);
  const [schoolLines, schoolStats] = [await getSchoolLines(), await getSchoolStats()];
  const trees: Record<number, ReturnType<typeof buildTree>> = {};
  for (const y of treeYears) { const d = buildDrill(withRequests, y); if (d) trees[y] = buildTree(d, schoolLines, schoolStats); }
  const waffleYears = Object.keys(trees).map(Number).sort((a, b) => a - b);
  const drill = buildDrill(fiscal);   // newest voted year, for the plain list below the waffle
  const tree = waffleYears.length ? trees[waffleYears[waffleYears.length - 1]] : null;
  const breakdown = drill ? null : latestBreakdown(fiscal);
  const growth = growthVsInflation(key);
  // The levy and the limit tell one story, so they share a chart (with the ratio between them) instead of two.
  const levy = key.find((k) => k.title === "Property tax levy"), limit = key.find((k) => k.title === "Levy limit");
  const levyChart = levy && limit ? levyVsLimit(levy.points, limit.points, real) : null;
  const lineKeys = levyChart ? key.filter((k) => k !== levy && k !== limit) : key;

  return (
    <div className="space-y-12">
      <header className="max-w-3xl">
        <p className="text-sm font-medium uppercase tracking-[0.16em] text-[var(--accent)]">Money</p>
        <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-[var(--brand-ink)] md:text-5xl">What the town spends, and what it costs you</h1>
        <p className="mt-3 text-lg leading-relaxed text-stone-600">
          Your tax bill, where the town&apos;s money comes from (homes, businesses, the state, fees), how close it is to its legal limit on property taxes, what&apos;s pushing costs up, and the loans it&apos;s still paying off.
        </p>
        <div className="mt-5"><MoneySearchBox /></div>
      </header>

      <SectionNav items={[
        { id: "income", label: "Where it comes from" }, { id: "limit", label: "The limit" }, { id: "drivers", label: "What's driving it" },
        { id: "debt", label: "Debt" }, { id: "explore", label: "Explore the budget" }, { id: "trends", label: "Trends" },
        { id: "meetings", label: "At meetings" }, { id: "topics", label: "Budget topics" },
      ]} />

      <MoneyStory research={deep} />

      <div id="explore" className="scroll-mt-28 border-t border-stone-200 pt-10">
        <h2 className="font-display text-3xl font-semibold tracking-tight text-[var(--brand-ink)]">Explore the budget</h2>
        <p className="mt-1 max-w-3xl text-stone-600">Long-term trends and every line of the budget, from the town&apos;s budget documents and the state&apos;s Municipal Databank.</p>
      </div>

      <Card className="text-sm leading-relaxed text-stone-700">
        <p>
          Southborough pays for schools, public safety, roads and other services mostly with <strong>property taxes</strong>.
          State law (<Link href="/learn/prop-2-5" className="text-[var(--brand)] hover:underline">Proposition 2½</Link>) sets
          a <Term k="levy-limit">levy limit</Term>: the total property tax can grow by only 2.5% a year plus <Term k="new-growth">new construction</Term>.
          To go higher, voters must approve an <Term k="override">override</Term> or a <Term k="debt-exclusion">debt exclusion</Term> at the ballot box.
          The budget is proposed in the winter and voted at <Link href="/learn/town-meeting" className="text-[var(--brand)] hover:underline">Town Meeting</Link> in the spring.
        </p>
        <p className="mt-2"><Link href="/learn/budget-cycle" className="text-[var(--brand)] hover:underline">How the budget year works →</Link></p>
      </Card>

      {key.length > 0 || breakdown || drill ? (
        <>
          <Tiles keySeries={key} />
          <Section id="trends" title="Trends" action={<div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2"><RangeToggle /><DollarsToggle dollars={real ? "real" : "nominal"} /></div>}>
            <p className="mb-3 text-sm text-stone-600">
              {real
                ? <>Dollar amounts are restated in today&apos;s dollars, so a rising line is growing <em>faster than prices</em>. The dashed line is the amount as originally reported.</>
                : <>Amounts are as reported each year. Switch to <strong>Inflation-adjusted</strong> to see which costs are growing faster than prices.</>}
              {" "}<Term k="cpi">Inflation</Term> is measured by the Consumer Price Index through {fy(lastCpiYear)}; later years can&apos;t be adjusted yet.
            </p>
            {growth && (
              <div className="mb-4 max-w-3xl">
                <IndexChart title={`Growth vs. inflation, ${fy(growth.from)} to ${fy(growth.to)}`}
                  subtitle={`Each line starts at 100 in ${fy(growth.from)}. A line above the dashed "Prices" line has grown faster than inflation.`}
                  series={growth.series} help={GROWTH_HELP}
                  source="Town budget documents, Massachusetts DLS Municipal Databank; U.S. Bureau of Labor Statistics CPI-U" />
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              {levyChart && (
                <LineChart wide title="Property tax levy vs. levy limit" subtitle={`What the town collected, against the most it may collect${levyChart.levy.suffix ?? ""}`}
                  points={levyChart.levy.points} trendPrefix={levyChart.levy.trendPrefix}
                  secondary={{ name: "Limit", points: levyChart.limit }} ratio={{ name: "Levy as % of limit", points: levyChart.ratio, fmt: "pct" }}
                  details={levyChart.details} help={SERIES_HELP["Property tax levy vs. levy limit"]} fmt="usd"
                  source={sourceLabel(levy!.points[0].source)} />
              )}
              {(deep ? lineKeys : lineKeys.slice(0, levyChart ? 3 : 4)).map((k) => {
                const c = chartPoints(k.points, real);
                return (
                  <LineChart key={k.name} title={k.title} subtitle={k.subtitle + (c.suffix ?? "")} zeroBased={k.zero}
                    points={c.points} compare={c.compare} compareName={c.compareName} trendPrefix={c.trendPrefix}
                    help={SERIES_HELP[k.title] ?? genericHelp(k.points[0].unit)}
                    fmt={fmtNameFor(k.points[0].unit)} source={sourceLabel(k.points[0].source)} />
                );
              })}
            </div>
          </Section>
          {drill && tree ? (
            <Section title="Where the money goes">
              <div className="rounded-lg border border-stone-200 bg-white p-4">
                <p className="mb-4 max-w-3xl text-sm text-stone-600">
                  The whole budget is 100 squares. Pick a slice to see what&apos;s inside it, and keep going: from a function like Education,
                  to the school budgets, to a school&apos;s account lines.
                </p>
                <WaffleDrill trees={trees} years={waffleYears} initialYear={waffleYears.includes(2026) ? 2026 : waffleYears[waffleYears.length - 1]}
                  requestedYears={[...requestedYears]} />
                <HowToRead help={DRILL_HELP} />
                <p className="mt-2"><SourceTag>Town budget documents; Northborough-Southborough school district budget books</SourceTag></p>
              </div>
              <details className="mt-3 max-w-3xl text-sm">
                <summary className="cursor-pointer text-stone-500">Show the top level as a list</summary>
                <div className="mt-2"><DrillDownChart drill={drill} help={DRILL_HELP} source="Town budget documents" /></div>
              </details>
            </Section>
          ) : breakdown && (
            <Section title={`Where the money goes, FY${breakdown.year}`}>
              <div className="max-w-3xl"><BarChart title={breakdown.title} subtitle="Share of the total for that year" items={breakdown.items} fmt={usd}
                help={DRILL_HELP} source={sourceLabel(breakdown.source)} /></div>
            </Section>
          )}
          {deep && others.length > 0 && (
            <Section title="All imported figures">
              <div className="grid gap-4 md:grid-cols-2">
                {others.slice(0, 24).map(([name, pts]) => {
                  const c = chartPoints(pts, real);
                  return (
                    <LineChart key={name} title={prettyMetric(name)} subtitle={c.suffix?.slice(3)} points={c.points} compare={c.compare}
                      compareName={c.compareName} trendPrefix={c.trendPrefix} help={genericHelp(pts[0].unit)}
                      fmt={fmtNameFor(pts[0].unit)} zeroBased={pts[0].unit === "usd"} source={sourceLabel(pts[0].source)} />
                  );
                })}
              </div>
            </Section>
          )}
        </>
      ) : (
        <Section title="Trends">
          <ImportHelp />
        </Section>
      )}

      <Suspense fallback={null}><EditorPlaced place="page:budget" /></Suspense>

      <Section id="meetings" title="Money discussed at recent meetings">
        <MoneyItems deep={deep} />
      </Section>

      <Section id="topics" title="Budget topics">
        <BudgetTopics />
      </Section>
    </div>
  );
}

function Tiles({ keySeries }: { keySeries: { title: string; points: FiscalPoint[] }[] }) {
  if (!keySeries.length) return null;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {keySeries.slice(0, 4).map((k, i) => {
        const last = k.points.at(-1)!, prev = k.points.at(-2)!;
        const f = fmtFor(last.unit);
        const ch = last.value - prev.value;
        // the same change once prices are taken out, when we have price data for both years
        const c1 = cpiForFY(last.fiscal_year), c0 = cpiForFY(prev.fiscal_year);
        const realCh = isMoney(last.unit) && c0 && c1 && prev.value ? (last.value / prev.value) / (c1 / c0) - 1 : null;
        const h = SERIES_HELP[k.title];
        return (
          <Stat key={k.title} label={`${k.title}, FY${last.fiscal_year}`} value={f(last.value)}
            helpAlign={i % 2 ? "right" : "left"}
            help={h && <><strong className="block text-stone-900">{k.title}</strong>{h.what}{h.good ? <span className="mt-1 block">{h.good}</span> : null}</>}
            note={<>
              {ch >= 0 ? "up" : "down"} {f(Math.abs(ch))} from FY{prev.fiscal_year}
              {realCh !== null && <> ({realCh >= 0 ? "+" : "−"}{Math.abs(realCh * 100).toFixed(1)}% after inflation)</>}
            </>} />
        );
      })}
    </div>
  );
}

/** The latest year of the first "by category" style report (metrics named report:category). */
function latestBreakdown(fiscal: Map<string, FiscalPoint[]>) {
  const groups = new Map<string, { cat: string; pts: FiscalPoint[] }[]>();
  for (const [name, pts] of fiscal) {
    const [report, cat] = name.split(":");
    // "town" is the town-departments subtotal in budget-by-function: skip it so nothing is counted twice.
    if (!cat || !/expend|spending|budget|by-function/.test(report) || /recap/.test(report) || pts[0].unit !== "usd"
        || /total/.test(cat) || cat === "town") continue;
    groups.set(report, [...(groups.get(report) ?? []), { cat, pts }]);
  }
  const [report, cats] = [...groups.entries()].find(([, c]) => c.length >= 3) ?? [];
  if (!report || !cats) return null;
  const year = Math.max(...cats.flatMap((c) => c.pts.map((p) => p.fiscal_year)));
  const items = cats.flatMap((c) => {
    const p = c.pts.find((x) => x.fiscal_year === year);
    return p && p.value > 0 ? [{ label: c.cat.replace(/-/g, " ").replace(/^\w/, (s) => s.toUpperCase()), value: p.value }] : [];
  });
  const source = cats[0].pts[0].source;
  return items.length >= 3 ? { report, year, title: prettyMetric(report), items, source } : null;
}


async function ImportHelp() {
  const [{ n }] = await q<{ n: number }>("SELECT count(*)::int AS n FROM fiscal_metrics WHERE town_slug=$1", [TOWN]);
  return (
    <Card className="text-sm text-stone-700">
      <p className="font-medium text-stone-900">No budget history imported yet{n ? " (only single-year figures so far)" : ""}.</p>
      <p className="mt-2">
        Trends come from the town&apos;s budget documents and the state&apos;s Municipal Databank. An admin can check for
        new documents and upload Databank reports on the{" "}
        <Link href="/admin/budget" className="text-[var(--brand)] hover:underline">Admin page</Link>.
      </p>
    </Card>
  );
}

async function MoneyItems({ deep }: { deep: boolean }) {
  const rows = await getMoneyItems(deep ? 180 : 60);
  if (!rows.length) return <Empty>No money items in summarized meetings yet. They appear as meetings get AI summaries.</Empty>;
  return <ul className="grid gap-3 md:grid-cols-2">{rows.slice(0, deep ? 30 : 8).map((r, i) => <MoneyRow key={i} r={r} />)}</ul>;
}

async function BudgetTopics() {
  const topics = (await getTopics()).filter((t) => /budget|override|tax|capital|exclusion|levy|fy\d\d|funding|grant/.test(t.topic_id));
  if (!topics.length) return <Empty>No budget topics yet.</Empty>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {topics.map((t) => (
        <li key={t.topic_id}>
          <Link href={`/topics/${t.topic_id}`} className="block rounded-lg border border-stone-200 bg-white p-4 hover:border-stone-300">
            <p className="font-medium">{t.title}</p>
            {t.what_it_is && <p className="mt-1 text-sm text-stone-600">{t.what_it_is}</p>}
            <p className="mt-1 text-xs text-stone-500">{t.meetings} meeting{t.meetings === 1 ? "" : "s"}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
