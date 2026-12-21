import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, fmtDate, Loading, PageHeader } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { HitList, SortLinks, WholeSiteLink } from "@/components/search-results";
import { BoardPicker, type PickerGroup } from "@/components/board-picker";
import {
  AttachmentIcons, type AttachmentKey, AttachmentLegend, type AttachmentLink, BodyIcon, Icon, StatusPill,
} from "@/components/visual";
import { getBoards, getMeetingList, type MeetingListRow } from "@/lib/dashboard";
import { groupBoards, orderBoards, shortBoardName } from "@/lib/board-order";
import { type SearchParams, type SearchSort, sectionQuery } from "@/lib/search";
import { getView } from "@/lib/view";
import { getEditor } from "@/lib/auth";
import { EnhanceMark } from "@/components/enhance-mark";
import { type EnhanceState, getEnhanceStates } from "@/lib/transcripts-admin";

function attachments(m: MeetingListRow): Set<AttachmentKey> {
  const has = new Set<AttachmentKey>();
  for (const k of m.kinds) if (k === "agenda" || k === "packet" || k === "minutes") has.add(k);
  if (m.has_video || m.kinds.includes("transcript")) has.add("video");
  if (m.headline) has.add("summary");
  return has;
}

/** Where each icon goes: the file in the site's reader (or the town's copy when we have no text), the video, the summary. */
function attachmentLinks(m: MeetingListRow): Partial<Record<AttachmentKey, AttachmentLink>> {
  const out: Partial<Record<AttachmentKey, AttachmentLink>> = {};
  for (const k of ["agenda", "packet", "minutes"] as const) {
    const d = m.docs[k];
    if (!d) continue;
    const word = k === "packet" ? "packet" : k;
    out[k] = {
      href: d.body ? `/documents/${d.id}?from=${encodeURIComponent("/meetings")}` : d.url,
      external: !d.body,
      label: `Open the ${word}${d.n > 1 ? ` (part 1 of ${d.n}; all on the meeting page)` : ""}`,
    };
  }
  if (m.video_url) out.video = { href: m.video_url, external: true, label: "Watch the video" };
  else if (m.has_video || m.kinds.includes("transcript")) out.video = { href: `/meetings/${m.id}`, label: "Video and transcript on the meeting page" };
  if (m.headline) out.summary = { href: `/meetings/${m.id}`, label: "Read the AI summary" };
  return out;
}

/** Today as YYYY-MM-DD in the town's time zone, to compare with meeting dates. */
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export const metadata = { title: "Meetings" };

const PAGE = 60;
const PER_BOARD = 4;

/** The quick date filters. `past` is the default: every held meeting, newest first. */
const WHEN = [
  { key: "upcoming", label: "Coming up", icon: "CalendarDays" as const },
  { key: "week", label: "Past week", days: 7 },
  { key: "month", label: "Past month", days: 31 },
  { key: "quarter", label: "Past 3 months", days: 92 },
  { key: "past", label: "All past" },
] as const;
type When = (typeof WHEN)[number]["key"];

