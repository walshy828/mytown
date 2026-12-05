import Link from "next/link";
import { Suspense } from "react";
import { MoneyRow } from "@/components/blocks";
import { BarChart, LineChart, type Fmt } from "@/components/charts";
import { ViewToggle } from "@/components/nav";
import { Card, Empty, Loading, PageHeader, Section, Stat, usd } from "@/components/ui";
import { getFiscalMetrics, getMoneyItems, getTopics, type FiscalPoint } from "@/lib/dashboard";
import { q, TOWN } from "@/lib/db";
import { getView } from "@/lib/view";

export const metadata = { title: "Budget & taxes" };

export default function BudgetPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Budget />
    </Suspense>
  );
}

const fmtFor = (unit: string): Fmt =>
  unit === "usd_per_1000" ? (n) => `$${n.toFixed(2)}` : unit === "pct" ? (n) => `${n.toFixed(1)}%` : unit === "count" ? (n) => n.toLocaleString("en-US") : usd;

const prettyMetric = (m: string) =>
  m.split(":").map((p) => p.replace(/-/g, " ")).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" — ");

/** Well-known series, matched by name. Patterns are tried in order: state Databank exports first, then the
 * town's own budget documents (budget-recap / tax-history), so either source lights them up. */
const KEY_SERIES: { match: RegExp[]; title: string; subtitle: string; zero?: boolean }[] = [
  { match: [/tax-rate.*:residential$/, /^tax-history:tax-rate$/, /^budget-recap:tax-rate$/], title: "Residential tax rate", subtitle: "Dollars of tax per $1,000 of assessed home value" },
  { match: [/^levy-limit:levy-limit$/, /^budget-recap:total-levy-limit$/, /^levy-limit:/], title: "Levy limit", subtitle: "The most the town may raise from property taxes under Proposition 2½", zero: true },
  { match: [/(^|:)(total-)?(tax-)?levy$/], title: "Property tax levy", subtitle: "Total raised from property taxes", zero: true },
  { match: [/^average-single-family-tax-bill/, /^tax-history:average-single-family-bill$/, /avg.*tax-bill/], title: "Average single-family tax bill", subtitle: "Typical yearly bill", zero: true },
  // Databank only: the town recap's "certified free cash" line is the part spent in the budget, not the total certified.
  { match: [/^free-cash/], title: "Free cash", subtitle: "Certified leftover money from the prior year", zero: true },
  { match: [/^budget-by-function:grand-total$/], title: "Operating budget", subtitle: "Total voted at Town Meeting (town departments, schools, benefits, debt)", zero: true },
  { match: [/new-growth/], title: "New growth", subtitle: "Extra levy capacity from new construction", zero: true },
  { match: [/excess-levy/, /^budget-recap:levy-balance$/], title: "Excess levy capacity", subtitle: "Room left under the levy limit", zero: true },
];

const sourceLabel = (source: string) =>
  source.startsWith("dls_databank:") ? "Massachusetts DLS Municipal Databank" : source.startsWith("town_budget") ? "Town budget documents" : source;

async function Budget() {
  const view = await getView();
  const deep = view === "deep";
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
  const others = series.filter(([name]) => !used.has(name));
  const breakdown = latestBreakdown(fiscal);

  return (
    <div className="space-y-10">
      <PageHeader title="Budget & taxes"
        intro="Where the money comes from, where it goes, and what could change your tax bill.">
        <ViewToggle view={view} />
      </PageHeader>

      <Card className="text-sm leading-relaxed text-stone-700">
        <p>
          Southborough pays for schools, public safety, roads and other services mostly with <strong>property taxes</strong>.
          State law (<Link href="/learn/prop-2-5" className="text-[var(--brand)] hover:underline">Proposition 2½</Link>) limits
          how much the property tax total can grow each year: 2.5% plus new construction. To go higher, voters must approve
          an <strong>override</strong> or a <strong>debt exclusion</strong> at the ballot box.
          The budget is proposed in the winter and voted at <Link href="/learn/town-meeting" className="text-[var(--brand)] hover:underline">Town Meeting</Link> in the spring.
        </p>
        <p className="mt-2"><Link href="/learn/budget-cycle" className="text-[var(--brand)] hover:underline">How the budget year works →</Link></p>
      </Card>

      {key.length > 0 || breakdown ? (
        <>
          <Tiles keySeries={key} />
          <Section title="Trends">
            <div className="grid gap-4 md:grid-cols-2">
              {(deep ? key : key.slice(0, 4)).map((k) => (
                <LineChart key={k.name} title={k.title} subtitle={k.subtitle} zeroBased={k.zero}
                  points={k.points.map((p) => ({ label: `FY${String(p.fiscal_year).slice(2)}`, value: p.value }))}
                  fmt={fmtFor(k.points[0].unit)} source={sourceLabel(k.points[0].source)} />
              ))}
            </div>
          </Section>
          {breakdown && (
            <Section title={`Where the money goes, FY${breakdown.year}`}>
              <div className="max-w-3xl"><BarChart title={breakdown.title} subtitle="Share of the total for that year" items={breakdown.items} fmt={usd}
                source={sourceLabel(breakdown.source)} /></div>
            </Section>
          )}
          {deep && others.length > 0 && (
            <Section title="All imported figures">
              <div className="grid gap-4 md:grid-cols-2">
                {others.slice(0, 24).map(([name, pts]) => (
                  <LineChart key={name} title={prettyMetric(name)}
                    points={pts.map((p) => ({ label: `FY${String(p.fiscal_year).slice(2)}`, value: p.value }))}
                    fmt={fmtFor(pts[0].unit)} zeroBased={pts[0].unit === "usd"} source={sourceLabel(pts[0].source)} />
                ))}
              </div>
            </Section>
          )}
        </>
      ) : (
        <Section title="Trends">
          <ImportHelp />
        </Section>
      )}

      <Section title="Money discussed at recent meetings">
        <MoneyItems deep={deep} />
      </Section>

      <Section title="Budget topics">
        <BudgetTopics />
      </Section>
    </div>
  );
}

function Tiles({ keySeries }: { keySeries: { title: string; points: FiscalPoint[] }[] }) {
  if (!keySeries.length) return null;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {keySeries.slice(0, 4).map((k) => {
        const last = k.points.at(-1)!, prev = k.points.at(-2)!;
        const f = fmtFor(last.unit);
        const ch = last.value - prev.value;
        return (
          <Stat key={k.title} label={`${k.title}, FY${last.fiscal_year}`} value={f(last.value)}
            note={`${ch >= 0 ? "up" : "down"} ${f(Math.abs(ch))} from FY${prev.fiscal_year}`} />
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
        <Link href="/admin#budget-data" className="text-[var(--brand)] hover:underline">Admin page</Link>.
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
