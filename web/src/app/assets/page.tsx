import Link from "next/link";
import { Suspense } from "react";
import { AssetList, type AssetRow, FactGroups } from "@/components/asset-list";
import { AssetMap } from "@/components/asset-map";
import { CopyText } from "@/components/copy-text";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { More } from "@/components/more";
import { OpenOnHash } from "@/components/open-on-hash";
import { SectionNav } from "@/components/section-nav";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TopicSteps } from "@/components/topic-steps";
import { Empty, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { inArea } from "@/lib/areas";
import { type AssetsData, getAssetMap, getAssets, getUnexplained } from "@/lib/assets";
import { acres, type Asset, type AssetKind, type Department, FILL, type Gap, KIND, KIND_ORDER, LAND_SECTIONS, type LandSection, MISSING_LABEL, num, shortDept, usd } from "@/lib/assets-shared";
import { getEditor } from "@/lib/auth";
import { bodyHref } from "@/lib/boards";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";
import { Bar, Chapter, millions, Panel } from "../schools/parts";
import { soonest, todayHere } from "../schools/shared";

export const metadata = { title: "Town assets" };

const SECTIONS = [
  { id: "now", label: "At a glance" }, { id: "list", label: "Find an item" }, { id: "buildings", label: "Buildings" }, { id: "land", label: "Land and parks" },
  { id: "vehicles", label: "Vehicles" }, { id: "missing", label: "What's missing" }, { id: "books", label: "The books" },
];
/** Pages that take one part of this further. A new one goes here and as `page` on its rows in assets.yaml. */
const DEEPER: { href: string; icon: IconName; label: string; note: string }[] = [
  { href: "/assets/golf", icon: "Flag", label: "Town golf course", note: "How it was bought, who runs it, what it brings in" },
  { href: "/assets/parks", icon: "Trees", label: "Parks, fields and trails", note: "What each place offers and what is changing" },
  { href: "/capital", icon: "Construction", label: "Capital plan", note: "What the town asked to buy, fix or replace" },
  { href: "/schools#buildings", icon: "School", label: "School buildings", note: "Neary, roofs and the ten-year plan" },
  { href: "/topics/water-system", icon: "Droplet", label: "Water system", note: "Tanks, mains and pump stations" },
];
const gapId = (d: Department, k: AssetKind) => `gap-${d.id}-${k}`;
const total = (list: Asset[], f: "sqft" | "acres" | "cost" | "assessed") => list.reduce((t, a) => t + (a[f] ?? 0), 0);
const median = (years: number[]) => [...years].sort((a, b) => a - b)[Math.floor(years.length / 2)];
const years = (list: Asset[]) => list.flatMap((a) => (a.year ? [a.year] : []));
const all = (kind: AssetKind, n: number, noun: string) => (
  <p className="mt-3 text-sm"><Link href={`/assets?kind=${kind}#list`} className="font-medium text-[var(--brand)] hover:underline">See all {n} {noun} in the list →</Link></p>
);

export default function AssetsPage() {
  return <Suspense fallback={<Loading />}><Assets /></Suspense>;
}

async function Assets() {
  const [view, editor, scores] = await Promise.all([getView(), getEditor(), getTopicScores()]);
  const research = view === "research", data = getAssets();
  const head = <FamilyHead family="money" at="/assets" className="pb-2" name="Town assets" line="The buildings, land, vehicles and equipment the town owns, where they are, and what isn't on record yet." />;
  if (!data) return <>{head}<Empty>The assets list has not been built yet. Run <code>python -m towndigest.assets</code> in the worker.</Empty></>;

  const depts = data.departments, map = getAssetMap(), unexplained = getUnexplained(), today = todayHere();
  const rows: AssetRow[] = depts.flatMap((d) => d.assets.map((a) => ({ ...a, dept: d.id, deptName: d.name, deptHref: bodyHref(d.slug) })));
  const of = (k: AssetKind) => rows.filter((a) => a.kind === k);
  const buildings = of("building"), land = of("land"), vehicles = of("vehicle"), equipment = of("equipment");
  const townLand = land.filter((a) => !a.owner && a.acres);

  // What's being decided about town property: only topics with a dated step ahead.
  const topics = scores.filter((t) => t.status !== "closed" && (inArea(t, "town-buildings") || inArea(t, "open-space")) && !/-(general|operations)$/.test(t.topic_id));
  const cards = await getTopicCards(topics);
  const deciding = soonest(topics.filter((t) => (cards.get(t.topic_id)?.next?.date ?? "") >= today).map((topic) => ({ topic })), cards, 2, today);
  const dated = years(vehicles);

  return (
    <div>
      <OpenOnHash />
      {head}
      <SectionNav items={SECTIONS} />
      <div className="space-y-12 pt-4">
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            <Stat icon="Building2" label="Buildings" value={buildings.length} href="#buildings" note={`${num(Math.round(total(buildings, "sqft") / 1000))},000 sq ft with a known size`} />
            <Stat icon="Trees" label="Land and parks" value={`${num(total(townLand, "acres"))} acres`} href="#land" note={`${townLand.length} places, forest to ball fields`} />
            <Stat icon="Truck" label="Vehicles" value={vehicles.length} href="#vehicles" note={`Half are ${median(dated)} or newer`} />
            <Stat icon="Hammer" label="Equipment" value={equipment.length} href="#vehicles" note="Loaders, plows, trailers" />
            <Stat icon="CircleDashed" label="Still missing" value={`${data.totals.gaps} gaps`} href="#missing" note={`and ${data.totals.details_needed} items short a detail`} />
          </StatStrip>
          <div className="grid items-stretch gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            {map && (
              <section aria-labelledby="where" data-tour="assets" className="rounded-2xl border border-stone-200 bg-white shadow-sm lg:col-span-7">
                <h2 id="where" className="flex items-center gap-2 border-b border-stone-100 px-4 py-2.5 font-display text-lg font-semibold text-[var(--brand-ink)]"><Icon name="MapPin" size={18} className="text-[var(--brand)]" />Where it is</h2>
                <AssetMap map={map} />
                {research && <p className="px-4 pb-3 text-xs text-stone-500">{map.source}</p>}
              </section>
            )}
            <div className="flex flex-col gap-4 lg:col-span-5">
              {deciding.length > 0 && <TopicSteps title="What's being decided" topics={deciding} cards={cards} empty="" stacked className="flex-1" all={{ href: "/topics?area=town-buildings", label: "All topics →" }} />}
              <section aria-labelledby="deeper" className="rounded-2xl border border-stone-200 bg-white shadow-sm">
                <h2 id="deeper" className="px-4 pt-3 text-sm font-semibold text-stone-900">Pages that go deeper</h2>
                <ul className="grid gap-x-3 px-2 pb-2 pt-1 sm:grid-cols-2">
                  {DEEPER.map((p) => (
                    <li key={p.href}><Link href={p.href} className="flex h-full items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-stone-50">
                      <Icon name={p.icon} size={16} className="mt-0.5 shrink-0 text-[var(--brand)]" />
                      <span className="min-w-0 text-sm font-medium text-[var(--brand)]">{p.label}<span className="block text-xs font-normal leading-snug text-stone-600">{p.note}</span></span>
                    </Link></li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        </div>

        <Chapter id="list" title="Find a building, park or truck" answer="Everything on record in one list. Search any word, pick a type, sort by a column, and open a name for its history, costs and plans.">
          <AssetList research={research} rows={research ? rows : rows.map((r) => ({ ...r, facts: r.facts?.map((f) => ({ ...f, cite: { href: "", label: "" } })) }))} />
        </Chapter>

        <Buildings list={buildings} />
        <Land list={land} townLand={townLand} facts={depts.find((d) => d.id === "parks")?.facts ?? []} unexplained={unexplained.length} research={research} />
        <Vehicles depts={depts} vehicles={vehicles} equipment={equipment} />
        <Missing depts={depts} rows={rows} unexplained={unexplained} needed={data.totals.details_needed} research={research} editor={!!editor} />
        {data.ledger && <Books ledger={data.ledger} research={research} />}
      </div>
      <SimpleFoot research={research} />
    </div>
  );
}

const ERAS: [string, number, number][] = [["Before 1920", 0, 1919], ["1920 to 1979", 1920, 1979], ["1980 to 1999", 1980, 1999], ["2000 and later", 2000, 9999]];

function Buildings({ list }: { list: AssetRow[] }) {
  const sized = list.filter((a) => a.sqft).sort((a, b) => b.sqft! - a.sqft!), schools = sized.filter((a) => a.dept === "schools");
  const aged = list.filter((a) => a.year).sort((a, b) => a.year! - b.year!), first = aged[0], last = aged.at(-1);
  const max = sized[0]?.sqft ?? 1, share = Math.round((total(schools, "sqft") / Math.max(total(sized, "sqft"), 1)) * 100);
  const bars = (items: AssetRow[]) => <div className="space-y-2">{items.map((a) => <Bar key={a.id} value={a.sqft!} max={max} note={`${num(a.sqft!)} sq ft`} label={<a href={`#${a.id}`} className="text-[var(--brand)] hover:underline">{a.name}</a>} />)}</div>;
  const eras = ERAS.map(([label, from, to]) => ({ label, items: aged.filter((a) => a.year! >= from && a.year! <= to) })).filter((e) => e.items.length);
  return (
    <Chapter id="buildings" title="What buildings does the town have?"
      answer={<>{list.length} are on record. The {schools.length} K-8 schools hold {share}% of the floor space.
        {first && last && <> The oldest is {first.name} ({first.year}) and the newest is the {last.name} ({last.year}).</>}</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon="Building2" title="By size" note={`The ${sized.length} with a known size`}>
          {bars(sized.slice(0, 8))}
          <More count={sized.length - 8} noun="buildings">{bars(sized.slice(8))}</More>
        </Panel>
        <Panel icon="History" title="By age" note="When each was built; most have been added to since">
          <dl className="space-y-3 text-sm">
            {eras.map((e) => (
              <div key={e.label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3">
                <dt className="text-stone-600">{e.label}<span className="block font-semibold tabular-nums text-stone-900">{e.items.length}</span></dt>
                <dd className="flex flex-wrap gap-1.5">{e.items.map((a) => (
                  <a key={a.id} href={`#${a.id}`} className="rounded-md border border-stone-200 px-2 py-0.5 text-[var(--brand)] hover:border-stone-300 hover:bg-stone-50">{a.name.replace(/\s*\(.*\)$/, "")} <span className="tabular-nums text-stone-500">{a.year}</span></a>
                ))}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
      {all("building", list.length, "buildings")}
    </Chapter>
  );
}

function Land({ list, townLand, facts, unexplained, research }: { list: AssetRow[]; townLand: AssetRow[]; facts: Department["facts"]; unexplained: number; research: boolean }) {
  const uses = (Object.keys(LAND_SECTIONS) as LandSection[]).map((s) => { const here = townLand.filter((a) => a.section === s); return { s, n: here.length, v: total(here, "acres") }; }).filter((x) => x.v).sort((a, b) => b.v - a.v);
  const sum = total(townLand, "acres"), top = uses[0], elsewhere = list.filter((a) => a.owner === "state");
  const other = Math.round(total(townLand.filter((a) => !a.section), "acres") * 100) / 100;
  const biggest = [...townLand].sort((a, b) => b.acres! - a.acres!).slice(0, 5);
  return (
    <Chapter id="land" title="What land and parks does it own?"
      answer={<>About {num(sum)} acres are on the list. {top && <>{LAND_SECTIONS[top.s].title} is the largest part, {Math.round((top.v / sum) * 100)}%.</>} School
        grounds count the whole campus, buildings and parking included.</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon="Trees" title="Acres by use">
          <div className="space-y-2">{uses.map((x) => <Bar key={x.s} value={x.v} max={top.v} note={`${num(x.v)} acres`} label={<>{LAND_SECTIONS[x.s].title}<span className="text-xs text-stone-500"> ({x.n})</span></>} />)}</div>
        </Panel>
        <Panel icon="MapPin" title="The largest places">
          <ol className="divide-y divide-stone-100 text-sm">
            {biggest.map((a) => <li key={a.id} className="flex items-baseline justify-between gap-3 py-1.5"><a href={`#${a.id}`} className="text-[var(--brand)] hover:underline">{a.name}</a><span className="shrink-0 tabular-nums text-stone-700">{acres(a.acres!)}</span></li>)}
          </ol>
          <p className="mt-2 text-sm text-stone-600">{other > 0 && <>The total also has {acres(other)} of cemetery land. </>}{elsewhere.length > 0 && <>Not counted: {elsewhere.length} places the town runs on state land, such as the {elsewhere[0].name}. </>}
            {unexplained > 0 && <><a href="#parcels" className="text-[var(--brand)] hover:underline">{unexplained} more town parcels</a> have no stated use here.</>}</p>
        </Panel>
      </div>
      {facts.length > 0 && <div className="mt-3"><Fold sub id="parks-money" title="Upkeep, fees and who else owns open space" gist={`${facts.length} notes`} open={research}><FactGroups facts={facts} research={research} /></Fold></div>}
      {all("land", list.length, "places")}
    </Chapter>
  );
}

const MODEL_YEARS: [string, number, number][] = [["2021 or newer", 2021, 9999], ["2016 to 2020", 2016, 2020], ["2011 to 2015", 2011, 2015], ["2006 to 2010", 2006, 2010], ["2005 or older", 0, 2005]];

function Vehicles({ depts, vehicles, equipment }: { depts: Department[]; vehicles: AssetRow[]; equipment: AssetRow[] }) {
  const both = [...vehicles, ...equipment], priced = both.filter((a) => a.cost), dated = years(vehicles);
  const groups = MODEL_YEARS.map(([label, from, to]) => { const n = (l: Asset[]) => years(l).filter((y) => y >= from && y <= to).length; return { label, v: n(vehicles), e: n(equipment) }; });
  const max = Math.max(...groups.map((g) => g.v + g.e)), old = dated.filter((y) => y <= 2010).length, noYear = both.filter((a) => !a.year).length;
  const by = depts.map((d) => ({ d, v: d.assets.filter((a) => a.kind === "vehicle"), e: d.assets.filter((a) => a.kind === "equipment") })).filter((x) => x.v.length + x.e.length).sort((a, b) => b.v.length + b.e.length - a.v.length - a.e.length);
  return (
    <Chapter id="vehicles" title="How old are the trucks and equipment?"
      answer={<>Half of the {dated.length} vehicles with a known year are {median(dated)} or newer; {old} are 2010 or older. The {priced.length} vehicles and machines on
        the town&apos;s insurance schedule cost {millions(total(priced, "cost"))} new. What it wants to replace next is in the <Link href="/capital" className="text-[var(--brand)] hover:underline">capital plan</Link>.</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon="CalendarDays" title="By model year" note={<span className="flex flex-wrap gap-x-4"><span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-sm bg-[var(--brand)]" />Vehicles</span><span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-sm bg-[var(--brand)]/35" />Equipment</span></span>}>
          <div className="space-y-2 text-sm">
            {groups.map((g) => (
              <div key={g.label} className="grid grid-cols-[6.5rem_minmax(0,1fr)_4rem] items-center gap-3">
                <span className="text-stone-700">{g.label}</span>
                <span aria-hidden className="flex h-3.5 overflow-hidden rounded-sm bg-stone-100"><span className="bg-[var(--brand)]" style={{ width: `${(g.v / max) * 100}%` }} /><span className="bg-[var(--brand)]/35" style={{ width: `${(g.e / max) * 100}%` }} /></span>
                <span className="text-right tabular-nums text-stone-800">{g.v}<span className="text-stone-500"> + {g.e}</span></span>
              </div>
            ))}
          </div>
          {noYear > 0 && <p className="mt-2 text-xs text-stone-500">{noYear} more have no year on record.</p>}
        </Panel>
        <Panel icon="Users" title="By department">
          <table className="w-full text-sm">
            <thead className="text-xs text-stone-500"><tr><th className="py-1 text-left font-medium">Department</th><th className="py-1 text-right font-medium">Vehicles</th><th className="py-1 pl-3 text-right font-medium">Equipment</th><th className="py-1 pl-3 text-right font-medium max-sm:hidden">Cost new</th></tr></thead>
            <tbody>
              {by.map(({ d, v, e }) => (
                <tr key={d.id} className="border-t border-stone-100">
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal"><Link href={`/assets?dept=${d.id}#list`} className="inline-flex items-start gap-1.5 text-[var(--brand)] hover:underline"><BodyIcon slug={d.slug} name={d.name} size={15} className="mt-0.5 shrink-0" />{shortDept(d.name)}</Link></th>
                  <td className="py-1.5 text-right tabular-nums">{v.length || "—"}</td><td className="py-1.5 text-right tabular-nums">{e.length || "—"}</td>
                  <td className="py-1.5 text-right tabular-nums text-stone-600 max-sm:hidden">{total([...v, ...e], "cost") ? usd(total([...v, ...e], "cost")) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500">The schedule doesn&apos;t set the Water Department&apos;s trucks apart, so a few may be counted under both Public Works and Water.</p>
        </Panel>
      </div>
      {all("vehicle", vehicles.length, "vehicles")}
    </Chapter>
  );
}

/** The placeholder: what is missing, what we do know, and how it gets filled. Dashed = not on record. */
function GapCard({ d, g, research }: { d: Department; g: Gap; research: boolean }) {
  return (
    <div id={gapId(d, g.kind)} className="scroll-mt-32 rounded-lg border border-dashed border-stone-400 bg-white px-4 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-2"><StatusPill kind="open">{g.state === "empty" ? "Not listed yet" : "More to add"}</StatusPill><span className="text-xs text-stone-500">{shortDept(d.name)}, {KIND[g.kind].plural.toLowerCase()}</span></p>
      <h3 className="mt-1.5 font-medium text-stone-900">{g.what ?? `${KIND[g.kind].plural} for ${shortDept(d.name)}`}</h3>
      {g.known.length > 0 && (
        <details className="mt-1" open={research}>
          <summary className="cursor-pointer text-[var(--brand)]">What we do know</summary>
          <ul className="mt-1 space-y-1 text-stone-700">
            {g.known.map((k, i) => <li key={i}>{k.text}{research && <span className="text-xs"> (<Link href={k.cite.href} className="text-[var(--brand)] hover:underline">{k.cite.label}</Link>)</span>}</li>)}
          </ul>
        </details>
      )}
      <p className="mt-1.5 text-stone-600"><span className="font-medium text-stone-700">Where to look:</span> {g.fill.map((f) => FILL[f].label).join("; ")}</p>
    </div>
  );
}

function Missing({ depts, rows, unexplained, needed, research, editor }: { depts: Department[]; rows: AssetRow[]; unexplained: ReturnType<typeof getUnexplained>; needed: number; research: boolean; editor: boolean }) {
  const gaps = depts.flatMap((d) => d.gaps.map((g) => ({ d, g }))).sort((a, b) => Number(a.g.state === "partial") - Number(b.g.state === "partial"));
  const short = rows.filter((r) => r.missing.length), cut = research ? gaps.length : 4;
  const cardsOf = (list: typeof gaps) => <div className="grid items-start gap-3 md:grid-cols-2">{list.map(({ d, g }) => <GapCard key={gapId(d, g.kind)} d={d} g={g} research={research} />)}</div>;
  return (
    <Chapter id="missing" title="What's missing from this page?"
      answer={<>The town publishes no single list of what it owns, so this one is pieced together. {gaps.length} lists are missing or partial, <Link href="/assets?missing=1#list" className="text-[var(--brand)] hover:underline">{needed} listed items</Link> lack
        a year, size or address, and {unexplained.length} town-owned parcels have no stated use here.</>}>
      <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
        <table className="w-full text-sm">
          <caption className="px-4 pt-3 text-left text-xs text-stone-500">Items on record by department. A dashed ring marks a list that is missing or incomplete.</caption>
          <thead className="text-xs text-stone-500">
            <tr><th className="px-4 py-2 text-left font-medium max-sm:px-3">Department</th>{KIND_ORDER.map((k) => <th key={k} className="px-2 py-2 text-center font-medium max-sm:px-0.5 max-sm:text-[11px]"><span className="inline-flex items-center gap-1 max-sm:flex-col"><Icon name={KIND[k].icon} size={14} />{k === "land" ? "Land" : KIND[k].plural}</span></th>)}</tr>
          </thead>
          <tbody>
            {depts.map((d) => (
              <tr key={d.id} className="border-t border-stone-100">
                <th scope="row" className="px-4 py-1.5 text-left font-normal max-sm:px-3 max-sm:pr-1"><span className="inline-flex items-start gap-1.5"><BodyIcon slug={d.slug} name={d.name} size={15} className="mt-0.5 shrink-0 text-[var(--brand)]" />{shortDept(d.name)}</span></th>
                {KIND_ORDER.map((k) => {
                  const n = d.assets.filter((a) => a.kind === k).length, gap = d.gaps.find((g) => g.kind === k);
                  return (
                    <td key={k} className="whitespace-nowrap px-2 py-1.5 text-center tabular-nums max-sm:px-0.5">
                      {n > 0 && <Link href={`/assets?kind=${k}&dept=${d.id}#list`} className="text-[var(--brand)] hover:underline" aria-label={`${n} ${KIND[k].plural.toLowerCase()}, ${shortDept(d.name)}`}>{n}</Link>}
                      {gap && <a href={`#${gapId(d, k)}`} aria-label={`${n ? "Incomplete" : "Missing"}: ${gap.what ?? KIND[k].plural}`} className="ml-1 inline-flex items-center gap-1 align-middle text-xs text-stone-600 hover:underline"><Icon name="CircleDashed" size={14} />{n ? "" : <span className="max-sm:sr-only">missing</span>}</a>}
                      {!n && !gap && <span className="text-stone-300">—</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4">{cardsOf(gaps.slice(0, cut))}<More count={gaps.length - cut} noun="gaps">{cardsOf(gaps.slice(cut))}</More></div>
      {unexplained.length > 0 && (
        <div className="mt-3"><Fold sub id="parcels" title="Town-owned parcels with no stated use here" gist={`${unexplained.length} parcels, ${acres(unexplained.reduce((t, p) => t + p.acres, 0))}`} open={research}>
          <p className="mb-2 max-w-3xl text-sm text-stone-600">The assessor lists the town as the owner. Some may be cemetery, well or tank sites, or strips left over from roads; the records read so far don&apos;t say which.</p>
          <ul className="grid gap-x-8 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {unexplained.map((p) => <li key={p.id} className="flex items-baseline justify-between gap-3 border-b border-stone-100 py-1.5"><span>{p.address}{research && <span className="block text-xs text-stone-500">Parcel {p.id}</span>}</span><span className="shrink-0 tabular-nums text-stone-600">{acres(p.acres)}</span></li>)}
          </ul>
        </Fold></div>
      )}
      {editor && <EditorList short={short} unexplained={unexplained} />}
    </Chapter>
  );
}

/** Signed-in editors only: every blank to fill, and where it goes. */
function EditorList({ short, unexplained }: { short: AssetRow[]; unexplained: ReturnType<typeof getUnexplained> }) {
  const need = (r: AssetRow) => r.missing.map((m) => MISSING_LABEL[m].toLowerCase()).join(", ");
  const text = [...short.map((r) => `${shortDept(r.deptName)}: ${r.name} (${need(r)})`), ...unexplained.map((p) => `Parcel ${p.id}, ${p.address}, ${acres(p.acres)} (what it is for)`)].join("\n");
  return (
    <section aria-labelledby="fill" className="mt-6 rounded-2xl border border-dashed border-stone-400 bg-white p-4">
      <h3 id="fill" className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="PencilLine" size={16} className="text-[var(--brand)]" />For editors: blanks to fill</h3>
      <p className="mt-1 max-w-3xl text-sm text-stone-600">Each goes in <code>towns/southborough-ma/assets.yaml</code> with a source, then <code>python -m towndigest.assets</code>. A parcel is explained once an entry carries its number in <code>parcel</code>.</p>
      <ul className="my-3 grid gap-x-8 text-sm sm:grid-cols-2">
        {short.map((r) => <li key={r.id} className="flex items-baseline justify-between gap-3 border-b border-stone-100 py-1.5"><span><a href={`#${r.id}`} className="text-[var(--brand)] hover:underline">{r.name}</a> <span className="text-xs text-stone-500">{shortDept(r.deptName)}</span></span><span className="shrink-0 text-stone-600">{need(r)}</span></li>)}
      </ul>
      <CopyText text={text} label="Copy as a checklist" />
    </section>
  );
}

function Books({ ledger, research }: { ledger: NonNullable<AssetsData["ledger"]>; research: boolean }) {
  const net = ledger.lines.find((l) => /after depreciation/i.test(l.label)), parts = ledger.lines.filter((l) => l !== net), max = Math.max(...parts.map((l) => l.amount));
  return (
    <Chapter id="books" title="What do the audited books say it's worth?"
      answer={<>{net && <>The town&apos;s audited statements carry its property at {millions(net.amount)} after depreciation. </>}The books give totals only, not a list, and use what things cost when bought, not what they would sell for today.</>}>
      <Panel icon="Banknote" title="What it paid, before depreciation">
        <div className="space-y-2">{parts.map((l) => <Bar key={l.label} label={l.label} value={l.amount} max={max} note={millions(l.amount)} />)}</div>
        {research && <p className="mt-3 text-xs text-stone-500">{ledger.note} <Link href={ledger.cite.href} className="text-[var(--brand)] hover:underline">{ledger.cite.label}</Link></p>}
      </Panel>
    </Chapter>
  );
}
