import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { freshness, getAdminTopics, getProposalResearch, QUEUE_SORTS, type QueueSort, type ResearchMention } from "@/lib/topics-admin";
import { MergeIntoButton, ProposalActions, TopicList } from "../../forms";
import { ago, FreshBadge, Snippet, Span } from "../../review-bits";

export const metadata = { title: "Review a topic" };

export default function ReviewItemPage({ params, searchParams }: PageProps<"/admin/topics/review/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <ReviewItem params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const card = "rounded-lg border border-stone-200 bg-white";
const h2 = "text-base font-semibold";

async function ReviewItem({ params, searchParams }: {
  params: PageProps<"/admin/topics/review/[id]">["params"]; searchParams: PageProps<"/admin/topics/review/[id]">["searchParams"];
}) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const query = typeof sp.q === "string" ? sp.q : null;
  if (!Number.isInteger(id)) notFound();
  const sort = (QUEUE_SORTS.find((o) => o.v === sp.sort)?.v ?? "default") as QueueSort;
  const [r, topics] = await Promise.all([getProposalResearch(id, query, sort), getAdminTopics()]);
  if (!r) notFound();
  const { p, nav } = r;
  const keep = sort === "default" ? "" : `?sort=${sort}`;
  const item = (n: number) => `/admin/topics/review/${n}${keep}`;
  const queue = `/admin/topics${keep}#review`;
  const next = nav?.next ? item(nav.next) : queue;
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title })).sort((a, b) => a.title.localeCompare(b.title));
  const titleOf = (tid: string | null | undefined) => (tid && options.find((o) => o.id === tid)?.title) ?? tid ?? undefined;
  const fresh = freshness(r.last);
  // Newer words elsewhere: the latest date in the search results, if it is later than the evidence.
  const latestHit = [...r.meetingHits, ...r.docHits].map((h) => h.date).filter((d): d is string => !!d).sort().at(-1) ?? null;
  const newerElsewhere = latestHit && (!r.last || latestHit > r.last) ? latestHit : null;
  const byDoc = groupByDocument(r.mentions);
  const model = p.payload.model;
  const suggested = model?.action === "merge" ? model.into : p.kind === "merge" ? p.target_id : null;

  return (
    <div className="space-y-6">
      <TopicList options={options} />
      <nav className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <Link href={queue} className="text-[var(--brand)] hover:underline">← Review queue</Link>
        {nav && (
          <span className="flex items-center gap-3 text-stone-500">
            {nav.prev ? <Link href={item(nav.prev)} className="hover:underline">← Previous</Link> : <span className="text-stone-300">← Previous</span>}
            <span>{nav.pos} of {nav.total}</span>
            {nav.next ? <Link href={item(nav.next)} className="hover:underline">Next →</Link> : <span className="text-stone-300">Next →</span>}
          </span>
        )}
      </nav>

      <header className="space-y-1">
        <h2 className="text-xl font-semibold">{p.title ?? p.topic_id}</h2>
        <p className="text-xs text-stone-500"><code>{p.topic_id}</code> · queued {p.created_at} by {p.proposed_by}</p>
      </header>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="First came up" value={r.first ?? "–"} sub={r.first ? ago(r.first) : ""} />
        <Fact label="Last came up" value={r.last ?? "–"} sub={<>{ago(r.last)} <FreshBadge last={r.last} /></>} />
        <Fact label="Evidence" value={`${r.mentions.length} mention${r.mentions.length === 1 ? "" : "s"}`} sub={`in ${r.documents} document${r.documents === 1 ? "" : "s"}`} />
        <Fact label="Newer mentions of the words" value={newerElsewhere ?? "none"} sub={newerElsewhere ? `${ago(newerElsewhere)}, see below` : "nothing later than the evidence"} />
      </dl>

      <Guidance fresh={fresh} last={r.last} newer={newerElsewhere} filedUnder={r.filedUnder} titleOf={titleOf} />

      {p.status !== "pending" ? (
        <div className={`${card} flex flex-wrap items-center justify-between gap-3 p-4`}>
          <span className="text-sm">Already decided: <strong>{p.status === "approved" ? "merged or created" : "not a topic"}</strong>.</span>
          <Link href={next} className="rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white">Next item →</Link>
        </div>
      ) : (
        <section className={`${card} space-y-2 p-4`}>
          <h3 className={h2}>Decide</h3>
          {model && (
            <p className="text-sm text-sky-900">
              AI recommends: <strong>{model.action === "merge" ? `merge into ${titleOf(model.into)}` : model.action === "create" ? `create “${model.title}”` : "not a topic"}</strong>
              {model.reason ? ` · ${model.reason}` : ""}
            </p>
          )}
          <ProposalActions id={p.id} next={next} suggested={suggested}
            title={model?.action === "create" && model.title ? model.title : p.title ?? p.topic_id} />
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <section className="space-y-3">
          <h3 className={h2}>Where it came up <span className="text-sm font-normal text-stone-500">(newest first)</span></h3>
          {byDoc.length ? byDoc.map((d) => (
            <article key={d.key} className={`${card} space-y-2 p-3`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                {d.url ? <a href={d.url} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] hover:underline">{d.title} ↗</a>
                  : <span className="font-medium">{d.title}</span>}
                <span className="text-xs text-stone-500">{d.date ?? "no date"}{d.doc_type ? ` · ${d.doc_type}` : ""}</span>
              </div>
              {d.headline && <p className="text-sm text-stone-600">{d.headline}</p>}
              <ul className="space-y-1.5 border-l-2 border-stone-100 pl-3">
                {d.items.map((m) => (
                  <li key={m.ref} className="text-sm">
                    <span className="font-medium">{m.title}</span>
                    {m.board && <span className="text-xs text-stone-500"> · {m.board}</span>}
                    {m.page && d.url && <> · <a href={`${d.url}#page=${m.page}`} target="_blank" rel="noreferrer" className="text-xs text-[var(--brand)] hover:underline">p. {m.page}</a></>}
                    {m.quote && <q className="block text-xs italic text-stone-600">{m.quote}</q>}
                  </li>
                ))}
              </ul>
            </article>
          )) : <p className="text-sm text-stone-500">No evidence left (it may have been merged away).</p>}
        </section>

        <section className="space-y-3">
          <h3 className={h2}>Topics it might belong to</h3>
          <p className="text-xs text-stone-500">The suggested topics, and topics with evidence on the same pages. Compare their dates: a merge target should cover the same thing, not just the same report.</p>
          {r.related.length ? r.related.map((t) => (
            <article key={t.topic_id} className={`${card} space-y-1.5 p-3`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/topics/${t.topic_id}`} target="_blank" className="font-medium text-[var(--brand)] hover:underline">{t.title} ↗</Link>
                <FreshBadge last={t.last} />
              </div>
              <p className="text-xs text-stone-500">
                <code>{t.topic_id}</code> · {t.mentions} mention{t.mentions === 1 ? "" : "s"} · <Span first={t.first} last={t.last} />
                {t.status !== "open" && ` · ${t.status}`}{t.hidden && " · hidden"}
              </p>
              {t.why.length > 0 && <p className="text-xs text-emerald-800">{t.why.join(" · ")}</p>}
              {t.brief && <p className="text-sm text-stone-600">{t.brief}</p>}
              {p.status === "pending" && <MergeIntoButton id={p.id} into={t.topic_id} next={next} />}
            </article>
          )) : <p className="text-sm text-stone-500">No topic shares its documents. If the search below finds nothing filed elsewhere either, it is either new or not a topic.</p>}
        </section>
      </div>

      <section className="space-y-3">
        <h3 className={h2}>Search everything for it</h3>
        <form className="flex flex-wrap items-center gap-2" action={`/admin/topics/review/${p.id}`}>
          {sort !== "default" && <input type="hidden" name="sort" value={sort} />}
          <input name="q" defaultValue={r.terms} className="w-full max-w-md rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm" aria-label="Search words" />
          <button className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium">Search</button>
          <span className="text-xs text-stone-500">Meeting summaries and every stored document page. Use &quot;quotes&quot; for a phrase, or try another name for it.</span>
        </form>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">In meeting summaries <span className="font-normal text-stone-500">({r.meetingHits.length}{r.meetingHits.length === 15 ? "+" : ""})</span></h4>
            {r.meetingHits.length ? (
              <ul className={`${card} divide-y divide-stone-100`}>
                {r.meetingHits.map((h, i) => (
                  <li key={i} className="space-y-0.5 p-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <Link href={h.href} target="_blank" className="font-medium text-[var(--brand)] hover:underline">{h.title}</Link>
                      <span className="text-xs text-stone-500">{h.date} · {h.board}</span>
                    </div>
                    {h.topic_id && <p className="text-xs text-emerald-800">filed under <Link href={`/topics/${h.topic_id}`} target="_blank" className="underline">{h.topic_title ?? h.topic_id}</Link></p>}
                    {h.snippet && <p className="text-xs text-stone-600">{h.snippet}</p>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-stone-500">No meeting has discussed it in those words.</p>}
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">In documents <span className="font-normal text-stone-500">({r.docHits.length}{r.docHits.length === 15 ? "+" : ""}, best page of each)</span></h4>
            {r.docHits.length ? (
              <ul className={`${card} divide-y divide-stone-100`}>
                {r.docHits.map((h, i) => (
                  <li key={i} className="space-y-0.5 p-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <a href={h.href} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] hover:underline">{h.title} ↗</a>
                      <span className="text-xs text-stone-500">{h.date ?? "no date"}{h.board ? ` · ${h.board}` : ""}</span>
                    </div>
                    {h.topic_id && <p className="text-xs text-emerald-800">this page is evidence for <Link href={`/topics/${h.topic_id}`} target="_blank" className="underline">{h.topic_title ?? h.topic_id}</Link></p>}
                    <p className="text-xs text-stone-600"><Snippet text={h.snippet} /></p>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-stone-500">No document page uses those words.</p>}
          </div>
        </div>
      </section>
    </div>
  );
}

function Fact({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className={`${card} p-3`}>
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {sub && <dd className="text-xs text-stone-500">{sub}</dd>}
    </div>
  );
}

/** A plain reading of the dates, so the decision starts from what the record says. */
function Guidance({ fresh, last, newer, filedUnder, titleOf }: {
  fresh: ReturnType<typeof freshness>; last: string | null; newer: string | null;
  filedUnder: { topic_id: string; title: string; n: number }[]; titleOf: (t: string) => string | undefined;
}) {
  const lines: React.ReactNode[] = [];
  // One stray page is noise; two or more records filed the same way is a real hint.
  if (filedUnder[0]?.n >= 2) {
    const top = filedUnder[0];
    lines.push(<>Records that use its words are already filed under <strong>{titleOf(top.topic_id) ?? top.title}</strong> ({top.n}
      {filedUnder.length > 1 ? `, and ${filedUnder.length - 1} other topic${filedUnder.length > 2 ? "s" : ""}` : ""}): if that is the same matter, merge into it.</>);
  }
  if (fresh === "stale" && !newer) lines.push(<>Nothing since {last?.slice(0, 4)}, and no newer record uses the words: most likely history, not a live topic. <strong>Not a topic</strong>, unless a current topic carries it on.</>);
  else if (fresh === "stale" && newer) lines.push(<>Its own evidence stops in {last?.slice(0, 4)}, but the words come up as late as {newer}. Check the newer records below before deciding.</>);
  else if (fresh === "quiet" && newer) lines.push(<>Its own evidence is quiet since {last}, but the words come up as late as {newer}. Check the newer records below: it may live on under another topic.</>);
  else if (fresh === "quiet") lines.push(<>Quiet since {last}. Worth a topic only if it is expected back (a phase two, a vote ahead).</>);
  else if (fresh === "recent") lines.push(<>Came up {ago(last)}. If no topic below covers it, it is a good candidate for a new topic.</>);
  if (!lines.length) return null;
  return (
    <ul className="list-disc space-y-1 rounded-lg bg-stone-50 py-3 pl-8 pr-4 text-sm text-stone-700">
      {lines.map((l, i) => <li key={i}>{l}</li>)}
    </ul>
  );
}

function groupByDocument(mentions: ResearchMention[]) {
  const out = new Map<string, { key: string; title: string; url: string | null; date: string | null; doc_type: string | null;
    headline: string | null; items: ResearchMention[] }>();
  for (const m of mentions) {
    const key = m.document_id ? `d${m.document_id}` : m.ref;
    const g = out.get(key) ?? { key, title: m.doc_title ?? m.title ?? m.ref, url: m.url, date: m.date, doc_type: m.doc_type, headline: m.headline, items: [] };
    g.items.push(m);
    out.set(key, g);
  }
  return [...out.values()];
}
