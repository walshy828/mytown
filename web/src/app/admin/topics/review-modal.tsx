import Link from "next/link";
import { RouteModal } from "@/components/modal";
import { freshness, getAdminTopics, getProposalResearch, type ProjectProposal, type QueueSort, type ResearchMention } from "@/lib/topics-admin";
import { DecisionBar, MergeIntoButton } from "./review-actions";
import { ago, FreshBadge, Snippet, Span } from "./review-bits";

const card = "rounded-lg border border-stone-200 bg-white";
const h3 = "text-sm font-semibold";

/** The URL of the page with the review modal open on one item. */
export const reviewHref = (id: number | null, sort: QueueSort, q?: string | null) => {
  const u = new URLSearchParams();
  if (id !== null) u.set("review", String(id));
  if (sort !== "default") u.set("sort", sort);
  if (q) u.set("q", q);
  return `/admin/topics${u.size ? `?${u}` : ""}`;
};

/**
 * Review one queued topic id in a modal. Research comes first (what the record says, the topics it could belong to,
 * what else uses its words); the decision bar stays pinned at the bottom, and deciding moves on to the next item.
 */
export async function ReviewModal({ id, sort, query, done }: { id: number; sort: QueueSort; query: string | null; done: string | null }) {
  const [r, topics] = await Promise.all([getProposalResearch(id, query, sort), getAdminTopics()]);
  const close = reviewHref(null, sort);
  if (!r) {
    return <RouteModal closeHref={close} title="That item is no longer in the queue"><p className="text-sm text-stone-600">It may already have been decided. Close this to see the queue.</p></RouteModal>;
  }
  const { p, nav } = r;
  const item = (n: number | null | undefined) => (n ? reviewHref(n, sort) : null);
  const next = nav?.next ? reviewHref(nav.next, sort) : close;
  const options = topics.filter((t) => !t.hidden).map((t) => ({ id: t.topic_id, title: t.title }));
  const titleOf = (tid: string | null | undefined) => (tid && options.find((o) => o.id === tid)?.title) ?? tid ?? undefined;
  const fresh = freshness(r.last);
  const latestHit = [...r.meetingHits, ...r.docHits].map((h) => h.date).filter((d): d is string => !!d).sort().at(-1) ?? null;
  const newerElsewhere = latestHit && (!r.last || latestHit > r.last) ? latestHit : null;
  const byDoc = groupByDocument(r.mentions);
  const model = p.payload.model;
  const mergeInto = model?.action === "merge" ? model.into : p.kind === "merge" ? p.target_id : null;
  const pending = p.status === "pending";
  const pct = nav ? Math.round((100 * nav.pos) / Math.max(nav.total, 1)) : 0;

  const head = (
    <div className="space-y-1">
      {done && <Done message={done} />}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">Review queue</span>
        {nav && <span className="tabular-nums text-stone-600">Item {nav.pos} of {nav.total}</span>}
        <span className="flex items-center gap-1">
          {item(nav?.prev) ? <Link scroll={false} href={item(nav?.prev)!} className="rounded border border-stone-300 bg-white px-2 py-0.5 hover:bg-stone-100">← Previous</Link>
            : <span className="rounded border border-stone-200 px-2 py-0.5 text-stone-300">← Previous</span>}
          {item(nav?.next) ? <Link scroll={false} href={item(nav?.next)!} className="rounded border border-stone-300 bg-white px-2 py-0.5 hover:bg-stone-100">Next →</Link>
            : <span className="rounded border border-stone-200 px-2 py-0.5 text-stone-300">Next →</span>}
        </span>
      </div>
      {nav && <div className="h-1.5 w-full max-w-sm overflow-hidden rounded bg-amber-100"><div className="h-full bg-amber-500" style={{ width: `${pct}%` }} /></div>}
    </div>
  );

  const footer = (
    <DecisionBar key={p.id} id={p.id} next={next} hasNext={!!nav?.next} skipHref={item(nav?.next)} mergeInto={mergeInto} rec={model ?? null}
      decided={pending ? null : p.status === "approved" ? "merged or created" : "not a topic"}
      title={model?.action === "create" && model.title ? model.title : p.title ?? p.topic_id} />
  );

  return (
    <RouteModal closeHref={close} prevHref={item(nav?.prev)} nextHref={item(nav?.next)} scrollKey={p.id} head={head} tone="bg-amber-50"
      title={<>{p.title ?? p.topic_id} <FreshBadge last={r.last} /></>}
      subtitle={<><code>{p.topic_id}</code> · queued {p.created_at} by {p.proposed_by}</>} footer={footer}>
      <div className="space-y-5">
        <ol className="flex flex-wrap gap-2 text-xs" aria-label="Steps">
          <Step n={1} label="Research" note="below" on />
          <Step n={2} label="Compare with existing topics" note="right" on />
          <Step n={3} label="Decide" note="bottom bar" on />
        </ol>

        {model && (
          <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
            <strong>AI recommends: </strong>
            {model.action === "merge" ? `merge into ${titleOf(model.into)}` : model.action === "create" ? `create “${model.title}”` : "not a topic"}
            {model.reason ? <span className="text-sky-900"> — {model.reason}</span> : null}
          </p>
        )}
        {p.payload.project && <ProjectFacts project={p.payload.project} titleOf={titleOf} />}
        <Guidance fresh={fresh} last={r.last ?? p.payload.project?.last ?? null} newer={newerElsewhere} filedUnder={r.filedUnder} titleOf={titleOf} />

        <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="First came up" value={r.first ?? "–"} sub={r.first ? ago(r.first) : ""} />
          <Fact label="Last came up" value={r.last ?? "–"} sub={ago(r.last)} />
          <Fact label="Evidence" value={`${r.mentions.length} mention${r.mentions.length === 1 ? "" : "s"}`} sub={`in ${r.documents} document${r.documents === 1 ? "" : "s"}`} />
          <Fact label="Newer mentions of the words" value={newerElsewhere ?? "none"} sub={newerElsewhere ? `${ago(newerElsewhere)}, see below` : "nothing later than the evidence"} />
        </dl>

        <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
          <section className="space-y-2">
            <h3 className={h3}>1 · Where it came up <span className="font-normal text-stone-500">(newest first)</span></h3>
            {byDoc.length ? byDoc.map((d) => (
              <article key={d.key} className={`${card} space-y-1.5 p-3`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  {d.url ? <a href={d.url} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] hover:underline">{d.title} ↗</a>
                    : <span className="font-medium">{d.title}</span>}
                  <span className="text-xs text-stone-500">{d.date ?? "no date"}{d.doc_type ? ` · ${d.doc_type}` : ""}</span>
                </div>
                {d.headline && <p className="text-sm text-stone-600">{d.headline}</p>}
                <ul className="space-y-1 border-l-2 border-stone-100 pl-3">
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

          <section className="space-y-2">
            <h3 className={h3}>2 · Topics it might belong to</h3>
            <p className="text-xs text-stone-500">Suggested topics, and topics with evidence on the same pages. A merge target should cover the same matter, not just the same report.</p>
            {r.related.length ? r.related.map((t) => (
              <article key={t.topic_id} className={`${card} space-y-1 border-l-4 border-l-sky-300 p-3`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/topics/${t.topic_id}`} target="_blank" className="font-medium text-[var(--brand)] hover:underline">{t.title} ↗</Link>
                  <FreshBadge last={t.last} />
                </div>
                <p className="text-xs text-stone-500">
                  <code>{t.topic_id}</code> · {t.mentions} mention{t.mentions === 1 ? "" : "s"} · <Span first={t.first} last={t.last} />
                  {t.status !== "open" && ` · ${t.status}`}{t.hidden && " · hidden"}
                </p>
                {t.why.length > 0 && <p className="text-xs text-emerald-800">{t.why.join(" · ")}</p>}
                {t.brief && <p className="line-clamp-3 text-sm text-stone-600">{t.brief}</p>}
                {pending && <MergeIntoButton key={p.id} id={p.id} into={t.topic_id} next={next} />}
              </article>
            )) : <p className="text-sm text-stone-500">No topic shares its documents. If the search below finds nothing filed elsewhere either, it is new or not a topic.</p>}
          </section>
        </div>

        <section className="space-y-2">
          <h3 className={h3}>Search everything for it</h3>
          <form key={p.id} className="flex flex-wrap items-center gap-2" action="/admin/topics">
            <input type="hidden" name="review" value={p.id} />
            {sort !== "default" && <input type="hidden" name="sort" value={sort} />}
            <input name="q" defaultValue={r.terms} className="w-full max-w-md rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm" aria-label="Search words" />
            <button className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium">Search</button>
            <span className="text-xs text-stone-500">Meeting summaries and every stored document page. &quot;Quotes&quot; for a phrase, or try another name for it.</span>
          </form>
          <div className="grid gap-5 lg:grid-cols-2">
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
    </RouteModal>
  );
}

/** What the last decision did, shown on whatever opens next. */
export function Done({ message }: { message: string }) {
  return <p role="status" className="text-sm text-emerald-800"><span aria-hidden>✓</span> {message}</p>;
}

/** A development project found on land-use agendas: what the agendas print, and what Create will set up. */
function ProjectFacts({ project: pr, titleOf }: { project: ProjectProposal; titleOf: (t: string) => string | undefined }) {
  const size = pr.units ? `${pr.units} units` : pr.sqft ? `${pr.sqft.toLocaleString()} sq ft` : null;
  return (
    <section className="space-y-2 rounded-lg border border-stone-200 bg-white p-3 text-sm">
      <h3 className={h3}>Development project on land-use agendas</h3>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        <dt className="text-stone-500">Address</dt><dd className="font-medium">{pr.address}{pr.name ? ` (${pr.name})` : ""}</dd>
        <dt className="text-stone-500">Permits</dt><dd>{pr.permits.join(", ")}</dd>
        <dt className="text-stone-500">Boards</dt><dd>{pr.boards.join(", ")}</dd>
        {size && <><dt className="text-stone-500">Size</dt><dd>{size}</dd></>}
        {pr.due && <><dt className="text-stone-500">Decision due</dt><dd>{pr.due}</dd></>}
        <dt className="text-stone-500">Create sets up</dt>
        <dd>area Development{pr.parent_topic_id ? `, under ${titleOf(pr.parent_topic_id) ?? pr.parent_topic_id}` : ""}; searches for {pr.search_terms.map((t) => `“${t}”`).join(", ")}</dd>
      </dl>
      <ul className="space-y-1 border-l-2 border-stone-100 pl-3">
        {pr.sources.map((s) => (
          <li key={`${s.document_id}-${s.page}`}>
            <Link href={`/documents/${s.document_id}${s.page ? `?page=${s.page}` : ""}`} target="_blank" className="text-xs text-[var(--brand)] hover:underline">
              {s.board}{s.date ? `, ${s.date}` : ""}{s.page ? `, p. ${s.page}` : ""}
            </Link>
            <q className="block text-xs italic text-stone-600">{s.line}</q>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Step({ n, label, note, on }: { n: number; label: string; note: string; on?: boolean }) {
  return (
    <li className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 ${on ? "border-stone-300 bg-white" : "border-stone-200 text-stone-400"}`}>
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-stone-800 text-[11px] font-semibold text-white">{n}</span>
      <span className="font-medium">{label}</span><span className="text-stone-400">{note}</span>
    </li>
  );
}

function Fact({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className={`${card} px-3 py-2`}>
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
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
  if (filedUnder[0]?.n >= 2) {
    const top = filedUnder[0];
    lines.push(<>Records that use its words are already filed under <strong>{titleOf(top.topic_id) ?? top.title}</strong> ({top.n}
      {filedUnder.length > 1 ? `, and ${filedUnder.length - 1} other topic${filedUnder.length > 2 ? "s" : ""}` : ""}): if that is the same matter, merge into it.</>);
  }
  if (fresh === "stale" && !newer) lines.push(<>Nothing since {last?.slice(0, 4)}, and no newer record uses the words: most likely history, not a live topic. <strong>Not a topic</strong>, unless a current topic carries it on.</>);
  else if (fresh === "stale" && newer) lines.push(<>Its own evidence stops in {last?.slice(0, 4)}, but the words come up as late as {newer}. Check the newer records below before deciding.</>);
  else if (fresh === "quiet" && newer) lines.push(<>Its own evidence is quiet since {last}, but the words come up as late as {newer}. Check the newer records below: it may live on under another topic.</>);
  else if (fresh === "quiet") lines.push(<>Quiet since {last}. Worth a topic only if it is expected back (a phase two, a vote ahead).</>);
  else if (fresh === "recent") lines.push(<>Came up {ago(last)}. If no topic on the right covers it, it is a good candidate for a new topic.</>);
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
