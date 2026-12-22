import Link from "next/link";
import { Suspense } from "react";
import { FilterList, type FilterDef, type FilterItem } from "@/components/filter-list";
import { RouteModal } from "@/components/modal";
import { HeatBadge } from "@/components/priority";
import { TOP_N } from "@/lib/priority";
import { fmtWhen } from "@/lib/sources";
import { type AdminTopic, type EnrichRun, freshness, getAdminTopics, getEnrichRuns, getEvidenceCounts, getQueue, QUEUE_SORTS, type QueueSort } from "@/lib/topics-admin";
import { FreshBadge, Span } from "./review-bits";
import { EnrichForm } from "../run-controls";
import { StatusBadge } from "../run-views";
import { getAreas } from "@/lib/areas";
import { AddTopicButton } from "./add-topic";
import { EditableRow, TopicList } from "./forms";
import { Done, ReviewModal, reviewHref } from "./review-modal";
import { JumpBar, SectionHeader } from "./sections";
import { TopicsSubnav } from "./subnav";

export const metadata = { title: "Topics" };

const Loading = () => <p className="text-sm text-stone-400">Loading…</p>;

export default function TopicsAdminPage({ searchParams }: PageProps<"/admin/topics">) {
  return (
    <Suspense fallback={<Loading />}>
      <TopicsAdmin searchParams={searchParams} />
    </Suspense>
  );
}