export default function MeetingsPage({ searchParams }: PageProps<"/meetings">) {
  return (
    <div>
      <PageHeader title="Meetings" intro="Every board and committee meeting we've collected, with its agenda, packet, minutes, video and AI summary." />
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
  const when: When = WHEN.some((w) => w.key === sp.when) ? (sp.when as When) : "past";
  const byBoard = !board && sp.group === "board";
  const order: "newest" | "oldest" = sp.order === "oldest" ? "oldest" : "newest";
  const sort: SearchSort = sp.sort === "newest" || sp.sort === "oldest" ? sp.sort : "best";
  const w = WHEN.find((x) => x.key === when)!;
  const days = "days" in w ? w.days : null;
  const [boards, rows, view] = await Promise.all([
    getBoards(),
    query ? Promise.resolve([]) : getMeetingList({
      board, when: when === "upcoming" ? "upcoming" : "past", days, order,
      ...(byBoard ? { limit: 1000, perBoard: PER_BOARD } : { limit: PAGE + 1, offset: page * PAGE }),
    }),
    getView(),
  ]);
  const more = !byBoard && rows.length > PAGE;
  const shown = byBoard ? rows : rows.slice(0, PAGE);
  // Editors also see which meetings have an enhanced transcript, and can flag the rest for one.
  const editor = await getEditor();
  const enhance = editor ? await getEnhanceStates(shown.map((r) => r.id)) : null;

  const link = (o: { board?: string | null; page?: number; sort?: SearchSort; when?: When; group?: "board" | null; order?: "newest" | "oldest" }) => {
    const b = o.board === undefined ? board : o.board;
    const u = new URLSearchParams();
    if (query) u.set("q", query);
    if (b) u.set("board", b);
    const wh = o.when ?? when;
    if (wh !== "past") u.set("when", wh);
    const g = o.group === undefined ? (byBoard ? "board" : null) : o.group;
    if (g && !b) u.set("group", g);
    const or = o.order ?? order;
    if (or !== "newest" && wh !== "upcoming") u.set("order", or);
    const so = o.sort ?? sort;
    if (query && so !== "best") u.set("sort", so);
    if (o.page) u.set("page", String(o.page));
    return `/meetings${u.size ? `?${u}` : ""}`;
  };
  const qs = (p: number) => link({ page: p });
  const boardName = boards.find((b) => b.slug === board)?.name;
  const sp2: SearchParams = { q: query, tab: "meetings", sort, page, doc: null, topic: null, board: board ?? null };

  const groups: PickerGroup[] = groupBoards(boards.filter((b) => b.meetings > 0)).map((g) => ({
    key: g.key, title: g.title,
    boards: g.boards.map((b) => ({
      slug: b.slug, name: shortBoardName(b.name), full: b.name, count: b.meetings, href: link({ board: b.slug, page: 0 }),
      icon: <BodyIcon slug={b.slug} size={14} className="mt-[3px] text-stone-500" />,
    })),
  }));

  const chip = (active: boolean) =>
    `inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm ${active
      ? "border-[var(--brand)] bg-[var(--brand)]/10 font-medium text-stone-900"
      : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`;
  const seg = (active: boolean) => `rounded px-2 py-0.5 ${active ? "bg-stone-200 font-medium text-stone-900" : "text-stone-600 hover:bg-stone-100"}`;

  return (
    <div className="grid gap-6 lg:grid-cols-4 lg:gap-8">
      <div className="lg:col-span-1">
        <BoardPicker groups={groups} current={board} allHref={link({ board: null, page: 0 })} />
      </div>
      <div className="space-y-4 lg:col-span-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-64 flex-1">
            <SearchBox action="/meetings" defaultValue={query} hidden={{ board }} label="Search meetings"
              placeholder={boardName ? `Search ${shortBoardName(boardName)} meetings` : "Search what was said and decided at meetings"} />
          </div>
          {query && <SortLinks sort={sort} href={(s) => link({ sort: s, page: 0 })} />}
        </div>

        {board && boardName && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
            <BodyIcon slug={board} size={15} />
            <span>Showing <strong className="text-stone-900">{boardName}</strong></span>
            <Link href={link({ board: null, page: 0 })} className="text-[var(--brand)] hover:underline">show all boards</Link>
          </p>
        )}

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
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <nav aria-label="When" className="flex flex-wrap gap-1.5">
                {WHEN.map((x) => (
                  <Link key={x.key} href={link({ when: x.key, page: 0 })} aria-current={when === x.key ? "page" : undefined} className={chip(when === x.key)}>
                    {"icon" in x && <Icon name={x.icon} size={14} />}{x.label}
                  </Link>
                ))}
              </nav>
              <nav aria-label="Order" className="flex items-center gap-1 text-sm">
                <span className="mr-1 text-stone-500">Sort:</span>
                {when === "upcoming"
                  ? <span className={seg(!byBoard)}>Soonest first</span>
                  : <>
                      <Link href={link({ order: "newest", group: null, page: 0 })} className={seg(!byBoard && order === "newest")}>Newest</Link>
                      <Link href={link({ order: "oldest", group: null, page: 0 })} className={seg(!byBoard && order === "oldest")}>Oldest</Link>
                    </>}
                {!board && <Link href={link({ group: "board", page: 0 })} className={seg(byBoard)}>By board</Link>}
              </nav>
            </div>
            <AttachmentLegend className="justify-end" clickable />

            {shown.length === 0 ? (
              <Empty>
                {when === "upcoming" ? "No meetings posted yet for the coming days." : `No meetings ${days ? `in the ${w.label.toLowerCase()}` : "found"}.`}
                {" "}<Link href={link({ when: "past", page: 0 })} className="text-[var(--brand)] hover:underline">See all past meetings</Link>
              </Empty>
            ) : byBoard ? (
              <ByBoard enhance={enhance} upcoming={when === "upcoming"} rows={shown} boards={boards} more={(slug) => link({ board: slug, group: null, page: 0 })} />
            ) : (
              <MeetingRows enhance={enhance} rows={shown} showBoard={!board} markUpcoming={when !== "upcoming"} />
            )}

            {!byBoard && (page > 0 || more) && (
              <div className="mt-4 flex justify-between text-sm">
                {page > 0 ? <Link href={qs(page - 1)} className="text-[var(--brand)] hover:underline">← {order === "oldest" || when === "upcoming" ? "Earlier" : "Newer"}</Link> : <span />}
                {more && <Link href={qs(page + 1)} className="text-[var(--brand)] hover:underline">{order === "oldest" || when === "upcoming" ? "Later" : "Older"} →</Link>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

type Enhance = Map<number, EnhanceState> | null;

function MeetingRows({ rows, showBoard, markUpcoming = true, enhance = null }: { rows: MeetingListRow[]; showBoard: boolean; markUpcoming?: boolean; enhance?: Enhance }) {
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {rows.map((m) => <MeetingRow key={m.id} m={m} showBoard={showBoard} markUpcoming={markUpcoming} enhance={enhance?.get(m.id) ?? null} />)}
    </ul>
  );
}

function MeetingRow({ m, showBoard, markUpcoming, enhance }: { m: MeetingListRow; showBoard: boolean; markUpcoming: boolean; enhance: EnhanceState | null }) {
  const canceled = m.status === "canceled";
  const title = m.news_headline ?? (showBoard ? m.board : fmtDate(m.meeting_date, { weekday: "long" }) + " meeting");
  const upcoming = markUpcoming && m.status === "scheduled" && m.meeting_date > today();
  // The board shows under the title only when the title is a headline (otherwise the title already is the board).
  const boardLine = showBoard && !!m.news_headline;
  const tags = canceled || upcoming || m.importance === "high";
  return (
    // Three columns: date | title, tags and summary line | attachment icons. On a phone the icons drop under the text.
    <li className="grid gap-x-4 gap-y-1.5 px-4 py-3 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto]">
      <span className="text-sm tabular-nums text-stone-500 sm:pt-0.5">{fmtDate(m.meeting_date, { month: "short", day: "numeric", year: "numeric" })}</span>
      <div className="min-w-0 space-y-1">
        <Link href={`/meetings/${m.id}`} className={`inline-flex items-start gap-2 ${canceled ? "text-stone-400 line-through" : "font-medium hover:underline"}`}>
          {showBoard && !m.news_headline && <BodyIcon slug={m.board_slug} className={`mt-[3px] ${canceled ? "text-stone-300" : "text-[var(--brand)]"}`} />}
          <span className="min-w-0">{title}</span>
        </Link>
        {(boardLine || tags) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {boardLine && <span className="inline-flex items-center gap-1.5 text-stone-500"><BodyIcon slug={m.board_slug} size={14} />{m.board}</span>}
            {canceled && <StatusPill kind="quiet">canceled</StatusPill>}
            {upcoming && <StatusPill kind="active">upcoming</StatusPill>}
            {m.importance === "high" && <Badge tone="brand">important</Badge>}
          </div>
        )}
        {m.headline && <p className="text-sm text-stone-600">{m.headline}</p>}
        {enhance && !canceled && !upcoming && <div><EnhanceMark meetingId={m.id} state={enhance} /></div>}
      </div>
      {!canceled && <AttachmentIcons className="sm:pt-0.5" has={attachments(m)} links={attachmentLinks(m)} />}
    </li>
  );
}

/** The by-board view: each board's latest few meetings under its name, boards in the site's board order. */
function ByBoard({ rows, boards, more, upcoming, enhance }: {
  enhance: Enhance; upcoming: boolean; rows: MeetingListRow[]; boards: Awaited<ReturnType<typeof getBoards>>; more: (slug: string) => string;
}) {
  const bySlug = new Map<string, MeetingListRow[]>();
  for (const r of rows) bySlug.set(r.board_slug, [...(bySlug.get(r.board_slug) ?? []), r]);
  const ordered = orderBoards(boards).filter((b) => bySlug.has(b.slug));
  return (
    <div className="space-y-5">
      {ordered.map((b) => (
        <section key={b.slug} aria-labelledby={`b-${b.slug}`}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <h2 id={`b-${b.slug}`} className="inline-flex items-center gap-2 font-semibold text-stone-900">
              <BodyIcon slug={b.slug} />{b.name}
            </h2>
            <Link href={more(b.slug)} className="shrink-0 text-sm text-[var(--brand)] hover:underline">All {b.meetings} →</Link>
          </div>
          <MeetingRows enhance={enhance} rows={bySlug.get(b.slug)!} showBoard={false} markUpcoming={!upcoming} />
        </section>
      ))}
    </div>
  );
}
