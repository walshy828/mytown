/**
 * The first screen of /development: every open project in one list, numbered, beside a map with the same numbers and the
 * dates coming up (docs/development-page-design.md). Pointing at a row marks its pin, and the other way round, in CSS only.
 */
import Link from "next/link";
import type { Coming, Pin, Project, ProjectMapData } from "@/lib/development";
import { projectSize } from "@/lib/development";
import { shortBoardName } from "@/lib/board-order";
import { DateLeaf } from "./date-leaf";
import { Line } from "./home-five";
import type { TopicPicture } from "@/lib/pictures";
import { firstSentence } from "./topic-bits";
import { PictureThumb } from "./topic-picture";
import { StepBar } from "./topic-row";
import { RoadNames, TownStreets } from "./town-base";
import { fmtDate } from "./ui";
import { BodyName, Icon } from "./visual";

/** The number a project has in the list, on the map and in the dates: solid when a date is ahead, outlined when none is. */
function No({ p, small = false }: { p: Pick<Project, "no" | "dated">; small?: boolean }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full border-2 border-[var(--brand)] font-semibold tabular-nums leading-none ${small ? "h-5 w-5 text-[11px]" : "h-7 w-7 text-sm"} ${
      p.dated ? "bg-[var(--brand)] text-white" : "bg-white text-[var(--brand)]"}`}><span className="sr-only">Number </span>{p.no}</span>
  );
}

/** One rule per project: hover or focus on its row lights its pin and lot, and a pin lights its row. */
export function PairStyles({ ids }: { ids: string[] }) {
  const css = ids.filter((id) => /^[\w-]+$/.test(id)).map((id) => {
    const on = `#projects-board:has([data-project="${id}"]:is(:hover,:focus-within))`;
    return `${on} [data-pin="${id}"]{--pin:var(--accent);--pin-ink:var(--brand-ink)}${on} li[data-project="${id}"]{background:#f5f5f4}`;
  }).join("");
  return <style>{css}</style>;
}

