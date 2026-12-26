import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Fold } from "@/components/fold";
import { OpenOnHash } from "@/components/open-on-hash";
import { SectionNav } from "@/components/section-nav";
import { Stat, StatStrip } from "@/components/stat-strip";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { Icon } from "@/components/visual";
import { type Cite, getTownHistory, type HistoryEvent, THEME, type TownHistory } from "@/lib/town-history";
import { getView } from "@/lib/view";

export const metadata = { title: "Town history" };

const SECTIONS = [
  { id: "turning", label: "Turning points" }, { id: "timeline", label: "Full timeline" }, { id: "families", label: "Families" },
  { id: "places", label: "Still standing" }, { id: "people", label: "Population" }, { id: "300", label: "The 300th" }, { id: "open", label: "What's unsettled" },
];
const card = "rounded-2xl border border-stone-200 bg-white shadow-sm";
const link = "text-[var(--brand)] hover:underline";
const h2 = "font-display text-xl font-semibold text-[var(--brand-ink)]";

/** A source link, in Research only (docs/visual-language.md §9). */
function Src({ c, also, show }: { c: Cite; also?: Cite; show: boolean }) {
  if (!show) return null;
  return <span className="mt-0.5 block text-xs text-stone-500">
    {[c, ...(also ? [also] : [])].map((x, i) => <span key={x.href + i}>{i > 0 && " · "}<a href={x.href} className="underline decoration-stone-300 hover:text-stone-700">{x.label}</a></span>)}
  </span>;
}

export default function HistoryPage() {
  return <Suspense fallback={<Loading />}><History /></Suspense>;
}

async function History() {
  await connection();   // the countdown is read per request
  const h = getTownHistory(), view = await getView(), research = view === "research";
  if (!h) return <Empty>The history page has not been built yet. Run <code>python -m towndigest.town_history</code> in the worker.</Empty>;

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const founded = Number(h.incorporated.slice(0, 4)), birthday = `${founded + 300}${h.incorporated.slice(4)}`;
  const days = Math.round((Date.parse(birthday) - Date.parse(today)) / 864e5);
  const [first, last] = [h.population.counts[0], h.population.counts.at(-1)!];

  return (
    <div>
      <OpenOnHash />
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-2">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">History of Southborough</h1>
        <p className="text-sm text-stone-600">From Nipmuc land to the town&apos;s 300th year.</p>
      </div>
      <SectionNav items={SECTIONS} />
      <div className="space-y-12 pt-4">
        <StatStrip>
          <Stat icon="Landmark" label="Became a town" value={founded} href="#turning" note={`${fmtDate(h.incorporated, { month: "long", day: "numeric" })}, split from Marlborough`} />
          <Stat icon="PartyPopper" label="Turns 300" value={fmtDate(birthday, { month: "short", year: "numeric" })} href="#300" note={days > 0 ? `${days} days from today` : "The anniversary has arrived"} />
          <Stat icon="Users" label={`Residents, ${last[0]}`} value={last[1].toLocaleString("en-US")} href="#people" note={`${first[1].toLocaleString("en-US")} in ${first[0]}`} />
          <Stat icon="Droplets" label="Lost to the reservoir" value="23%" href="#turning" note="Of the town's land, in the 1890s" />
        </StatStrip>

        <Turning events={h.events.filter((e) => e.big)} research={research} />
        <Timeline h={h} research={research} />
        <Families h={h} research={research} />
        <Places h={h} research={research} />
        <People h={h} research={research} />
        <Anniversary h={h} research={research} />
        <Unsettled h={h} research={research} />
      </div>
      <p className="mt-6 text-xs text-stone-500">
        Put together as of {fmtDate(h.as_of, { month: "long", day: "numeric", year: "numeric" })}, mostly from the <a href={h.narrative.href} className={link}>{h.narrative.label}</a>,
        written for the town by two preservation consultants. This site is not the town&apos;s.
      </p>
      <SimpleFoot research={research} />
    </div>
  );
}

function Row({ e, research }: { e: HistoryEvent; research: boolean }) {
  const t = THEME[e.theme];
  return (
    <li className="grid gap-x-4 gap-y-0.5 py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
      <span className="font-display text-base font-semibold tabular-nums text-[var(--brand-ink)]">{e.when ?? e.year}</span>
      <div className="min-w-0">
        <p className="flex items-start gap-1.5 font-semibold text-stone-900">
          <Icon name={t.icon} size={15} className="mt-1 shrink-0 text-[var(--brand)]" />
          <span>{e.title} <span className="text-xs font-normal text-stone-500">· {t.label}</span></span>
        </p>
        <p className="text-sm leading-relaxed text-stone-700">{e.text}</p>
        <Src c={e.cite} also={e.also} show={research} />
      </div>
    </li>
  );
}

function Turning({ events, research }: { events: HistoryEvent[]; research: boolean }) {
  return (
    <section id="turning" className="scroll-mt-28">
      <h2 className={h2}>Turning points</h2>
      <ol className={`mt-3 divide-y divide-stone-100 px-4 ${card}`}>{events.map((e) => <Row key={e.year + e.title} e={e} research={research} />)}</ol>
    </section>
  );
}

