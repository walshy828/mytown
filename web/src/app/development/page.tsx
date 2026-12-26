import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Fold } from "@/components/fold";
import { Help } from "@/components/help";
import { OpenOnHash } from "@/components/open-on-hash";
import { ComingDates, PairStyles, ProjectList, ProjectMap } from "@/components/project-board";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TopicLine } from "@/components/topic-row";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { shortBoardName } from "@/lib/board-order";
import { type Coming, getDevelopment, getProjectMap, PIN_R, sizeOf } from "@/lib/development";
import { getLeadPictures } from "@/lib/pictures";
import type { TopicScore } from "@/lib/priority";
import type { TopicCardInfo } from "@/lib/topic-cards";
import { getView } from "@/lib/view";

export const metadata = { title: "Development projects" };

/**
 * Every building proposal before the town's land-use boards: a numbered list, a map with the same numbers, and the hearing
 * and decision dates ahead, all on the first screen. No AI: read from the topics' own steps. Design: docs/development-page-design.md.
 */
export default function DevelopmentPage() {
  return <Suspense fallback={<Loading />}><Development /></Suspense>;
}

const short = (d: string) => fmtDate(d, { month: "short", day: "numeric" });

async function Development() {
  await connection();   // "today" is read per request
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const [{ projects, coming, closed, related, cards }, view] = await Promise.all([getDevelopment(today), getView()]);
  const research = view === "research", map = getProjectMap(projects);
  const homes = projects.map((p) => sizeOf(p.t)).filter((s) => s?.homes);
  const hearing = coming.find((c) => c.kind === "hearing") ?? coming.find((c) => !c.kind);
  const decision = coming.find((c) => c.kind === "deadline" || c.kind === "vote");
  const undated = projects.filter((p) => !p.dated).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Development projects</h1>
        <p className="text-sm text-stone-600">Building plans before the town&apos;s <span className="max-sm:hidden">land-use </span>boards.{" "}
          <Help label="How a project gets on this page">Projects are found by reading the Planning Board, Zoning Board of Appeals and Conservation Commission
            agendas for an address with a permit. An editor confirms each one. Dates come from the boards&apos; meetings and can move.</Help></p>
      </div>

      {!projects.length ? <Empty>No development projects are listed yet.</Empty> : (
        // On a phone: the list, the map, the dates, then the figures, with links to jump. On a desktop the figures run across the top.
        <div id="projects-board" className="grid gap-4 lg:grid-cols-12 lg:grid-rows-[auto_auto_1fr] [&>*]:min-w-0">
          <PairStyles ids={projects.map((p) => p.t.topic_id)} />
          <nav aria-label="On this page" className="flex gap-2 text-sm lg:hidden">
            {[["#map", "Map"], ["#dates", `Dates ahead ${coming.length}`], ["#glance", "Figures"]].map(([href, label]) => (
              <a key={href} href={href} className="inline-flex min-h-10 items-center rounded-full border border-stone-300 bg-white px-3 text-stone-700">{label}</a>
            ))}
          </nav>
          <div className="max-lg:order-last lg:col-span-12">
            <StatStrip>
              <Stat icon="Users" label="Next hearing" href="#dates" value={hearing ? fmtDate(hearing.date!, { weekday: "short", month: "short", day: "numeric" }) : "None set"} note={hearing ? hearingNote(hearing, coming) : "No date on record"} />
              <Stat icon="Gavel" label="Next decision due" href="#dates" value={decision ? short(decision.date!) : "None set"} note={decision ? who(decision) : "No date on record"} />
              <Stat icon="House" label="Homes planned" href="#projects" value={homes.reduce((n, s) => n + s!.n, 0).toLocaleString()} note={`In ${homes.length} of the projects`} />
              <Stat icon="Building2" label="Open projects" href="#projects" value={projects.length} note={undated ? `${undated} with no date set` : "All with a date set"} />
            </StatStrip>
          </div>
          <ProjectList pictures={await getLeadPictures()} projects={projects} research={research} className="self-start lg:col-span-7 lg:row-span-2" />
          {map && <ProjectMap map={map} r={PIN_R} className="lg:col-span-5" />}
          <ComingDates coming={coming} className="self-start lg:col-span-5 lg:col-start-8" />
        </div>
      )}

      <div>
        {related.length > 0 && (
          <Fold sub id="related" title="Zoning, housing and planning behind these projects" gist={`${related.length} topics`} open={research}><Lines list={related} cards={cards} /></Fold>
        )}
        {closed.length > 0 && (
          <Fold sub id="closed" title="Finished reviews" gist={`${closed.length} project${closed.length === 1 ? "" : "s"}`} open={research}><Lines list={closed} cards={cards} /></Fold>
        )}
      </div>

      <p className="text-sm text-stone-600">Big changes that get little attention are on{" "}
        <Link href="/#radar" className="text-[var(--brand)] hover:underline">Under the radar</Link>.</p>
      {research && map && <p className="text-xs text-stone-500">{map.source}</p>}
      <SimpleFoot research={research} />
      <OpenOnHash />
    </div>
  );
}

/** "Planning Board, Costco Project": whose date it is and on what. */
const who = (c: Coming) => `${c.who ? `${shortBoardName(c.who)}, ` : ""}${c.project.t.title.replace(/\s*\(.*\)$/, "")}`;
const hearingNote = (c: Coming, all: Coming[]) => {
  const same = new Set(all.filter((x) => x.date === c.date && x.who === c.who).map((x) => x.project.no)).size;
  return same > 1 && c.who ? `${shortBoardName(c.who)}, ${same} projects` : who(c);
};

function Lines({ list, cards }: { list: TopicScore[]; cards: Map<string, TopicCardInfo> }) {
  return (
    <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">
      {list.map((t) => <TopicLine key={t.topic_id} t={t} info={cards.get(t.topic_id)} />)}
    </ul>
  );
}
