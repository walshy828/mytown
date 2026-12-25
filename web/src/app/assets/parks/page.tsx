import Link from "next/link";
import { Suspense } from "react";
import { FactGroups } from "@/components/asset-list";
import { FamilyHead } from "@/components/family-tabs";
import { More } from "@/components/more";
import { OpenOnHash } from "@/components/open-on-hash";
import { ParkList, ParkMap, ParkPicks, type Place } from "@/components/park-finder";
import { SectionNav } from "@/components/section-nav";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TopicSteps } from "@/components/topic-steps";
import { Empty, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { BodyName, StatusPill } from "@/components/visual";
import { getAssets, getParkMap, getStreetPoints } from "@/lib/assets";
import { acres, type Fact, num, type Offer } from "@/lib/assets-shared";
import { bodyHref, getBoardDefsLive } from "@/lib/boards";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { getView } from "@/lib/view";
import { Chapter, Panel } from "../../schools/parts";
import { soonest, todayHere } from "../../schools/shared";

export const metadata = { title: "Parks, fields and trails" };

const SECTIONS = [
  { id: "now", label: "At a glance" }, { id: "places", label: "Find a place" }, { id: "changing", label: "What's changing" },
  { id: "care", label: "Who looks after them" }, { id: "missing", label: "What's missing" },
];
const PLAY: Offer[] = ["field", "diamond", "tennis", "pickleball", "basketball", "track"];
/** The boards whose own charge covers this land, most visited first. */
const BODIES = ["recreation-commission", "conservation", "trails-committee", "stewardship-committee"];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DATED = new RegExp(`\\b(${MONTHS.join("|")}) (20\\d\\d)\\b`);
/** The latest month a line names, as "2026-12"; null when it names none. */
const monthOf = (text: string) => { const m = text.match(DATED); return m && `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}`; };
const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1].slice(0, 3)} ${m.slice(0, 4)}`;

export default function ParksPage() {
  return <Suspense fallback={<Loading />}><Parks /></Suspense>;
}

async function Parks() {
  const [view, scores, boards] = await Promise.all([getView(), getTopicScores(), getBoardDefsLive()]);
  const research = view === "research", data = getAssets(), map = getParkMap(), streets = getStreetPoints(), today = todayHere();
  const head = <FamilyHead family="money" at="/assets" className="pb-2" name="Parks, fields and trails" line="Where to play, walk and picnic in town, and what is changing there." />;
  const dept = data?.departments.find((d) => d.id === "parks");
  if (!data || !dept || !map || !streets) return <>{head}<Empty>The parks list has not been built yet. Run <code>python -m towndigest.assets</code> in the worker.</Empty></>;

  const strip = (f: Fact): Fact => (research ? f : { ...f, cite: { href: "", label: "" } });
  const land = data.departments.flatMap((d) => d.assets).filter((a): a is Place => !!a.section);
  const places = land.map((a) => ({ ...a, facts: a.facts?.map(strip) }));
  const has = (...o: Offer[]) => land.filter((p) => p.access !== "closed" && o.some((x) => p.offers?.includes(x)));
  const conservation = land.filter((p) => p.section === "conservation"), noUse = land.filter((p) => /no stated use/i.test(p.what ?? ""));
  const sum = (l: Place[]) => l.reduce((t, p) => t + (p.acres ?? 0), 0);

  // The topics the places themselves point to, those with a step ahead first.
  const ids = new Set(land.flatMap((p) => p.page?.href.match(/^\/topics\/(.+)$/)?.[1] ?? []));
  const topics = scores.filter((t) => t.status !== "closed" && ids.has(t.topic_id)), cards = await getTopicCards(topics);
  const deciding = soonest(topics.map((topic) => ({ topic })), cards, 2, today);

  const since = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}`;
  const news = [...land.flatMap((p) => (p.facts ?? []).map((f) => ({ f, p: p as Place | null }))), ...dept.facts.map((f) => ({ f, p: null }))]
    .flatMap((x) => { const m = monthOf(x.f.text); return m && m >= since ? [{ ...x, m }] : []; }).sort((a, b) => b.m.localeCompare(a.m));

  return (
    <div>
      <OpenOnHash />
      {head}
      <SectionNav items={SECTIONS} />
      <div className="space-y-12 pt-4">
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            <Stat icon="ToyBrick" label="Playgrounds" value={has("playground").length} href="#use-parks" note="In parks and at schools" />
            <Stat icon="Goal" label="Fields and courts" value={`${has(...PLAY).length} places`} href="#use-fields" note="Many have several" />
            <Stat icon="Footprints" label="Walking trails" value={`${has("walk").length} places`} href="#use-trails" note="Woods, meadows, reservoirs" />
            <Stat icon="Trees" label="Conservation land" value={`${num(sum(conservation))} acres`} href="#use-conservation" note="Including the Town Forest" />
            <Stat icon="CircleDashed" label="Use not on record" value={`${noUse.length} places`} href="#missing" note={`${num(sum(noUse))} acres of vacant town land`} />
          </StatStrip>
          <div className="grid items-stretch gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            <section aria-labelledby="where" className="rounded-2xl border border-stone-200 bg-white shadow-sm lg:col-span-7">
              <ParkMap map={map} places={places} streets={streets.streets} />
              {research && <p className="px-4 pb-3 text-xs text-stone-500">{map.source}</p>}
            </section>
            <div className="flex flex-col gap-4 lg:col-span-5">
              <section aria-labelledby="do" className="rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
                <h2 id="do" className="mb-2 font-display text-lg font-semibold text-[var(--brand-ink)]">What do you want to do?</h2>
                <ParkPicks places={places} />
              </section>
              {deciding.length > 0 && <TopicSteps title="What's being decided" topics={deciding} cards={cards} empty="" stacked className="flex-1" all={{ href: "/topics?area=open-space", label: "All topics →" }} />}
            </div>
          </div>
        </div>

        <Chapter id="places" title="Where can I go?" answer="Pick what you want to do, a street to measure from, or both. Open a place for its history, rules and costs.">
          <ParkList places={places} map={map} streets={streets.streets} perMile={streets.perMile} research={research} />
        </Chapter>

        <Changing news={news.map((x) => ({ ...x, f: strip(x.f) }))} research={research} />

        <Chapter id="care" title="Who looks after them, and what does it cost?" answer="Recreation, conservation and trails each have their own board, and Public Works does the grounds. The budget gives upkeep for the whole town, not park by park.">
          <div className="space-y-4">
            <Panel icon="Users" title="The boards">
              <ul className="grid gap-x-8 gap-y-3 text-sm md:grid-cols-2">
                {BODIES.flatMap((s) => { const b = boards.find((x) => x.slug === s); return b ? [b] : []; }).map((b) => (
                  <li key={b.slug} ><BodyName slug={b.slug} name={b.name} href={bodyHref(b.slug) ?? undefined} className="font-medium" />
                    {b.charter?.charge && <span className="mt-0.5 block text-stone-600">{b.charter.charge}</span>}</li>
                ))}
              </ul>
            </Panel>
            <Panel icon="Banknote" title="Money and rules for all of them"><FactGroups facts={dept.facts.map(strip)} research={research} /></Panel>
          </div>
          <p className="mt-3 text-sm"><Link href="/assets/golf" className="font-medium text-[var(--brand)] hover:underline">The golf course has its own page →</Link></p>
        </Chapter>

        <Missing land={land} noUse={noUse} onMap={new Set(map.places.flatMap((p) => p.assets.map((a) => a.id)))} />
      </div>
      <SimpleFoot research={research} />
    </div>
  );
}

