import Link from "next/link";
import { Suspense } from "react";
import { HeatBadge } from "@/components/priority";
import { SearchBox } from "@/components/search-box";
import { HitList, Hits, SortLinks, TopicList, why } from "@/components/search-results";
import { firstSentence } from "@/components/topic-bits";
import { Icon } from "@/components/visual";
import { Badge, Empty, fmtDate, Loading, PageHeader } from "@/components/ui";
import {
  documentTitle, parseSearch, resolveTopic, type SearchCounts, searchCounts, searchHits, searchHref,
  type SearchParams, type SearchTab, searchTopics, strongTopic, type TopicHit,
} from "@/lib/search";
import { PAGE_KIND, type PageHit, searchPages } from "@/lib/pages";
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
  const scope = p.topic ? await resolveTopic(p.topic) : null;
  if (scope) p.topic = scope.topic_id;
  else p.topic = null;
  const box = <SearchBox defaultValue={p.q} large autoFocus={!p.q} hidden={p.topic ? { topic: p.topic } : undefined}
    placeholder={scope ? `Search within ${scope.title}` : undefined} />;
  if (!p.q) {
    return (
      <div className="max-w-2xl space-y-4">
        {box}
        <Tips />
      </div>
    );
  }
  const scoped = Boolean(p.doc || p.topic);
  const [view, counts, pages, topics, docTitle] = await Promise.all([
    getView(), searchCounts(p), scoped ? Promise.resolve([] as PageHit[]) : searchPages(p.q),
    scoped ? Promise.resolve([] as TopicHit[]) : searchTopics(p.q),
    p.doc ? documentTitle(p.doc) : Promise.resolve(null),
  ]);
  const total = pages.length + topics.length + counts.meetings + counts.documents;

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">{box}</div>
      {(p.doc || scope) && (
        <p className="text-sm text-stone-600">
          Only in {p.doc ? <span className="font-medium">{docTitle ?? `document ${p.doc}`}</span>
            : <>the topic <Link href={`/topics/${scope!.topic_id}`} className="font-medium text-stone-900 hover:underline">{scope!.title}</Link></>} ·{" "}
          <Link href={searchHref({ q: p.q })} className="text-[var(--brand)] hover:underline">search everything</Link>
        </p>
      )}
      <Tabs p={p} counts={counts} pages={pages.length} topics={topics.length} />
      {total === 0 ? (
        <Empty>Nothing matched <strong>{p.q}</strong>. Try fewer words, another spelling, or a broader term.</Empty>
      ) : p.tab === "all" ? (
        <AllTab p={p} counts={counts} pages={pages} topics={topics} view={view} />
      ) : p.tab === "pages" ? (
        pages.length ? <PageList pages={pages} /> : <Empty>No page is named <strong>{p.q}</strong>.</Empty>
      ) : p.tab === "topics" ? (
        <TopicList topics={topics} view={view} />
      ) : (
        <HitList p={p} kind={p.tab} view={view} pageHref={(page) => searchHref({ ...p, page })} />
      )}
    </div>
  );
}

function Tabs({ p, counts, pages, topics }: { p: SearchParams; counts: SearchCounts; pages: number; topics: number }) {
  const tabs: { tab: SearchTab; label: string; n?: number }[] = [
    { tab: "all", label: "All" },
    ...(pages ? [{ tab: "pages" as const, label: "Pages", n: pages }] : []),
    ...(p.doc || p.topic ? [] : [{ tab: "topics" as const, label: "Topics", n: topics }]),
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
        <div className="mb-1.5"><SortLinks sort={p.sort} href={(sort) => searchHref({ ...p, sort, page: 0 })} /></div>
      )}
    </div>
  );
}

/** How many pages the All tab lists above the topic; the rest are on the Pages tab. */
const TOP_PAGES = 3;

async function AllTab({ p, counts, pages, topics, view }: { p: SearchParams; counts: SearchCounts; pages: PageHit[]; topics: TopicHit[]; view: View }) {
  const [meetings, documents] = await Promise.all([
    p.doc || !counts.meetings ? null : searchHits(p, "meetings", { limit: 5 }),
    counts.documents ? searchHits(p, "documents", { limit: 6, perDoc: 1 }) : null,
  ]);
  const [best, ...others] = topics;
  const rest = others.filter(strongTopic);
  const hidden = others.length - Math.min(4, rest.length);
  return (
    <div className="space-y-8">
      {pages.length > 0 && (
        <section aria-label="Matching pages" className="space-y-2">
          <PageList pages={pages.slice(0, TOP_PAGES)} />
          {pages.length > TOP_PAGES && (
            <Link href={searchHref({ q: p.q, tab: "pages" })} className="inline-block text-sm text-[var(--brand)] hover:underline">
              {pages.length - TOP_PAGES} more page{pages.length - TOP_PAGES === 1 ? "" : "s"} →</Link>
          )}
        </section>
      )}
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
        <Block title="Meetings" n={counts.meetings} href={searchHref({ ...p, tab: "meetings", page: 0 })}>
          <Hits hits={meetings.hits} view={view} p={p} />
        </Block>
      )}
      {documents && documents.hits.length > 0 && (
        <Block title="Documents" n={counts.documents} href={searchHref({ ...p, tab: "documents", page: 0 })}>
          <Hits hits={documents.hits} view={view} p={p} />
        </Block>
      )}
    </div>
  );
}

/** Pages, schools, boards and departments the search names: the way straight there. */
function PageList({ pages }: { pages: PageHit[] }) {
  return (
    <ul className="divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
      {pages.map((h) => (
        <li key={h.href}>
          <Link href={h.href} className="flex items-start gap-3 px-4 py-3 hover:bg-stone-50">
            <Icon name={h.icon} size={20} className="mt-0.5 text-[var(--brand)]" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-stone-900">{h.title}</span>
              <span className="block text-sm text-stone-600">{h.note}</span>
            </span>
            <span className="mt-0.5 shrink-0 text-xs font-semibold uppercase tracking-wide text-stone-500">{PAGE_KIND[h.kind]}</span>
          </Link>
        </li>
      ))}
    </ul>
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

function BestTopic({ hit, view }: { hit: TopicHit; view: View }) {
  const t = hit.topic;
  const blurb = firstSentence(t.data.what_it_is ?? t.brief, 260);
  return (
    <Link href={`/topics/${t.topic_id}`} className="block rounded-lg border border-stone-200 border-l-4 border-l-[var(--accent)] bg-white p-4 hover:border-stone-300">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">Topic</span>
        {t.rank <= 5 ? <Badge tone="brand">#{t.rank} of the Southborough Five</Badge> : <Badge>#{t.rank} by priority</Badge>}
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

function Tips() {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm text-stone-600">
      <p className="font-medium text-stone-800">Search the site&apos;s pages, boards, topics, meeting summaries and every page of the town&apos;s documents.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Try a project, a board, a school or a place: <Link href={searchHref({ q: "Costco" })} className="text-[var(--brand)] hover:underline">Costco</Link>,{" "}
          <Link href={searchHref({ q: "Neary School" })} className="text-[var(--brand)] hover:underline">Neary School</Link>,{" "}
          <Link href={searchHref({ q: "free cash" })} className="text-[var(--brand)] hover:underline">free cash</Link>.</li>
        <li>Use quotes for an exact phrase: <code>&quot;traffic study&quot;</code>.</li>
        <li>Use <code>or</code> for either word and a minus to leave one out: <code>library or museum</code>, <code>costco -gift</code>.</li>
      </ul>
    </div>
  );
}
