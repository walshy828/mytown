import { Suspense } from "react";
import { getAreas } from "@/lib/areas";
import { getGrouping } from "@/lib/topics-admin";
import { TopicList } from "../forms";
import { AddAreaButton, ManageAreaButton } from "../grouping-forms";
import { GroupingWorkbench } from "../grouping-workbench";
import { Span, FreshBadge } from "../review-bits";
import { AdminHeader } from "../../admin-header";
import { getYourTasks } from "@/lib/admin-attention";

export const metadata = { title: "Topic areas" };

export default function GroupingPage({ searchParams }: PageProps<"/admin/topics/grouping">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Grouping searchParams={searchParams} />
    </Suspense>
  );
}

async function Grouping({ searchParams }: { searchParams: PageProps<"/admin/topics/grouping">["searchParams"] }) {
  const [sp, areas, topics, tasks] = await Promise.all([searchParams, getAreas(), getGrouping(), getYourTasks()]);
  const next = tasks.find((t) => t.flow && t.page !== "areas");
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title }));
  const areaOpts = areas.map((a) => ({ area_id: a.area_id, title: a.title }));
  return (
    <div>
      <TopicList options={options} />
      <AdminHeader title="Topic areas" intro={<>
        Every topic has a home <strong>area</strong>, where readers find it, and can be <strong>also listed</strong> under others. Use <strong>part of</strong> only
        for a real sub-project. A suggested area already shows on the site: confirm it or change it. What you set is never changed by a suggestion.</>} />
      <GroupingWorkbench autoStart={sp.step === "1"} next={next ? { href: next.href, title: next.title } : null}
        areas={areas.map((a) => ({ area_id: a.area_id, title: a.title, blurb: a.blurb, icon: a.icon, tint: a.tint }))}
        topics={topics.map((t) => ({
          topic_id: t.topic_id, title: t.title, status: t.status, hidden: t.hidden, area_id: t.area_id, also_area_ids: t.also_area_ids,
          parent_topic_id: t.parent_topic_id, grouping_by: t.grouping_by, mentions: t.mentions,
          meta: <><FreshBadge last={t.last} /><Span first={null} last={t.last} /></>,
        }))}
        manage={Object.fromEntries(areas.map((a) => [a.area_id,
          <ManageAreaButton key={a.area_id} area={a} areas={areaOpts} n={topics.filter((t) => t.area_id === a.area_id).length} />]))}
        addArea={<AddAreaButton />} />
    </div>
  );
}
