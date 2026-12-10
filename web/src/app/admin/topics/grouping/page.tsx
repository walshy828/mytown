import { Suspense } from "react";
import { getAreas } from "@/lib/areas";
import { getGrouping } from "@/lib/topics-admin";
import { TopicList } from "../forms";
import { AddAreaButton, ManageAreaButton } from "../grouping-forms";
import { GroupingWorkbench } from "../grouping-workbench";
import { Span, FreshBadge } from "../review-bits";
import { TopicsSubnav } from "../subnav";
import { getQueue } from "@/lib/topics-admin";

export const metadata = { title: "Topic grouping" };

export default function GroupingPage() {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Grouping />
    </Suspense>
  );
}

async function Grouping() {
  const [areas, topics, { total }] = await Promise.all([getAreas(), getGrouping(), getQueue(1)]);
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title }));
  const todo = topics.filter((t) => !t.hidden && (!t.area_id || t.grouping_by === "proposed")).length;
  const areaOpts = areas.map((a) => ({ area_id: a.area_id, title: a.title }));
  return (
    <div className="space-y-5">
      <TopicList options={options} />
      <TopicsSubnav current="grouping" badges={{ main: total, grouping: todo }} />
      <p className="max-w-4xl text-sm text-stone-600">
        Every topic has a home <strong>area</strong> (where readers find it on the Topics page) and can be <strong>also listed</strong> under other
        areas. Use <strong>part of</strong> only for a real sub-project. Topics marked <strong>◔ needs confirming</strong> got a proposed area (from the
        starter file or the topics beside them) and already show on the site: confirm them or change them. A grouping you set is never changed by a proposal.
      </p>
      <GroupingWorkbench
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
