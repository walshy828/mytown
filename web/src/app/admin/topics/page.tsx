import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FilterList, type FilterDef, type FilterItem } from "@/components/filter-list";
import { HeatBadge } from "@/components/priority";
import { getAreas } from "@/lib/areas";
import { TOP_N } from "@/lib/priority";
import { getAdminTopics, getEvidenceCounts } from "@/lib/topics-admin";
import { AdminHeader } from "../admin-header";
import { AddTopicButton } from "./add-topic";
import { EditableRow, TopicList } from "./forms";
import { TOPIC_ROW } from "./row";

export const metadata = { title: "Topics" };

export default function TopicsAdminPage({ searchParams }: PageProps<"/admin/topics">) {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><TopicsAdmin searchParams={searchParams} /></Suspense>;
}

const Mark = ({ children, title }: { children: React.ReactNode; title?: string }) =>
  <span title={title} className="whitespace-nowrap rounded bg-stone-100 px-1.5 text-xs text-stone-700">{children}</span>;

/** Every topic in one list, ranked; open a row to edit it. New topics wait in the review queue (/admin/topics/review). */
async function TopicsAdmin({ searchParams }: { searchParams: PageProps<"/admin/topics">["searchParams"] }) {
  const sp = await searchParams;
  if (typeof sp.review === "string" && /^\d+$/.test(sp.review)) redirect(`/admin/topics/review?item=${sp.review}`);   // links from before the queue had its own page
  const [topics, ev, areas] = await Promise.all([getAdminTopics(), getEvidenceCounts(), getAreas()]);
  const areaOpts = areas.map((a) => ({ area_id: a.area_id, title: a.title }));
  const areaTitle = new Map(areas.map((a) => [a.area_id, a.title]));
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title })).sort((a, b) => a.title.localeCompare(b.title));
  const off = (t: (typeof topics)[number]) => t.hidden || t.status === "closed";
  const active = topics.filter((t) => !off(t));

  const items: FilterItem[] = [...active, ...topics.filter(off)].map((t) => {
    const s = off(t) ? null : t.score;
    const { score: _score, ...values } = t;
    return {
      key: t.topic_id, text: `${t.title} ${t.topic_id} ${t.aliases.join(" ")} ${areaTitle.get(t.area_id ?? "") ?? ""}`,
      tags: [off(t) ? "off" : "active", `area:${t.area_id ?? "none"}`, ...(s && s.rank <= TOP_N ? ["five"] : []), ...(t.has_summary || off(t) ? [] : ["nosummary"]), ...(t.to_judge > 0 ? ["judge"] : []),
        ...(t.featured || (t.boost && !t.boost_expired) ? ["boosted"] : []), ...(t.boost_expired ? ["ended"] : []), ...(t.origin === "admin" ? ["mine"] : [])],
      node: (
        <EditableRow t={values} areas={areaOpts}
          footer={<Link href={`/topics/${t.topic_id}?edit=1`} className="text-sm text-[var(--brand)] hover:underline">Edit what its page shows</Link>}
          summary={<>
            <span className="tabular-nums text-stone-500">{s ? s.rank : "–"}</span>
            <span className="min-w-0">
              <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="font-medium">{t.title}</span>
                {s && s.rank <= TOP_N && <Mark>In the Five</Mark>}
                {t.origin === "admin" && <Mark>Added by you</Mark>}
                {t.featured && <Mark>Featured</Mark>}
                {t.hidden && <Mark>Hidden</Mark>}
                {t.status === "closed" && <Mark>Closed</Mark>}
                {!t.has_summary && !off(t) && <Mark title="No written topic summary yet">No summary</Mark>}
                {t.boost_expired && <Mark>Boost ended {t.boost_until}</Mark>}
                {t.to_judge > 0 && <Mark>{t.to_judge} to judge</Mark>}
              </span>
              <span className="block truncate text-xs text-stone-500">{t.area_id ? areaTitle.get(t.area_id) ?? t.area_id : "No area"} · {t.topic_id}{t.aliases.length ? ` · also ${t.aliases.join(", ")}` : ""}</span>
            </span>
            <span className="hidden md:block">{s ? <HeatBadge heat={s.heat} score={s.score} /> : <span className="text-xs text-stone-500">Not ranked</span>}</span>
            <span className="hidden text-xs tabular-nums text-stone-500 xl:block">
              {s ? <>base {s.base_score}{t.boost && !t.boost_expired ? `, +${t.boost} boost` : ""}
                {s.interest ? <span title={`${s.readers_14d} readers in 14 days`}>, +{s.interest} readers</span> : null}</> : null}
            </span>
            <span className="hidden text-right text-xs tabular-nums text-stone-500 sm:block">{s ? `${s.meetings} mtg, ${s.documents} doc` : ""}</span>
          </>} />
      ),
    };
  });
  const filters: FilterDef[] = [
    { id: "active", label: "Active", tag: "active" }, { id: "five", label: "The Five", tag: "five" }, { id: "boosted", label: "Boosted", tag: "boosted" },
    { id: "ended", label: "Boost ended", tag: "ended" }, { id: "nosummary", label: "No summary", tag: "nosummary" }, { id: "judge", label: "To judge", tag: "judge" },
    { id: "mine", label: "Added by you", tag: "mine" }, { id: "off", label: "Closed or hidden", tag: "off" },
  ];

  return (
    <>
      <TopicList options={options} />
      <AdminHeader title="Topics" actions={<AddTopicButton options={options} areas={areaOpts} />}
        intro={<>Ranked by activity; the first {TOP_N} are the Southborough Five. Open one to edit, boost, merge or hide it. Built from {ev.meeting_items.toLocaleString()} meeting
          items and {(ev.cards + ev.sweeps + ev.admin).toLocaleString()} document passages.</>} />
      <FilterList url initial="active" items={items} filters={filters} noun="topics" placeholder="Search topics" empty="No topic matches."
        selects={[{ id: "area", label: "Area", options: [...areas.map((a) => ({ value: `area:${a.area_id}`, label: a.title })), { value: "area:none", label: "No area" }] }]}
        head={<div className={`grid px-4 py-2 ${TOPIC_ROW}`}><span>Rank</span><span>Topic</span><span>Score</span><span className="hidden xl:block">Made of</span><span className="text-right">Evidence</span></div>} />
    </>
  );
}