export function ProjectList({ projects, pictures, research, className = "" }: { projects: Project[]; pictures: Map<string, TopicPicture>; research: boolean; className?: string }) {
  const dated = projects.filter((p) => p.dated), rest = projects.filter((p) => !p.dated);
  return (
    <section id="projects" aria-labelledby="projects-h" className={`flex scroll-mt-20 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-2 text-white md:px-5">
        <h2 id="projects-h" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight"><Icon name="Building2" size={18} className="text-[var(--accent)]" />Open projects</h2>
        <span className="text-sm tabular-nums text-white/75">{projects.length}</span>
      </div>
      <Group title="A date is set" note="soonest first" list={dated} pictures={pictures} research={research} />
      <Group title="No date set" note="latest activity first" list={rest} pictures={pictures} research={research} />
    </section>
  );
}

function Group({ title, note, list, pictures, research }: { title: string; note: string; list: Project[]; pictures: Map<string, TopicPicture>; research: boolean }) {
  if (!list.length) return null;
  return (
    <>
      <h3 className="flex items-baseline gap-2 border-y border-stone-100 bg-stone-50 px-4 py-1 text-xs font-semibold text-stone-700 first-of-type:border-t-0 md:px-5">
        {title}<span className="font-normal text-stone-500">{list.length}, {note}</span></h3>
      <ul className="flex flex-col divide-y divide-stone-100">{list.map((p) => <Row key={p.t.topic_id} p={p} picture={pictures.get(p.t.topic_id)} research={research} />)}</ul>
    </>
  );
}

function Row({ p, picture, research }: { p: Project; picture?: TopicPicture; research: boolean }) {
  const { t, info } = p, last = info?.last, size = projectSize(t);
  const steps = !last && !p.next ? <p className="text-sm text-stone-500">Nothing decided on record yet.</p> : (
    <>
      {last && <Line kind={last.kind} s={last} />}
      {p.next && <Line kind="next" s={p.next} overdue={p.next.overdue} />}
    </>
  );
  return (
    <li data-project={t.topic_id} className={`relative grid ${picture ? "grid-cols-[1.75rem_minmax(0,1fr)] sm:grid-cols-[1.75rem_minmax(0,1fr)_5.5rem]" : "grid-cols-[1.75rem_minmax(0,1fr)]"} gap-x-3 px-3 py-2 transition-colors hover:bg-stone-50 md:px-5 short:py-1.5`}>
      <No p={p} />
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-x-3 max-sm:flex-col">
          <h4 className="min-w-0 font-display text-base font-semibold leading-snug text-stone-900 sm:text-[17px]">
            <Link href={`/topics/${t.topic_id}`} className="after:absolute after:inset-0 hover:underline">{t.title}</Link>
          </h4>
          {size && <span className={`shrink-0 text-sm tabular-nums text-stone-600 ${t.title.includes(size) ? "max-sm:hidden" : ""}`}>{size}</span>}
        </div>
        {research && t.data.what_it_is && <p className="line-clamp-2 text-sm text-stone-600">{firstSentence(t.data.what_it_is, 170)}</p>}
        {p.dated ? (
          <div className="grid items-end gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_8.5rem] lg:max-xl:grid-cols-1">
            <div className="min-w-0 space-y-0.5">{steps}</div>
            {info?.progress && <StepBar steps={info.progress.steps} className="sm:pb-0.5" />}
          </div>
        ) : (
          // Nothing to wait for: both steps on one line where there is room.
          <div className={`grid gap-x-4 gap-y-0.5 [&>*]:min-w-0 ${last && p.next ? "xl:grid-cols-2" : ""} xl:[&>*]:grid-cols-[1.125rem_max-content_minmax(0,1fr)]`}>{steps}</div>
        )}
        {research && (
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone-600">
            {t.bodies.slice(0, 3).map((b) => <BodyName key={b.name} name={b.name} />)}
            <span>{t.meetings} meeting{t.meetings === 1 ? "" : "s"} on record{t.bodies.some((b) => b.name === "Select Board") ? "" : ", none at the Select Board"}</span>
          </p>
        )}
      </div>
      {picture && <PictureThumb p={picture} className="h-14 w-[5.5rem] self-center max-sm:hidden" />}
    </li>
  );
}

function PinMark({ p, r }: { p: Pin; r: number }) {
  const moved = Math.hypot(p.px - p.x, p.py - p.y) > 6;
  return (
    <Link href={`/topics/${p.id}`} data-project={p.id} data-pin={p.id} tabIndex={-1} className="cursor-pointer">
      <title>{`${p.no}. ${p.title}${p.near ? ` (near ${p.near})` : ""}`}</title>
      {p.d && <path d={p.d} fill="var(--pin, var(--brand))" fillOpacity={0.35} stroke="var(--brand)" strokeWidth={2} />}
      {moved && <line x1={p.x} y1={p.y} x2={p.px} y2={p.py} stroke="var(--brand)" strokeWidth={3} />}
      {/* A bigger target than the pin for a fingertip. */}
      <circle cx={p.px} cy={p.py} r={r * 1.6} fill="transparent" />
      <circle cx={p.px} cy={p.py} r={r} fill={`var(--pin, ${p.dated ? "var(--brand)" : "#ffffff"})`} stroke={p.dated ? "#ffffff" : "var(--brand)"} strokeWidth={4} strokeDasharray={p.near ? "7 5" : undefined} />
      <text x={p.px} y={p.py + 12} textAnchor="middle" fontSize={34} fontWeight={700} fill={`var(--pin-ink, ${p.dated ? "#ffffff" : "var(--brand)"})`}>{p.no}</text>
    </Link>
  );
}

export function ProjectMap({ map, r, className = "" }: { map: ProjectMapData; r: number; className?: string }) {
  const { base, pins, missing } = map, near = pins.filter((p) => p.near);
  return (
    <section id="map" aria-labelledby="map-h" className={`scroll-mt-20 rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 pt-2.5">
        <h2 id="map-h" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]"><Icon name="Map" size={18} className="text-[var(--brand)]" />Where they are</h2>
        <p className="flex items-center gap-3 text-xs text-stone-600">
          <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-full bg-[var(--brand)]" />Date set</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-full border-2 border-[var(--brand)]" />No date</span>
        </p>
      </div>
      <svg viewBox={`-8 -8 ${base.w + 16} ${base.h + 16}`} role="img" aria-label={`Map of Southborough with ${pins.length} projects, numbered as in the list`}
        className="mx-auto block w-full select-none px-2 py-1 lg:max-h-[19rem] short:max-h-[15rem]">
        <TownStreets map={base} />
        <RoadNames map={base} />
        {[...pins].reverse().map((p) => <PinMark key={p.id} p={p} r={r} />)}
      </svg>
      {(near.length > 0 || missing.length > 0) && (
        <p className="px-4 pb-2.5 text-xs text-stone-500">
          {near.map((p) => `${p.no} is approximate, near ${p.near}.`).join(" ")}
          {missing.length > 0 && ` Not on the map yet: ${missing.map((p) => p.no).join(", ")}.`}
        </p>
      )}
    </section>
  );
}

/** The dated steps ahead across all projects, a day at a time: when to show up. */
export function ComingDates({ coming, className = "" }: { coming: Coming[]; className?: string }) {
  const days = [...new Set(coming.map((c) => c.date!))];
  return (
    <section id="dates" aria-labelledby="dates-h" className={`scroll-mt-20 rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-baseline justify-between gap-3 px-4 pt-2.5">
        <h2 id="dates-h" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]"><Icon name="CalendarClock" size={18} className="translate-y-0.5 text-[var(--brand)]" />Dates ahead</h2>
        <Link href="/calendar" className="text-sm text-[var(--brand)] hover:underline">Full calendar →</Link>
      </div>
      {!days.length && <p className="px-4 pb-3 pt-1 text-sm text-stone-600">No hearing or decision date is on record right now.</p>}
      <ul className="divide-y divide-stone-100 px-4 pb-1">
        {days.map((d) => (
          <li key={d} className="flex gap-3 py-2">
            <DateLeaf date={d} />
            <span className="sr-only">{fmtDate(d, { weekday: "long", month: "long", day: "numeric" })}</span>
            <ul className="min-w-0 flex-1 space-y-1 self-center">
              {coming.filter((c) => c.date === d).map((c, i) => (
                <li key={i} data-project={c.project.t.topic_id} className="flex items-start gap-2 text-sm leading-snug">
                  <No p={c.project} small />
                  <Link href={`/topics/${c.project.t.topic_id}`} title={c.project.t.title} className="min-w-0 text-stone-800 hover:underline">{c.text}
                    {c.who && !c.text.toLowerCase().includes(c.who.split(" ")[0].toLowerCase()) && <span className="text-stone-500">, {shortBoardName(c.who)}</span>}
                    {/* On a desktop the numbered list is right beside this; on a phone it has scrolled away. */}
                    <span className="block text-xs text-stone-500 lg:sr-only">{c.project.t.title.replace(/\s*\(.*\)$/, "")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
