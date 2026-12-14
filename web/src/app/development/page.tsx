import Link from "next/link";
import { Suspense } from "react";
import { NextStep, firstSentence } from "@/components/topic-bits";
import { Card, Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { BodyName, Icon } from "@/components/visual";
import { attention, getProjects, projectSize } from "@/lib/development";
import type { TopicScore } from "@/lib/priority";

export const metadata = { title: "Development projects" };

/**
 * Every development project before the town's land-use boards: what's proposed, how big, which boards review it,
 * the next hearing or decision, and how much attention it has had. Design: docs/blind-spots-design.md.
 */
export default function DevelopmentPage() {
  return (
    <div>
      <PageHeader title="Development projects"
        intro={<>Housing, commercial and other building proposals before the Planning Board, Zoning Board of Appeals and
          Conservation Commission. Projects often spend months in hearings before they reach the Select Board or Town
          Meeting, so this is where to find them early.</>} />
      <Suspense fallback={<Loading />}><Projects /></Suspense>
    </div>
  );
}

async function Projects() {
  const { projects, related, upcoming } = await getProjects();
  return (
    <div className="space-y-8">

      {!projects.length ? <Empty>No development projects are listed yet.</Empty> : (
        <Section title={`${projects.length} active project${projects.length === 1 ? "" : "s"}`}
          action={upcoming ? <span className="text-xs text-stone-500">{upcoming} with a hearing or decision date ahead</span> : undefined}>
          <ul className="grid gap-4 md:grid-cols-2">
            {projects.map((t) => <li key={t.topic_id}><ProjectCard t={t} /></li>)}
          </ul>
        </Section>
      )}

      {related.length > 0 && (
        <Section title="Related topics">
          <p className="mb-2 text-sm text-stone-600">Zoning, housing policy and other development matters the projects are filed under.</p>
          <ul className="space-y-1 text-sm">
            {related.map((t) => (
              <li key={t.topic_id}>
                <Link href={`/topics/${t.topic_id}`} className="font-medium text-[var(--brand)] hover:underline">{t.title}</Link>
                {t.data.what_it_is && <span className="text-stone-600"> · {firstSentence(t.data.what_it_is, 140)}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="text-xs text-stone-500">
        Projects are found by reading the land-use boards&apos; agendas for an address with a permit (site plan, special
        permit, comprehensive permit, MBTA Communities, subdivision or wetlands filing). An editor confirms each one before
        it appears here. Every figure links to the page that prints it.
      </p>
    </div>
  );
}

function ProjectCard({ t }: { t: TopicScore }) {
  const size = projectSize(t);
  const a = attention(t);
  return (
    <Card className="flex h-full flex-col gap-3">
      <div className="space-y-1">
        <Link href={`/topics/${t.topic_id}`} className="flex items-start gap-1.5 font-semibold text-[var(--brand)] hover:underline">
          <Icon name="House" size={16} className="mt-1 shrink-0" />{t.title}
        </Link>
        {size && <p className="text-sm font-medium text-stone-800">{size} proposed</p>}
        {t.data.what_it_is && <p className="text-sm text-stone-600">{firstSentence(t.data.what_it_is)}</p>}
      </div>
      <NextStep t={t} compact />
      <div className="mt-auto space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-600">
        {a.boards.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-1">
            {a.boards.slice(0, 3).map((b) => <BodyName key={b} name={b} />)}
          </p>
        )}
        <p>
          <span className="font-medium text-stone-700">Attention so far: </span>
          {a.meetings} meeting{a.meetings === 1 ? "" : "s"} with it on the record
          {" · "}{a.selectBoardNext ? `on the Select Board's agenda ${fmtDate(a.selectBoardNext, { month: "short", day: "numeric" })}`
            : a.selectBoard ? `discussed by the Select Board` : "no Select Board discussion on record yet"}
        </p>
      </div>
    </Card>
  );
}