async function TopicsAdmin({ searchParams }: { searchParams: PageProps<"/admin/topics">["searchParams"] }) {
  const sp = await searchParams;
  const sort = (QUEUE_SORTS.find((o) => o.v === sp.sort)?.v ?? "default") as QueueSort;
  const reviewId = typeof sp.review === "string" && /^\d+$/.test(sp.review) ? Number(sp.review) : null;
  const query = typeof sp.q === "string" && sp.q.trim() ? sp.q : null;
  const done = typeof sp.done === "string" ? sp.done : null;
  const [topics, { rows: proposals, total }, ev, runs, areas] = await Promise.all([getAdminTopics(), getQueue(1000, sort),
    getEvidenceCounts(), getEnrichRuns(), getAreas()]);
  const areaOpts = areas.map((a) => ({ area_id: a.area_id, title: a.title }));
  const areaTitle = new Map(areas.map((a) => [a.area_id, a.title]));
  const groupingTodo = topics.filter((t) => !t.hidden && (!t.area_id || t.grouping_by === "proposed")).length;
  const enriching = runs.some((r) => r.status === "running" && !r.finished_at);
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const titleOf = (id: string | null | undefined) => options.find((o) => o.id === id)?.title ?? id ?? "";
  const ranked = topics.filter((t) => t.score && t.status !== "closed");
  const rest = topics.filter((t) => !t.score || t.status === "closed");
  const sortHref = (v: QueueSort) => `/admin/topics${v === "default" ? "" : `?sort=${v}`}#review`;

  const queueItems: FilterItem[] = proposals.map((p) => {
    const m = p.payload.model;
    const f = freshness(p.last ?? p.payload.project?.last);
    const rec = m?.action ?? "none";
    const bar = rec === "merge" ? "border-l-sky-500" : rec === "create" ? "border-l-emerald-500" : rec === "reject" ? "border-l-stone-400" : "border-l-amber-400";
    return {
      key: String(p.id), text: `${p.title ?? ""} ${p.topic_id} ${p.boards.join(" ")} ${m?.title ?? ""} ${titleOf(m?.into)}`,
      tags: [rec, f, ...(rec === "none" ? [] : ["ai"])],
      node: (
        <Link href={reviewHref(p.id, sort)} scroll={false} className={`flex items-center gap-3 border-l-4 ${bar} px-3 py-2.5 hover:bg-amber-50/70`}>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-medium">{p.title ?? p.topic_id}</span>
              <code className="text-xs text-stone-500">{p.topic_id}</code>
              <FreshBadge last={p.last ?? p.payload.project?.last ?? null} />
              {p.payload.project && <span className="rounded bg-stone-100 px-1.5 text-[11px] font-medium text-stone-700">development project</span>}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 text-xs text-stone-500">
              <span>{p.payload.mentions ?? 0} mention{p.payload.mentions === 1 ? "" : "s"} in {p.payload.documents ?? 0} document{p.payload.documents === 1 ? "" : "s"}</span>
              <Span first={p.first} last={p.last} />
              {p.boards.length > 0 && <span className="text-stone-400">{p.boards.join(", ")}</span>}
            </div>
            <p className="text-xs">
              {m ? (
                <span className={`rounded px-1.5 py-0.5 font-medium ${rec === "merge" ? "bg-sky-100 text-sky-900" : rec === "create" ? "bg-emerald-100 text-emerald-900" : "bg-stone-100 text-stone-700"}`}>
                  AI: {rec === "merge" ? `merge into ${titleOf(m.into)}` : rec === "create" ? `create “${m.title}”` : "not a topic"}</span>
              ) : p.payload.suggested ? (
                <span className="text-stone-500">looks like {titleOf(p.payload.suggested)} ({Math.round(100 * (p.payload.suggested_score ?? 0))}%) · no recommendation yet</span>
              ) : <span className="text-stone-400">no recommendation yet</span>}
              {m?.reason ? <span className="text-stone-500"> · {m.reason}</span> : null}
            </p>
          </div>
          <span className="shrink-0 rounded-md bg-amber-600 px-3 py-1 text-sm font-medium text-white">Review →</span>
        </Link>
      ),
    };
  });
  const queueFilters: FilterDef[] = [
    { id: "merge", label: "AI: merge", tag: "merge", tone: "active" }, { id: "create", label: "AI: create", tag: "create", tone: "done" },
    { id: "reject", label: "AI: not a topic", tag: "reject", tone: "quiet" }, { id: "none", label: "No recommendation", tag: "none", tone: "attention" },
    { id: "stale", label: "Stale", tag: "stale", tone: "open" }, { id: "recent", label: "Recent", tag: "recent", tone: "done" },
  ];

  const topicItems = (rows: AdminTopic[]): FilterItem[] => rows.map((t) => {
    const s = t.score;
    const { score: _score, ...values } = t;
    return {
      key: t.topic_id, text: `${t.title} ${t.topic_id} ${t.aliases.join(" ")} ${areaTitle.get(t.area_id ?? "") ?? ""}`,
      tags: [...(s && s.rank <= TOP_N ? ["five"] : []), ...(t.area_id ? [] : ["noarea"]), ...(t.has_summary ? [] : ["nosummary"]), ...(t.to_judge > 0 ? ["judge"] : []),
        ...(t.featured ? ["featured"] : []), ...(t.origin === "admin" ? ["mine"] : []), ...(t.hidden ? ["hidden"] : [])],
      node: (
        <EditableRow t={values} areas={areaOpts} highlight={!!s && s.rank <= TOP_N}
          footer={<Link href={`/topics/${t.topic_id}`} className="text-sm text-[var(--brand)] hover:underline">Open the topic page →</Link>}
          summary={<>
            <span className="tabular-nums text-stone-500">{s ? s.rank : "–"}</span>
            <span className="min-w-0">
              <span className="font-medium">{t.title}</span>{" "}
              {t.origin === "admin" && <span className="rounded bg-violet-50 px-1.5 text-xs text-violet-900">added by you</span>}{" "}
              {t.featured && <span className="rounded bg-violet-100 px-1.5 text-xs text-violet-900">featured</span>}{" "}
              {t.hidden && <span className="rounded bg-stone-100 px-1.5 text-xs text-stone-600">hidden</span>}{" "}
              {!t.has_summary && <span className="rounded bg-stone-100 px-1.5 text-xs text-stone-500" title="No written topic summary yet">no summary</span>}
              {t.boost_expired && <span className="rounded bg-amber-50 px-1.5 text-xs text-amber-800">boost ended {t.boost_until}</span>}{" "}
              {t.to_judge > 0 && <span className="rounded bg-sky-50 px-1.5 text-xs text-sky-900">{t.to_judge} to judge</span>}
              <span className="block truncate text-xs text-stone-500">{t.topic_id}{t.area_id ? ` · ${areaTitle.get(t.area_id) ?? t.area_id}` : " · no area"}{t.aliases.length ? ` · also ${t.aliases.join(", ")}` : ""}</span>
            </span>
            <span className="hidden md:block">{s ? <HeatBadge heat={s.heat} score={s.score} /> : <span className="text-xs text-stone-400">not ranked</span>}</span>
            <span className="hidden text-xs tabular-nums text-stone-500 md:block">
              {s ? <>base {s.base_score}{t.boost && !t.boost_expired ? <span className="text-violet-800"> +{t.boost}</span> : null}
                {s.interest ? <span className="text-sky-800" title={`${s.readers_14d} readers in 14 days`}> +{s.interest} readers</span> : null}</> : null}
            </span>
            <span className="text-right text-xs text-stone-500">{s ? `${s.meetings} mtg · ${s.documents} doc` : ""}</span>
          </>} />
      ),
    };
  });
  const topicFilters: FilterDef[] = [
    { id: "five", label: `Southborough Five`, tag: "five", tone: "attention" }, { id: "noarea", label: "No area", tag: "noarea", tone: "open" },
    { id: "nosummary", label: "No summary", tag: "nosummary", tone: "quiet" }, { id: "judge", label: "Matches to judge", tag: "judge", tone: "active" },
    { id: "featured", label: "Featured", tag: "featured", tone: "quiet" }, { id: "mine", label: "Added by you", tag: "mine", tone: "quiet" },
  ];

  return (
    <div className="space-y-8">
      <TopicList options={options} />
      {done && reviewId === null && <Done message={done} />}
      {reviewId !== null && (
        <Suspense fallback={<RouteModal closeHref={reviewHref(null, sort)} title="Opening the review…"><p className="text-sm text-stone-500">Gathering the research…</p></RouteModal>}>
          <ReviewModal id={reviewId} sort={sort} query={query} done={done} />
        </Suspense>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TopicsSubnav current="main" badges={{ main: total, grouping: groupingTodo }} />
          <div className="flex flex-wrap items-center gap-2">
            {proposals[0] && (
              <Link href={reviewHref(proposals[0].id, sort)} scroll={false}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700">
                Start reviewing · {total} waiting →
              </Link>
            )}
            <AddTopicButton options={options} areas={areaOpts} />
          </div>
        </div>
        <p className="text-sm text-stone-600">
          {topics.length} topics from {ev.meeting_items.toLocaleString()} meeting items, {ev.cards.toLocaleString()} document-card mentions
          and {ev.sweeps.toLocaleString()} matches found in {ev.passages.toLocaleString()} document passages.
          {ev.to_judge > 0 && <> <strong>{ev.to_judge} matched passages are waiting to be judged</strong> (ask Claude to &ldquo;judge the topic matches&rdquo;).</>}
        </p>
        <JumpBar items={[
          { id: "review", tone: "review", label: "Review queue", n: total }, { id: "ranking", tone: "ranking", label: "Ranking", n: ranked.length },
          { id: "closed", tone: "closed", label: "Closed and hidden", n: rest.length }, { id: "enrichment", tone: "enrich", label: "Enrichment" },
        ]} />
      </div>

      <section className="space-y-3">
        <SectionHeader id="review" tone="review" title="Review queue" count={`${total} waiting`}
          actions={proposals[0] && <Link href={reviewHref(proposals[0].id, sort)} scroll={false} className="rounded-md bg-amber-600 px-3 py-1 text-sm font-medium text-white hover:bg-amber-700">Start with the first →</Link>}>
          Topic ids the AI made up that don&apos;t match a topic yet. Open one to <strong>research</strong> it (its documents, the topics it might belong to, newer records),
          then <strong>merge</strong> it, <strong>create</strong> it or mark it <strong>not a topic</strong>. Deciding opens the next one.
        </SectionHeader>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-stone-500">Order:</span>
          {QUEUE_SORTS.map((o) => o.v === sort
            ? <span key={o.v} className="rounded-md bg-stone-800 px-2 py-0.5 text-white">{o.label}</span>
            : <Link key={o.v} href={sortHref(o.v)} className="rounded-md border border-stone-300 bg-white px-2 py-0.5 hover:bg-stone-50">{o.label}</Link>)}
        </div>
        {proposals.length
          ? <FilterList items={queueItems} filters={queueFilters} placeholder="Search the queue…" empty="Nothing in the queue matches." />
          : <p className="rounded-lg border border-dashed border-emerald-300 bg-emerald-50/50 p-4 text-sm text-emerald-900">✓ The queue is empty.</p>}
      </section>

      <section className="space-y-3">
        <SectionHeader id="ranking" tone="ranking" title="Ranking" count={`${ranked.length} topics`}>
          The first {TOP_N} are the Southborough Five. Open a topic to edit it, boost it or merge it.
        </SectionHeader>
        <FilterList items={topicItems(ranked)} filters={topicFilters} placeholder="Search topics…" empty="No topic matches." />
      </section>

      {rest.length > 0 && (
        <section className="space-y-3">
          <SectionHeader id="closed" tone="closed" title="Closed and hidden" count={`${rest.length} topics`} />
          <FilterList items={topicItems(rest)} filters={[]} placeholder="Search closed and hidden topics…" />
        </section>
      )}

      <section className="space-y-3">
        <SectionHeader id="enrichment" tone="enrich" title="Enrichment">
          Runs by itself after every daily collection (summaries, matching, ranking). Run it here after adding search terms to a topic, or to judge waiting matches with the API.
        </SectionHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-stone-200 bg-white p-4"><EnrichForm busy={enriching} provider={process.env.AI_PROFILES ? `fallback list (${process.env.AI_PROFILES})` : process.env.AI_PROVIDER ?? null} /></div>
          <div className="rounded-lg border border-stone-200 bg-white p-4">
            <h3 className="text-sm font-semibold">Recent enrichment runs</h3>
            {runs.length ? <ul className="mt-2 space-y-2">{runs.map((r) => <EnrichRunRow key={r.id} r={r} />)}</ul>
              : <p className="mt-2 text-sm text-stone-500">None yet.</p>}
          </div>
        </div>
      </section>
    </div>
  );
}

const COUNT_LABEL: Record<string, string> = {
  summaries: "summaries", documents_indexed: "documents indexed", new_matches: "new matches", judged: "passages judged",
  evidence_added: "evidence added", topics_ranked: "topics ranked",
};

function EnrichRunRow({ r }: { r: EnrichRun }) {
  const counts = Object.entries(r.counts ?? {}).filter(([, n]) => n).map(([k, n]) => `${n} ${COUNT_LABEL[k] ?? k}`);
  return (
    <li className="text-sm">
      <Link href={`/admin/runs/${r.id}`} className="font-medium hover:underline">{fmtWhen(r.started_at)}</Link>{" "}
      <StatusBadge status={r.status} />
      <span className="text-stone-500"> · {r.started_by === "schedule" ? "nightly" : r.started_by ?? "by hand"}</span>
      {counts.length > 0 && <span className="block text-xs text-stone-500">{counts.join(" · ")}</span>}
    </li>
  );
}
