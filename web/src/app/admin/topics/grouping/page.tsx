import Link from "next/link";
import { Suspense } from "react";
import { getAreas } from "@/lib/areas";
import { getGrouping, type GroupingTopic } from "@/lib/topics-admin";
import { TopicList } from "../forms";
import { AreaForm, ConfirmAreaButton, DeleteAreaForm, GroupingRow } from "../grouping-forms";
import { FreshBadge, Span } from "../review-bits";
import { TopicsSubnav } from "../subnav";

export const metadata = { title: "Topic grouping" };

export default function GroupingPage() {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Grouping />
    </Suspense>
  );
}

const card = "rounded-lg border border-stone-200 bg-white";

async function Grouping() {
  const [areas, topics] = await Promise.all([getAreas(), getGrouping()]);
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title }));
  const title = new Map(topics.map((t) => [t.topic_id, t.title]));
  const areaTitle = new Map(areas.map((a) => [a.area_id, a.title]));
  const proposed = topics.filter((t) => t.grouping_by === "proposed").length;
  const loose = topics.filter((t) => !t.area_id);
  // Within an area: parents first, each followed by its sub-projects, so the nesting reads top to bottom.
  const ordered = (rows: GroupingTopic[]) => {
    const ids = new Set(rows.map((r) => r.topic_id));
    const tops = rows.filter((r) => !(r.parent_topic_id && ids.has(r.parent_topic_id))).sort((a, b) => b.mentions - a.mentions);
    return tops.flatMap((p) => [{ t: p, depth: 0 }, ...rows.filter((c) => c.parent_topic_id === p.topic_id).map((c) => ({ t: c, depth: 1 }))]);
  };

  return (
    <div className="space-y-8">
      <TopicList options={options} />
      <TopicsSubnav current="grouping" />
      <section className="space-y-2">
        <p className="text-sm text-stone-600">
          Every topic has a home <strong>area</strong> (where readers find it on the Topics page) and can be <strong>also listed</strong> under
          other areas: the Algonquin budget lives in Budgets and taxes and also shows in Schools. Use <strong>part of</strong> only for
          a real sub-project, such as the Neary project inside elementary school buildings; it appears under its parent.
        </p>
        <p className="text-sm text-stone-600">
          Groupings marked <span className="rounded bg-sky-50 px-1.5 text-xs text-sky-900">proposed</span> came from the starter file
          (<code>towns/southborough-ma/topic_areas.yaml</code>) or, for new topics, from the topics they appear beside. They already
          show on the site; <strong>confirm</strong> them or change them. A grouping you set is never changed by a proposal.
          {proposed > 0 && <strong> {proposed} waiting.</strong>}
        </p>
      </section>

      {loose.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">No area yet <span className="text-sm font-normal text-stone-500">({loose.length})</span></h2>
          <ul className={`${card} divide-y divide-stone-100`}>
            {loose.map((t) => <TopicRow key={t.topic_id} t={t} depth={0} areas={areas} title={title} areaTitle={areaTitle} />)}
          </ul>
        </section>
      )}

      {areas.map((a) => {
        const home = topics.filter((t) => t.area_id === a.area_id);
        const also = topics.filter((t) => t.also_area_ids.includes(a.area_id));
        const waiting = home.filter((t) => t.grouping_by === "proposed").length;
        return (
          <section key={a.area_id} id={a.area_id} className="scroll-mt-20 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">{a.title} <span className="text-sm font-normal text-stone-500">({home.length}{also.length ? ` + ${also.length} also listed` : ""})</span></h2>
              <span className="flex items-center gap-3">
                {waiting > 0 && <ConfirmAreaButton areaId={a.area_id} n={waiting} />}
                <Link href={`/topics?area=${a.area_id}`} target="_blank" className="text-sm text-[var(--brand)] hover:underline">See it on the site ↗</Link>
              </span>
            </div>
            <ul className={`${card} divide-y divide-stone-100`}>
              {ordered(home).map(({ t, depth }) => <TopicRow key={t.topic_id} t={t} depth={depth} areas={areas} title={title} areaTitle={areaTitle} />)}
              {also.length > 0 && (
                <li className="px-3 py-2 text-xs text-stone-500">
                  Also listed here: {also.map((t, i) => <span key={t.topic_id}>{i ? " · " : ""}<a href={`#${t.area_id}`} className="hover:underline">{t.title}</a> <span className="text-stone-400">({areaTitle.get(t.area_id ?? "")})</span></span>)}
                </li>
              )}
              {!home.length && !also.length && <li className="px-3 py-2 text-sm text-stone-500">No topics yet.</li>}
            </ul>
            <details className="text-sm">
              <summary className="cursor-pointer text-stone-500 hover:text-stone-800">Edit or delete this area</summary>
              <div className="mt-2 space-y-2 rounded-lg bg-stone-50 p-3">
                <AreaForm area={a} />
                <DeleteAreaForm areaId={a.area_id} areas={areas} n={home.length} />
              </div>
            </details>
          </section>
        );
      })}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Add an area</h2>
        <div className={`${card} p-3`}><AreaForm /></div>
      </section>
    </div>
  );
}

function TopicRow({ t, depth, areas, title, areaTitle }: {
  t: GroupingTopic; depth: number; areas: { area_id: string; title: string }[]; title: Map<string, string>; areaTitle: Map<string, string>;
}) {
  return (
    <li className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 ${depth ? "bg-stone-50/60 pl-8" : ""}`}>
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-baseline gap-x-2">
          {depth > 0 && <span aria-hidden className="text-stone-400">↳</span>}
          <Link href={`/topics/${t.topic_id}`} target="_blank" className="font-medium hover:underline">{t.title}</Link>
          {t.grouping_by === "proposed" && <span className="rounded bg-sky-50 px-1.5 text-xs text-sky-900">proposed</span>}
          {t.hidden && <span className="rounded bg-stone-100 px-1.5 text-xs text-stone-500">hidden</span>}
          {t.status === "closed" && <span className="rounded bg-stone-100 px-1.5 text-xs text-stone-500">closed</span>}
          <FreshBadge last={t.last} />
        </div>
        <p className="text-xs text-stone-500">
          <code>{t.topic_id}</code> · {t.mentions} mention{t.mentions === 1 ? "" : "s"} · <Span first={null} last={t.last} />
          {t.parent_topic_id && !depth && <> · part of {title.get(t.parent_topic_id) ?? t.parent_topic_id}</>}
          {t.also_area_ids.length > 0 && <> · also in {t.also_area_ids.map((a) => areaTitle.get(a) ?? a).join(", ")}</>}
        </p>
      </div>
      <GroupingRow t={t} areas={areas} />
    </li>
  );
}