function Timeline({ h, research }: { h: TownHistory; research: boolean }) {
  return (
    <section id="timeline" className="scroll-mt-28">
      <h2 className={h2}>The full timeline</h2>
      <p className="mt-1 text-sm text-stone-600">{h.events.length} events in {h.eras.length} chapters. Open one to read it.</p>
      <div className="mt-2 border-t border-stone-200">
        {h.eras.map((era) => {
          const rows = h.events.filter((e) => e.year >= era.from && e.year <= era.to);
          const span = era.from < 1600 ? `Before ${era.to + 1}` : era.to >= 2030 ? `${era.from} to now` : `${era.from} to ${era.to}`;
          return (
            <Fold key={era.id} id={`era-${era.id}`} sub title={era.title} open={research} gist={`${span} · ${rows.length} events`}>
              <p className="text-sm text-stone-600">{era.line}</p>
              <ol className="divide-y divide-stone-100">{rows.map((e) => <Row key={e.year + e.title} e={e} research={research} />)}</ol>
            </Fold>
          );
        })}
      </div>
    </section>
  );
}

function Families({ h, research }: { h: TownHistory; research: boolean }) {
  return (
    <section id="families" className="scroll-mt-28">
      <h2 className={h2}>Early and influential families</h2>
      <p className="mt-1 text-sm text-stone-600">Who settled, built and gave. This is what the sources record, not every family that mattered.</p>
      <div className="mt-3 grid items-start gap-4 lg:grid-cols-2">
        {h.families.map((f) => (
          <article key={f.id} id={`family-${f.id}`} className={`scroll-mt-28 p-4 ${card}`}>
            <h3 className="flex items-center gap-1.5 text-base font-semibold text-stone-900"><Icon name="Users" size={16} className="text-[var(--brand)]" />{f.name}</h3>
            <p className="text-sm font-medium text-stone-700">{f.line}</p>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">{f.about}</p>
            <ul className="mt-2 divide-y divide-stone-100 border-t border-stone-100">
              {f.items.map((x) => (
                <li key={x.text} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 py-2 text-sm">
                  <span className="font-semibold tabular-nums text-[var(--brand-ink)]">{x.when}</span>
                  <span className="text-stone-700">{x.text}<Src c={x.cite} also={x.also} show={research} /></span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

function Places({ h, research }: { h: TownHistory; research: boolean }) {
  return (
    <section id="places" className="scroll-mt-28">
      <h2 className={h2}>Old places you can still see</h2>
      <p className="mt-1 text-sm text-stone-600">Some are private homes or school property: look from the road. See also <Link href="/assets" className={link}>town buildings and land</Link>.</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {h.places.map((p) => (
          <li key={p.name} className={`px-4 py-3 ${card}`}>
            <p className="flex items-start gap-1.5 font-semibold text-stone-900"><Icon name="MapPin" size={15} className="mt-1 shrink-0 text-[var(--brand)]" />{p.name}</p>
            <p className="text-sm text-stone-700">{p.year}</p>
            <p className="text-sm text-stone-500">{p.where}</p>
            <Src c={p.cite} also={p.also} show={research} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function People({ h, research }: { h: TownHistory; research: boolean }) {
  const max = Math.max(...h.population.counts.map(([, n]) => n));
  return (
    <section id="people" className="scroll-mt-28">
      <h2 className={h2}>How the town grew</h2>
      <div className={`mt-3 p-4 ${card}`}>
        <ul className="space-y-1">
          {h.population.counts.map(([year, n], i) => (
            <li key={year} className="grid grid-cols-[3rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-sm">
              <span className="tabular-nums text-stone-600">{year}</span>
              <span className="h-3 overflow-hidden rounded-sm bg-stone-100"><span className={`block h-full rounded-sm ${i === h.population.counts.length - 1 ? "bg-[var(--brand)]" : "bg-[var(--brand)]/45"}`} style={{ width: `${(n / max) * 100}%` }} /></span>
              <span className="text-right tabular-nums text-stone-800">{n.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-stone-500">Residents counted by census. The sources give no figures for 1800 to 1820.</p>
        <Src c={h.population.cite} also={h.population.also} show={research} />
      </div>
    </section>
  );
}

function Anniversary({ h, research }: { h: TownHistory; research: boolean }) {
  const a = h.anniversary;
  return (
    <section id="300" className="scroll-mt-28">
      <h2 className={h2}>The 300th year, 2027</h2>
      <p className="mt-1 text-sm text-stone-600">{a.note}</p>
      <div className={`mt-3 p-4 ${card}`}>
        <ul className="divide-y divide-stone-100">
          {a.events.map((e) => (
            <li key={e.when + e.what} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 py-2 text-sm">
              <span className="font-semibold text-[var(--brand-ink)]">{e.when}</span><span className="text-stone-700">{e.what}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <Link href={`/topics/${a.topic}`} className={link}>Planning and costs →</Link>
          <Link href={`/boards/${a.board}`} className={link}>Tricentennial Committee →</Link>
        </p>
        <Src c={a.cite} show={research} />
      </div>
    </section>
  );
}

function Unsettled({ h, research }: { h: TownHistory; research: boolean }) {
  return (
    <section id="open" className="scroll-mt-28">
      <h2 className={h2}>Where the sources differ, and what&apos;s missing</h2>
      <div className="mt-3 grid items-start gap-4 lg:grid-cols-2">
        <ul className={`divide-y divide-stone-100 px-4 ${card}`}>
          {h.disputes.map((d) => (
            <li key={d.what} className="py-3 text-sm"><p className="font-semibold text-stone-900">{d.what}</p><p className="text-stone-700">{d.text}</p><Src c={d.cite} also={d.also} show={research} /></li>
          ))}
        </ul>
        <div className={`p-4 ${card}`}>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-900"><Icon name="CircleHelp" size={15} className="text-[var(--brand)]" />Not on this page yet</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">{h.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      </div>
    </section>
  );
}
