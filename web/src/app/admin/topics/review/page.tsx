import Link from "next/link";
import { Suspense } from "react";
import { FilterList, type FilterDef, type FilterItem } from "@/components/filter-list";
import { RouteModal } from "@/components/modal";
import { Icon } from "@/components/visual";
import { freshness, getAdminTopics, getQueue, getSuggestions, QUEUE_SORTS, type QueueSort } from "@/lib/topics-admin";
import { AdminHeader, BTN_MAIN } from "../../admin-header";
import { NextUp } from "../../next-up";
import { TopicList } from "../forms";
import { Suggestions } from "../suggestions";
import { FreshBadge, Span } from "../review-bits";
import { Done, reviewHref, ReviewModal } from "../review-modal";

export const metadata = { title: "Review queue" };

export default function ReviewQueuePage({ searchParams }: PageProps<"/admin/topics/review">) {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><ReviewQueue searchParams={searchParams} /></Suspense>;
}

/** The queue of new topics and merges. ?item=ID opens the step-through review; deciding opens the next item. */
async function ReviewQueue({ searchParams }: { searchParams: PageProps<"/admin/topics/review">["searchParams"] }) {
  const sp = await searchParams;
  const sort = (QUEUE_SORTS.find((o) => o.v === sp.sort)?.v ?? "default") as QueueSort;
  const item = typeof sp.item === "string" && /^\d+$/.test(sp.item) ? Number(sp.item) : null;
  const words = typeof sp.words === "string" && sp.words.trim() ? sp.words : null;
  const done = typeof sp.done === "string" ? sp.done : null;
  const [{ rows, total }, topics, changes] = await Promise.all([getQueue(1000, sort), getAdminTopics(), getSuggestions()]);
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title }));
  const titleOf = (id: string | null | undefined) => options.find((o) => o.id === id)?.title ?? id ?? "";

  const items: FilterItem[] = rows.map((p) => {
    const m = p.payload.model;
    const last = p.last ?? p.payload.project?.last ?? null;
    return {
      key: String(p.id), text: `${p.title ?? ""} ${p.topic_id} ${p.boards.join(" ")} ${m?.title ?? ""} ${titleOf(m?.into)}`,
      tags: [m?.action ?? "none", freshness(last), ...(p.payload.project ? ["project"] : [])],
      node: (
        <Link href={reviewHref(p.id, sort)} scroll={false} className="grid gap-x-6 gap-y-1 px-4 py-3 hover:bg-stone-50 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_auto] lg:items-center">
          <span className="min-w-0">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">{p.title ?? p.topic_id}</span><FreshBadge last={last} />
              {p.payload.project && <span className="text-xs text-stone-600">Development project</span>}
            </span>
            <span className="block text-xs text-stone-500">
              {p.payload.mentions ?? 0} mention{p.payload.mentions === 1 ? "" : "s"} in {p.payload.documents ?? 0} document{p.payload.documents === 1 ? "" : "s"}
              {p.boards.length > 0 && `, ${p.boards.join(", ")}`} · <Span first={p.first} last={p.last} />
            </span>
          </span>
          <span className="min-w-0 text-sm">
            {m ? <><span className="font-medium">AI suggests: {m.action === "merge" ? `merge into ${titleOf(m.into)}` : m.action === "create" ? "a new topic" : "not a topic"}</span>
                {m.reason && <span className="line-clamp-2 text-xs text-stone-500">{m.reason}</span>}</>
              : p.kind === "new_topic" && p.payload.why ? <span className="text-stone-600">{p.payload.why}</span>
              : p.payload.suggested ? <span className="text-stone-600">Name is close to {titleOf(p.payload.suggested)}</span>
              : <span className="text-stone-500">No suggestion</span>}
          </span>
          <span className="inline-flex items-center gap-1 text-sm font-medium text-[var(--brand)]">Review<Icon name="ArrowRight" size={14} /></span>
        </Link>
      ),
    };
  });
  const filters: FilterDef[] = [
    { id: "merge", label: "AI: merge", tag: "merge" }, { id: "create", label: "AI: new topic", tag: "create" }, { id: "reject", label: "AI: not a topic", tag: "reject" },
    { id: "none", label: "No suggestion", tag: "none" }, { id: "recent", label: "Recent", tag: "recent" }, { id: "stale", label: "Over three years old", tag: "stale" },
  ];

  return (
    <>
      <TopicList options={options} />
      <AdminHeader title="Review queue" intro="Subjects the AI or the agenda rules picked out that no topic covers yet. Look at the evidence, then merge, create, or say it isn't a topic. Below them: changes the weekly check suggests for topics you already have."
        actions={rows[0] && <Link href={reviewHref(rows[0].id, sort)} scroll={false} className={BTN_MAIN}>Start with the first<Icon name="ArrowRight" size={15} /></Link>} />
      {item !== null && (
        <Suspense fallback={<RouteModal closeHref={reviewHref(null, sort)} title="Opening the review…"><p className="text-sm text-stone-500">Gathering the research…</p></RouteModal>}>
          <ReviewModal id={item} sort={sort} query={words} done={done} />
        </Suspense>
      )}
      {total === 0 ? changes.length === 0 && <NextUp after="review" clear="The review queue is clear." done={done} /> : (
        <div className="space-y-3">
          {done && item === null && <Done message={`${done} ${total} still waiting.`} />}
          <nav aria-label="Order" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="text-stone-500">Order</span>
            {QUEUE_SORTS.map((o) => (
              <Link key={o.v} href={reviewHref(null, o.v)} aria-current={o.v === sort ? "true" : undefined}
                className={o.v === sort ? "font-semibold text-[var(--brand)]" : "text-stone-600 hover:underline"}>{o.label}</Link>
            ))}
          </nav>
          <FilterList items={items} filters={filters} placeholder="Search the queue" noun="waiting" empty="Nothing in the queue matches." />
        </div>
      )}
      {changes.length > 0 && (
        <section id="changes" className="mt-8 scroll-mt-28 space-y-3">
          <h2 className="text-lg font-semibold text-stone-900">Changes to existing topics ({changes.length})</h2>
          <Suggestions rows={changes} />
        </section>
      )}
    </>
  );
}
