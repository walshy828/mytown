import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, fmtDate, Loading, PageHeader } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { HitList, SortLinks, WholeSiteLink } from "@/components/search-results";
import { AttachmentIcons, type AttachmentKey, AttachmentLegend, BodyIcon, StatusPill } from "@/components/visual";
import { getBoards, getMeetingList, type MeetingListRow } from "@/lib/dashboard";
import { type SearchParams, type SearchSort, sectionQuery } from "@/lib/search";
import { getView } from "@/lib/view";

function attachments(m: MeetingListRow): Set<AttachmentKey> {
  const has = new Set<AttachmentKey>();
  for (const k of m.kinds) if (k === "agenda" || k === "packet" || k === "minutes") has.add(k);
  if (m.has_video || m.kinds.includes("transcript")) has.add("video");
  if (m.headline) has.add("summary");
  return has;
}

export const metadata = { title: "Meetings" };

const PAGE = 60;

export default function MeetingsPage({ searchParams }: PageProps<"/meetings">) {
  return (
    <div>
      <PageHeader title="Meetings" intro="Every meeting we've collected, newest first, with its agenda, minutes, video and AI summary." />
      <Suspense fallback={<Loading />}>
        <Archive searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Archive({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const board = typeof sp.board === "string" ? sp.board : undefined;
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const query = sectionQuery(sp);
  const sort: SearchSort = sp.sort === "newest" || sp.sort === "oldest" ? sp.sort : "best";
  const [boards, rows, view] = await Promise.all([
    getBoards(), query ? Promise.resolve([]) : getMeetingList({ board, limit: PAGE + 1, offset: page * PAGE }), getView(),
  ]);
  const more = rows.length > PAGE;
  const shown = rows.slice(0, PAGE);
  const link = (o: { board?: string | null; page?: number; sort?: SearchSort }) => {
    const b = o.board === undefined ? board : o.board;
    const u = new URLSearchParams();
    if (query) u.set("q", query);
    if (b) u.set("board", b);
    const so = o.sort ?? sort;
    if (query && so !== "best") u.set("sort", so);
    if (o.page) u.set("page", String(o.page));
    return `/meetings${u.size ? `?${u}` : ""}`;
  };
  const qs = (p: number) => link({ page: p });
  const boardName = boards.find((b) => b.slug === board)?.name;
  const sp2: SearchParams = { q: query, tab: "meetings", sort, page, doc: null, topic: null, board: board ?? null };

  return (
    <div className="grid gap-8 lg:grid-cols-4">
      <nav aria-label="Filter by board" className="lg:col-span-1">
        <h2 className="mb-2 text-sm font-semibold text-stone-500">Board</h2>
        <ul className="flex flex-wrap gap-1 text-sm lg:block lg:space-y-0.5">
          <li><Link href={link({ board: null, page: 0 })} className={`block rounded px-2 py-1 ${!board ? "bg-stone-200 font-medium" : "hover:bg-stone-100"}`}>All boards</Link></li>
          {boards.filter((b) => b.meetings > 0).map((b) => (
            <li key={b.slug}>
              <Link href={link({ board: b.slug, page: 0 })} className={`flex justify-between gap-2 rounded px-2 py-1 ${board === b.slug ? "bg-stone-200 font-medium" : "hover:bg-stone-100"}`}>
                <span className="flex items-start gap-1.5"><BodyIcon slug={b.slug} size={14} className="mt-[3px] text-stone-500" />{b.name}</span><span className="text-stone-400">{b.meetings}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="space-y-4 lg:col-span-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-64 flex-1">
            <SearchBox action="/meetings" defaultValue={query} hidden={{ board }} label="Search meetings"
              placeholder={boardName ? `Search ${boardName} meetings` : "Search what was said and decided at meetings"} />
          </div>
          {query && <SortLinks sort={sort} href={(s) => link({ sort: s, page: 0 })} />}
        </div>
        {query ? (
          <>
            <p className="text-sm text-stone-600">
              Meeting summaries that mention <strong>{query}</strong>{boardName ? <> at the {boardName}</> : null} ·{" "}
              <Link href={board ? `/meetings?board=${board}` : "/meetings"} className="text-[var(--brand)] hover:underline">clear</Link>
            </p>
            <HitList p={sp2} kind="meetings" view={view} pageHref={qs}
              empty={<>No meeting summaries mention {query}. Agendas, minutes and transcripts may: try the whole-site search below.</>} />
            <WholeSiteLink q={query} />
          </>
        ) : shown.length === 0 ? <Empty>No meetings found.</Empty> : (
          <>
          <AttachmentLegend className="justify-end" />
          <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
            {shown.map((m) => (
              <li key={m.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="w-28 shrink-0 text-sm text-stone-500">{fmtDate(m.meeting_date, { month: "short", day: "numeric", year: "numeric" })}</span>
                  <Link href={`/meetings/${m.id}`} className={`inline-flex items-center gap-2 ${m.status === "canceled" ? "text-stone-400 line-through" : "font-medium hover:underline"}`}>
                    <BodyIcon slug={m.board_slug} className={m.status === "canceled" ? "text-stone-300" : "text-[var(--brand)]"} />{m.board}
                  </Link>
                  {m.status === "canceled" && <StatusPill kind="quiet">canceled</StatusPill>}
                  {m.status === "scheduled" && <StatusPill kind="active">upcoming</StatusPill>}
                  {m.importance === "high" && <Badge tone="brand">important</Badge>}
                  {m.status !== "canceled" && <AttachmentIcons className="ml-auto" has={attachments(m)} />}
                </div>
                {m.headline && <p className="mt-1 text-sm text-stone-600 sm:pl-[9.25rem]">{m.headline}</p>}
              </li>
            ))}
          </ul>
          </>
        )}
        {!query && (
          <div className="mt-4 flex justify-between text-sm">
            {page > 0 ? <Link href={qs(page - 1)} className="text-[var(--brand)] hover:underline">← Newer</Link> : <span />}
            {more && <Link href={qs(page + 1)} className="text-[var(--brand)] hover:underline">Older →</Link>}
          </div>
        )}
      </div>
    </div>
  );
}