function Changing({ news, research }: { news: { f: Fact; p: Place | null; m: string }[]; research: boolean }) {
  const first = research ? news.length : 6;
  const list = (items: typeof news) => (
    <ol className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white">
      {items.map(({ f, p, m }, i) => (
        <li key={i} className="grid gap-x-4 px-4 py-2.5 text-sm sm:grid-cols-[5rem_minmax(0,1fr)]">
          <span className="tabular-nums text-stone-500">{monthName(m)}</span>
          <span className="text-stone-700">{p ? <a href={`#${p.id}`} className="font-medium text-[var(--brand)] hover:underline">{p.name}</a> : <span className="font-medium text-stone-900">All of them</span>}
            <span className="block">{f.text}{research && f.cite.href && <> <a href={f.cite.href} className="text-xs text-[var(--brand)] hover:underline">{f.cite.label}</a></>}</span></span>
        </li>
      ))}
    </ol>
  );
  return (
    <Chapter id="changing" title="What's changing?" answer={news.length ? `${news.length} things on record from the past year, newest first.` : "Nothing dated in the past year is on record."}>
      {news.length > 0 && <>{list(news.slice(0, first))}<More count={news.length - first} noun="changes">{list(news.slice(first))}</More></>}
    </Chapter>
  );
}

/** Dashed = not on record. Worked out from the rows, so it shrinks as blanks are filled. */
function Missing({ land, noUse, onMap }: { land: Place[]; noUse: Place[]; onMap: Set<string> }) {
  const noSize = land.filter((p) => p.missing.includes("acres")), offMap = land.filter((p) => !onMap.has(p.id));
  const whose = land.filter((p) => p.owner === "unconfirmed");
  const names = (l: Place[]) => l.map((p, i) => <span key={p.id}>{i > 0 && ", "}<a href={`#${p.id}`} className="text-[var(--brand)] hover:underline">{p.name}</a></span>);
  const gaps: { title: string; body: React.ReactNode }[] = [
    ...(noUse.length ? [{ title: `What ${noUse.length} pieces of vacant town land are for`, body: <>{acres(Math.round(noUse.reduce((t, p) => t + (p.acres ?? 0), 0) * 100) / 100)} in all, <a href="#use-open" className="text-[var(--brand)] hover:underline">listed here</a>. The assessor shows the town as owner and no stated use was found.</> }] : []),
    { title: "Opening hours, and access since 2021", body: "Parking and wheelchair access at the fields and playgrounds are from the town's 2021 accessibility plan; what has been fixed since isn't listed. Hours are on record for only a few places." },
    { title: "Upkeep by park", body: "The town budget gives grounds upkeep as one total." },
    { title: "Newer details for the conservation land", body: "Most of what is known comes from the town's 2019 open space plan." },
    ...(whose.length ? [{ title: "Who owns it", body: <>No record found confirms the owner of {names(whose)}. It is not counted as town land.</> }] : []),
    ...(offMap.length ? [{ title: `${offMap.length} places not on the map`, body: <>No town parcel is matched to them, or the land is the state&apos;s: {names(offMap)}.</> }] : []),
    ...(noSize.length ? [{ title: "Size", body: <>Not found for {names(noSize)}.</> }] : []),
  ];
  return (
    <Chapter id="missing" title="What's missing from this page?" answer="These would make the page more useful. Anyone with a source can help fill them.">
      <div className="grid items-start gap-3 md:grid-cols-2">
        {gaps.map((g) => (
          <div key={g.title} className="rounded-lg border border-dashed border-stone-400 bg-white px-4 py-3 text-sm">
            <StatusPill kind="open">Not on record</StatusPill><h3 className="mt-1.5 font-medium text-stone-900">{g.title}</h3><p className="mt-0.5 text-stone-600">{g.body}</p>
          </div>
        ))}
      </div>
    </Chapter>
  );
}
