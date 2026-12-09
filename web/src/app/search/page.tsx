import Link from "next/link";
import { Suspense } from "react";
import { HeatBadge } from "@/components/priority";
import { SearchBox } from "@/components/search-box";
import { firstSentence } from "@/components/topic-bits";
import { Badge, Empty, fmtDate, Loading, PageHeader } from "@/components/ui";
import {
  documentTitle, parseSearch, PER_PAGE, type SearchCounts, type SearchHit, searchCounts, searchHits, searchHref,
  type SearchParams, type SearchTab, searchTopics, strongTopic, type TopicHit,
} from "@/lib/search";
import { getView, type View } from "@/lib/view";

export const metadata = { title: "Search", robots: { index: false, follow: true } };

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <div>
      <PageHeader title="Search" />
      <Suspense fallback={<Loading />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Results({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  const p = parseSearch(await searchParams);
  const box = <SearchBox defaultValue={p.q} large autoFocus={!p.q} />;
  if (!p.q) {
    return (
      <div className="max-w-2xl space-y-4">
        {box}
        <Tips />
      </div>
    );
  }
  const [view, counts, topics, docTitle] = await Promise.all([
    getView(), searchCounts(p), p.doc ? Promise.resolve([] as TopicHit[]) : searchTopics(p.q),
    p.doc ? documentTitle(p.doc) : Promise.resolve(null),
  ]);
  const total = topics.length + counts.meetings + counts.documents;

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">{box}</div>
      {p.doc && (
        <p className="text-sm text-stone-600">
          Only in <span className="font-medium">{docTitle ?? `document ${p.doc}`}</span> ·{" "}
          <Link href={searchHref({ q: p.q })} className="text-[var(--brand)] hover:underline">search everything</Link>
        </p>
      )}
      <Tabs p={p} counts={counts} topics={topics.length} />
      {total === 0 ? (
        <Empty>Nothing matched <strong>{p.q}</strong>. Try fewer words, another spelling, or a broader term.</Empty>
      ) : p.tab === "all" ? (
        <AllTab p={p} counts={counts} topics={topics} view={view} />
      ) : p.tab === "topics" ? (
        <TopicList topics={topics} view={view} />
      ) : (
        <HitList p={p} kind={p.tab} view={view} />
      )}
    </div>
  );
}

function Tabs({ p, counts, topics }: { p: SearchParams; counts: SearchCounts; topics: number }) {
  const tabs: { tab: SearchTab; label: string; n?: number }[] = [
    { tab: "all", label: "All" },
    ...(p.doc ? [] : [{ tab: "topics" as const, label: "Topics", n: topics }]),
    ...(p.doc ? [] : [{ tab: "meetings" as const, label: "Meetings", n: counts.meetings }]),
    { tab: "documents", label: "Documents", n: counts.documents },
  ];
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-200">
      <nav aria-label="Result type" className="-mb-px flex flex-wrap gap-1">
        {tabs.map((t) => {
          const on = p.tab === t.tab;
          return (
            <Link key={t.tab} href={searchHref({ ...p, tab: t.tab, page: 0 })} aria-current={on ? "page" : undefined}
              className={`rounded-t-md border-b-2 px-3 py-1.5 text-sm ${on ? "border-[var(--brand)] font-medium text-stone-900" : "border-transparent text-stone-600 hover:text-stone-900"}`}>
              {t.label}{t.n !== undefined && <span className="ml-1.5 text-stone-400">{t.n.toLocaleString()}</span>}
            </Link>
          );
        })}
      </nav>
      {(p.tab === "meetings" || p.tab === "documents") && (
        <div className="mb-1.5 flex gap-1 text-xs text-stone-500">
          <span className="py-1">Sort:</span>
          {(["best", "newest", "oldest"] as const).map((s) => (
            <Link key={s} href={searchHref({ ...p, sort: s, page: 0 })} aria-current={p.sort === s ? "true" : undefined}
              className={`rounded px-2 py-1 ${p.sort === s ? "bg-stone-200 font-medium text-stone-800" : "hover:bg-stone-100"}`}>
              {s === "best" ? "Best match" : s === "newest" ? "Newest" : "Oldest"}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

async function AllTab({ p, counts, topics, view }: { p: SearchParams; counts: SearchCounts; topics: TopicHit[]; view: View }) {
  const [meetings, documents] = await Promise.all([
    p.doc || !counts.meetings ? null : searchHits(p, "meetings", { limit: 5 }),
    counts.documents ? searchHits(p, "documents", { limit: 6, perDoc: 1 }) : null,
  ]);
  const [best, ...others] = topics;
  const rest = others.filter(strongTopic);
  const hidden = others.length - Math.min(4, rest.length);
  return (
    <div className="space-y-8">
      {best && (
        <section aria-label="Matching topics" className="space-y-2">
          <BestTopic hit={best} view={view} />
          {(rest.length > 0 || hidden > 0) && (
            <p className="text-sm text-stone-600">
              {rest.length > 0 && "Also: "}
              {rest.slice(0, 4).map((h, i) => (
                <span key={h.topic.topic_id}>
                  {i > 0 && " · "}
                  <Link href={`/topics/${h.topic.topic_id}`} className="text-[var(--brand)] hover:underline">{h.topic.title}</Link>
                </span>
              ))}
              {hidden > 0 && <>{rest.length > 0 && " · "}<Link href={searchHref({ q: p.q, tab: "topics" })} className="text-[var(--brand)] hover:underline">
                {rest.length > 0 ? `${hidden} more` : `${hidden} other topic${hidden === 1 ? "" : "s"} mention it`}</Link></>}
            </p>
          )}
        </section>
      )}
      {meetings && meetings.hits.length > 0 && (
        <Block title="Meetings" n={counts.meetings} href={searchHref({ q: p.q, tab: "meetings" })}>
          <Hits hits={meetings.hits} view={view} p={p} />
        </Block>
      )}
      {documents && documents.hits.length > 0 && (
        <Block title="Documents" n={counts.documents} href={searchHref({ q: p.q, tab: "documents", doc: p.doc })}>
          <Hits hits={documents.hits} view={view} p={p} />
        </Block>
      )}
    </div>
  );
}

function Block({ title, n, href, children }: { title: string; n: number; href: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-[var(--brand)]">{title}</h2>
        <Link href={href} className="text-sm text-[var(--brand)] hover:underline">All {n.toLocaleString()} {title.toLowerCase()} →</Link>
      </div>
      {children}
    </section>
  );
}

function why(h: TopicHit) {
  const ev = h.evidence
    ? `${h.evidence} matching item${h.evidence === 1 ? "" : "s"} in its evidence` +
      (h.meetings || h.documents ? ` (${[h.meetings && `${h.meetings} meeting${h.meetings === 1 ? "" : "s"}`, h.documents && `${h.documents} document${h.documents === 1 ? "" : "s"}`].filter(Boolean).join(", ")})` : "")
    : "";
  if (h.name_match) return ev ? `Matches its name · ${ev}` : "Matches its name";
  return ev ? `Found through ${ev}` : "Matches its description";
}

function BestTopic({ hit, view }: { hit: TopicHit; view: View }) {
  const t = hit.topic;
  const blurb = firstSentence(t.data.what_it_is ?? t.brief, 260);
  return (
    <Link href={`/topics/${t.topic_id}`} className="block rounded-lg border border-stone-200 border-l-4 border-l-[var(--accent)] bg-white p-4 hover:border-stone-300">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">Topic</span>
        {t.rank <= 5 ? <Badge tone="red">#{t.rank} of the Southborough Five</Badge> : <Badge>#{t.rank} by priority</Badge>}
        <HeatBadge heat={t.heat} score={view === "research" ? t.score : undefined} />
      </div>
      <h2 className="mt-1.5 text-xl font-semibold text-stone-900">{t.title}</h2>
      {blurb && <p className="mt-1 text-stone-700">{blurb}</p>}
      <p className="mt-2 text-sm text-stone-500">
        {t.meetings} meeting{t.meetings === 1 ? "" : "s"} · {t.documents} document{t.documents === 1 ? "" : "s"}
        {t.last_date && <> · last discussed {fmtDate(t.last_date, { month: "short", day: "numeric", year: "numeric" })}</>}
        {view === "research" && <> · {why(hit)}</>}
      </p>
    </Link>
  );
}

function TopicList({ topics, view }: { topics: TopicHit[]; view: View }) {
  if (!topics.length) return <Empty>No topics matched.</Empty>;
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {topics.map((h) => (
        <li key={h.topic.topic_id} className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/topics/${h.topic.topic_id}`} className="font-medium text-stone-900 hover:underline">{h.topic.title}</Link>
            <HeatBadge heat={h.topic.heat} score={view === "research" ? h.topic.score : undefined} />
            {h.topic.rank <= 5 && <Badge tone="red">#{h.topic.rank} of the Five</Badge>}
          </div>
          {firstSentence(h.topic.data.what_it_is ?? h.topic.brief) && (
            <p className="mt-0.5 text-sm text-stone-600">{firstSentence(h.topic.data.what_it_is ?? h.topic.brief)}</p>
          )}
          <p className="mt-0.5 text-xs text-stone-500">{why(h)}</p>
        </li>
      ))}
    </ul>
  );
}

async function HitList({ p, kind, view }: { p: SearchParams; kind: "meetings" | "documents"; view: View }) {
  // One row per document (its best page) unless we're inside one document, where every matching page is listed.
  const { hits, total } = await searchHits(p, kind, { perDoc: p.doc ? 0 : 1 });
  if (!hits.length) return <Empty>No {kind} matched{p.page ? " on this page" : ""}.</Empty>;
  const pages = Math.ceil(total / PER_PAGE);
  return (
    <div className="space-y-4">
      <Hits hits={hits} view={view} p={p} />
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {p.page > 0 ? <Link href={searchHref({ ...p, page: p.page - 1 })} className="text-[var(--brand)] hover:underline">← Previous</Link> : <span />}
          <span className="text-stone-500">Page {p.page + 1} of {pages}</span>
          {p.page + 1 < pages ? <Link href={searchHref({ ...p, page: p.page + 1 })} className="text-[var(--brand)] hover:underline">Next →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}

const DOC_TYPE: Record<string, string> = {
  card: "summary", "meeting summary": "meeting summary", town_doc: "document", agenda: "agenda", minutes: "minutes",
  packet: "packet", transcript: "video transcript",
};

function hitDate(h: SearchHit) {
  if (!h.date) return null;
  return h.year_only ? h.date.slice(0, 4) : fmtDate(h.date, { month: "short", day: "numeric", year: "numeric" });
}

function Hits({ hits, view, p }: { hits: SearchHit[]; view: View; p: SearchParams }) {
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {hits.map((h) => <Hit key={`${h.kind}:${h.ref}`} h={h} view={view} p={p} />)}
    </ul>
  );
}

function Hit({ h, view, p }: { h: SearchHit; view: View; p: SearchParams }) {
  const isMeeting = h.kind === "meeting";
  const href = isMeeting ? `/meetings/${h.meeting_id}` : h.url ? `${h.url}${h.page ? `#page=${h.page}` : ""}` : null;
  const external = !isMeeting;
  const label = isMeeting ? (h.board ? `${h.board} meeting` : "Meeting") : h.title ?? "Untitled document";
  const type = h.kind === "card" ? "AI summary" : DOC_TYPE[h.doc_type ?? ""] ?? h.doc_type;
  const more = h.kind === "page" && h.doc_hits > 1 && !p.doc;
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
        {hitDate(h) && <span className="text-stone-500">{hitDate(h)}</span>}
        {!isMeeting && h.board && <span className="text-stone-500">· {h.board.replaceAll("-", " ")}</span>}
        {type && <span className="text-xs text-stone-400">{type}</span>}
        {h.page && h.kind === "page" && <span className="text-xs text-stone-400">p. {h.page}</span>}
        {h.locator && <span className="text-xs text-stone-400">at {h.locator}</span>}
        {view === "research" && <span className="ml-auto text-xs tabular-nums text-stone-400">match {h.rank.toFixed(3)}</span>}
      </div>
      <div className="mt-0.5">
        {href ? (
          <a href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} className="font-medium text-stone-900 hover:underline">{label}</a>
        ) : <span className="font-medium text-stone-900">{label}</span>}
        {isMeeting && h.title && <p className="text-sm text-stone-700">{h.title}</p>}
      </div>
      {h.snippet && <Snippet html={h.snippet} />}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {h.topics.map((t) => (
          <Link key={t.topic_id} href={`/topics/${t.topic_id}`} className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700 hover:bg-stone-200">{t.title}</Link>
        ))}
        {!isMeeting && h.meeting_id && <Link href={`/meetings/${h.meeting_id}`} className="text-[var(--brand)] hover:underline">meeting page</Link>}
        {more && (
          <Link href={searchHref({ q: p.q, tab: "documents", doc: h.document_id! })} className="text-[var(--brand)] hover:underline">
            {h.doc_hits - 1} more matching page{h.doc_hits === 2 ? "" : "s"} in this document
          </Link>
        )}
      </div>
    </li>
  );
}

/** ts_headline output: plain text with <mark> around matches. Escape everything, then restore only the marks. */
function Snippet({ html }: { html: string }) {
  const parts = html.replace(/\s+/g, " ").split(/(<mark>.*?<\/mark>)/g);
  return (
    <p className="mt-1 text-sm leading-relaxed text-stone-600">
      {parts.map((s, i) => s.startsWith("<mark>")
        ? <mark key={i} className="rounded-sm bg-amber-100 px-0.5 text-stone-900">{s.slice(6, -7)}</mark>
        : <span key={i}>{s}</span>)}
    </p>
  );
}

function Tips() {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm text-stone-600">
      <p className="font-medium text-stone-800">Search topics, meeting summaries and every page of the town&apos;s documents.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Try a project, a place or a name: <Link href={searchHref({ q: "Costco" })} className="text-[var(--brand)] hover:underline">Costco</Link>,{" "}
          <Link href={searchHref({ q: "Neary School" })} className="text-[var(--brand)] hover:underline">Neary School</Link>,{" "}
          <Link href={searchHref({ q: "free cash" })} className="text-[var(--brand)] hover:underline">free cash</Link>.</li>
        <li>Use quotes for an exact phrase: <code>&quot;traffic study&quot;</code>.</li>
        <li>Use <code>or</code> for either word and a minus to leave one out: <code>library or museum</code>, <code>costco -gift</code>.</li>
      </ul>
    </div>
  );
}
