import Link from "next/link";
import { Suspense } from "react";
import { HeatBadge } from "@/components/priority";
import { TOP_N } from "@/lib/priority";
import { fmtWhen } from "@/lib/sources";
import { type AdminTopic, type EnrichRun, getAdminTopics, getEnrichRuns, getEvidenceCounts, getQueue, QUEUE_SORTS, type QueueSort } from "@/lib/topics-admin";
import { FreshBadge, Span } from "./review-bits";
import { EnrichForm } from "../run-controls";
import { StatusBadge } from "../run-views";
import { getAreas } from "@/lib/areas";
import { EditableRow, ProposalActions, TopicForm, TopicList } from "./forms";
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
  const all = sp.proposals === "all";
  const sort = (QUEUE_SORTS.find((o) => o.v === sp.sort)?.v ?? "default") as QueueSort;
  const queueHref = (o: { all?: boolean; sort?: QueueSort }) => {
    const u = new URLSearchParams();
    if (o.all ?? all) u.set("proposals", "all");
    if ((o.sort ?? sort) !== "default") u.set("sort", o.sort ?? sort);
    return `/admin/topics${u.size ? `?${u}` : ""}#review`;
  };
  const [topics, { rows: proposals, total }, ev, runs, areas] = await Promise.all([getAdminTopics(), getQueue(all ? 1000 : 40, sort),
    getEvidenceCounts(), getEnrichRuns(), getAreas()]);
  const areaOpts = areas.map((a) => ({ area_id: a.area_id, title: a.title }));
  const areaTitle = new Map(areas.map((a) => [a.area_id, a.title]));
  const proposedGroups = topics.filter((t) => t.grouping_by === "proposed").length;
  const enriching = runs.some((r) => r.status === "running" && !r.finished_at);
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const ranked = topics.filter((t) => t.score && t.status !== "closed");
  const rest = topics.filter((t) => !t.score || t.status === "closed");

  return (
    <div className="space-y-10">
      <TopicsSubnav current="main" note={proposedGroups > 0 && (
        <Link href="/admin/topics/grouping" className="text-sky-900 hover:underline">{proposedGroups} proposed groupings to confirm →</Link>)} />
      <section className="space-y-2">
        <p className="text-sm text-stone-600">
          {topics.length} topics from {ev.meeting_items.toLocaleString()} meeting items, {ev.cards.toLocaleString()} document-card mentions
          and {ev.sweeps.toLocaleString()} matches found by searching {ev.passages.toLocaleString()} document passages.
          {ev.to_judge > 0 && <> <strong>{ev.to_judge} matched passages are waiting to be judged</strong> (ask Claude to &ldquo;judge the topic matches&rdquo;).</>}
          The ranking is the one the site shows: evidence first, then any editor&apos;s priority you set here.
          Every boost and feature is labeled on the site. See <code>docs/enrichment-design.md</code> §4.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Enrichment</h2>
        <p className="text-sm text-stone-600">
          Runs by itself after every daily collection (summaries, matching, ranking). Run it here after adding search terms
          to a topic, or to judge waiting matches with the API.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-stone-200 bg-white p-4"><EnrichForm busy={enriching} provider={process.env.AI_PROVIDER ?? null} /></div>
          <div className="rounded-lg border border-stone-200 bg-white p-4">
            <h3 className="text-sm font-semibold">Recent enrichment runs</h3>
            {runs.length ? <ul className="mt-2 space-y-2">{runs.map((r) => <EnrichRunRow key={r.id} r={r} />)}</ul>
              : <p className="mt-2 text-sm text-stone-500">None yet.</p>}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Add a topic</h2>
        <p className="text-sm text-stone-600">
          For something residents follow that the AI hasn&apos;t picked out yet. Check the ranking below first: it may already exist under another name. From now on every new meeting
          summary and document card is offered it, with the brief and search terms. To search what&apos;s already stored,
          ask Claude to &ldquo;find everything on &lt;topic&gt;&rdquo; (the town-refresh skill).
        </p>
        <TopicList options={options} />
        <div className="rounded-lg border border-stone-200 bg-white p-4"><TopicForm areas={areaOpts} /></div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold" id="review">Review queue <span className="text-sm font-normal text-stone-500">({total} waiting)</span></h2>
        <p className="text-sm text-stone-600">
          Topic ids the AI made up while reading documents that don&apos;t match a topic yet. <strong>Merge</strong> one into the topic it
          belongs to (its evidence then counts there), <strong>create</strong> it as a new topic, or mark it <strong>not a topic</strong>.
          Suggestions are by name only; check before merging. <strong>Research</strong> opens one item with its documents, the topics it
          might belong to and newer records that use its words, then steps through the queue. Items marked <em>stale</em> have
          nothing in over three years and are usually not topics.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-stone-500">Sort:</span>
          {QUEUE_SORTS.map((o) => o.v === sort
            ? <span key={o.v} className="rounded-md bg-stone-800 px-2 py-0.5 text-white">{o.label}</span>
            : <Link key={o.v} href={queueHref({ sort: o.v })} className="rounded-md border border-stone-300 bg-white px-2 py-0.5 hover:bg-stone-50">{o.label}</Link>)}
        </div>
        {proposals.length ? (
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
            {proposals.map((p) => (
              <li key={p.id} className="space-y-2 p-3">
                <div className="flex items-start gap-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
                  <Link href={`/admin/topics/review/${p.id}${sort === "default" ? "" : `?sort=${sort}`}`} className="font-medium hover:underline">{p.title ?? p.topic_id}</Link>
                  <code className="text-xs text-stone-500">{p.topic_id}</code>
                  <FreshBadge last={p.last} />
                  <span className="text-xs text-stone-500">
                    {p.payload.mentions ?? 0} mentions in {p.payload.documents ?? 0} document{p.payload.documents === 1 ? "" : "s"} · </span>
                  <Span first={p.first} last={p.last} />
                  {p.boards.length > 0 && <span className="text-xs text-stone-400">{p.boards.join(", ")}</span>}
                  {p.payload.model && (
                    <span className="block w-full text-xs text-sky-900">
                      AI recommends: <strong>{p.payload.model.action === "merge" ? `merge into ${options.find((o) => o.id === p.payload.model?.into)?.title ?? p.payload.model.into}`
                        : p.payload.model.action === "create" ? `create “${p.payload.model.title}”` : "not a topic"}</strong>
                      {p.payload.model.reason ? ` · ${p.payload.model.reason}` : ""}
                    </span>
                  )}
                  {!p.payload.model && p.payload.suggested && (
                    <span className={`text-xs ${p.kind === "merge" ? "text-emerald-800" : "text-stone-400"}`}>
                      looks like {options.find((o) => o.id === p.payload.suggested)?.title ?? p.payload.suggested} ({Math.round(100 * (p.payload.suggested_score ?? 0))}%)
                    </span>
                  )}
                </div>
                <Link href={`/admin/topics/review/${p.id}${sort === "default" ? "" : `?sort=${sort}`}`} className="shrink-0 rounded-md border border-stone-300 px-2 py-0.5 text-sm text-[var(--brand)] hover:bg-stone-50">Research →</Link>
                </div>
                <ProposalActions id={p.id} title={p.payload.model?.action === "create" && p.payload.model.title ? p.payload.model.title : p.title ?? p.topic_id}
                  suggested={p.payload.model?.action === "merge" ? p.payload.model.into : p.kind === "merge" ? p.target_id : null} />
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-stone-500">Nothing waiting.</p>}
        {!all && total > proposals.length && (
          <Link href={queueHref({ all: true })} className="text-sm text-[var(--brand)] hover:underline">Show all {total}</Link>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Ranking</h2>
        <p className="text-sm text-stone-600">The first {TOP_N} are the Southborough Five. Open a topic to edit it, boost it or merge it.</p>
        <TopicTable rows={ranked} areas={areaOpts} areaTitle={areaTitle} />
      </section>

      {rest.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Closed and hidden</h2>
          <TopicTable rows={rest} areas={areaOpts} areaTitle={areaTitle} />
        </section>
      )}
    </div>
  );
}

function TopicTable({ rows, areas, areaTitle }: { rows: AdminTopic[]; areas: { area_id: string; title: string }[]; areaTitle: Map<string, string> }) {
  return (
    <div className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
      {rows.map((t) => {
        const s = t.score;
        const { score: _score, ...values } = t;
        return (
          <EditableRow key={t.topic_id} t={values} areas={areas} highlight={!!s && s.rank <= TOP_N}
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
        );
      })}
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
