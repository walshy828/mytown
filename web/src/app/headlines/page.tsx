import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DateLeaf, DayGroup } from "@/components/date-leaf";
import { FilterMenu } from "@/components/filter-menu";
import { FoldLine } from "@/components/fold";
import { Empty, fmtDate, Loading, usd } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { More } from "@/components/more";
import { BodyIcon, Icon, VoteDots } from "@/components/visual";
import { shortBoardName } from "@/lib/board-order";
import { clockTime } from "@/lib/calendar";
import { tidy } from "@/lib/dates";
import {
  getDayMeetings, getNextMeetingDay, getStories, getStoryBoards, lede, namesBoard, type StoryRow, storyFacts, type When, WHEN_DAYS,
} from "@/lib/headlines";
import { getTopicAliases, getTopicScores } from "@/lib/priority";
import { getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";

export const metadata = { title: "Headlines" };

const PAGE = 40;
/** Top of the Board menu: the boards most residents follow, in this order; every other board follows, A to Z. */
const MAIN_BOARDS = ["select-board", "school-committee", "planning-board", "advisory", "zba", "conservation"];

const WHEN_LABEL: Record<When, string> = { week: "Past week", month: "Past month", all: "All" };

/** Today as YYYY-MM-DD in the town's time zone. */
const townToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * What happened at the town's meetings, as stories, newest first (docs/headlines-and-navigation-design.md §3).
 * Simple: each day's smaller meetings fold into one line. Research: every meeting at full size.
 */
export default function HeadlinesPage({ searchParams }: PageProps<"/headlines">) {
  return (
    <Suspense fallback={<Loading />}>
      <Headlines searchParams={searchParams} />
    </Suspense>
  );
}

type Params = { board: string | null; q: string | null; when: When; votes: boolean; page: number };

function href(p: Params, o: Partial<Params>) {
  const n = { ...p, page: 0, ...o };
  const u = new URLSearchParams();
  if (n.q) u.set("q", n.q);
  if (n.board) u.set("board", n.board);
  if (n.when !== "all") u.set("when", n.when);
  if (n.votes) u.set("votes", "1");
  if (n.page) u.set("page", String(n.page));
  return `/headlines${u.size ? `?${u}` : ""}`;
}

async function Headlines({ searchParams }: { searchParams: PageProps<"/headlines">["searchParams"] }) {
  await connection();   // "today" and the Today card are read per request
  const [sp, view] = await Promise.all([searchParams, getView()]);
  const research = view === "research";
  const p: Params = {
    board: typeof sp.board === "string" && sp.board ? sp.board : null,
    q: typeof sp.q === "string" && sp.q.trim() ? sp.q.trim() : null,
    when: sp.when === "week" || sp.when === "month" ? sp.when : "all",
    votes: sp.votes === "1",
    page: Math.max(0, Math.floor(Number(sp.page) || 0)),
  };
  const today = townToday();
  const filtered = !!(p.board || p.q || p.votes || p.when !== "all");
  const [rows, boards, scores, aliases] = await Promise.all([
    getStories({ board: p.board, query: p.q, days: WHEN_DAYS[p.when], votes: p.votes, limit: PAGE + 1, offset: p.page * PAGE }),
    getStoryBoards(), getTopicScores(), getTopicAliases(),
  ]);
  const more = rows.length > PAGE;
  const stories = rows.slice(0, PAGE);
  const topicTitle = new Map(scores.map((s) => [s.topic_id, s.title]));
  const topicOf = (id: string) => { const t = aliases.get(id) ?? id; return topicTitle.has(t) ? { id: t, title: topicTitle.get(t)! } : null; };

  const main = MAIN_BOARDS.map((slug) => boards.find((b) => b.slug === slug)).filter((b): b is (typeof boards)[number] => !!b);
  const others = boards.filter((b) => !MAIN_BOARDS.includes(b.slug)).sort((a, b) => a.name.localeCompare(b.name));
  const boardOptions = [...main, ...others].map((b) => ({
    key: b.slug, label: shortBoardName(b.name), href: href(p, { board: b.slug }), count: b.n,
    icon: <BodyIcon slug={b.slug} size={16} className="text-stone-500" />,
  }));
  // A link can name a board with nothing summarized in the last year: the button still says which board is on.
  if (p.board && !boards.some((b) => b.slug === p.board)) boardOptions.push({
    key: p.board, label: stories[0] ? shortBoardName(stories[0].board) : p.board, href: href(p, {}), count: 0,
    icon: <BodyIcon slug={p.board} size={16} className="text-stone-500" />,
  });
  const whens = (["week", "month", "all"] as const).map((w) => ({ key: w, label: WHEN_LABEL[w], href: href(p, { when: w }) }));

  const days = new Map<string, StoryRow[]>();
  for (const r of stories) days.set(r.meeting_date, [...(days.get(r.meeting_date) ?? []), r]);

  return (
    <div className="space-y-4">
      {/* One row on a desktop: title, filters, search. On a phone the title shares its line with the search box and the
          filters take the next one, so the first story stays on the first screen. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Headlines</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm max-sm:order-last max-sm:w-full max-sm:[&_summary]:min-h-10" role="group" aria-label="Filter headlines">
          <FilterMenu label="Board" all="All" allHref={href(p, { board: null })} current={p.board} options={boardOptions} />
          <div className="sm:hidden">
            <FilterMenu label="When" all={WHEN_LABEL.all} allHref={href(p, { when: "all" })} current={p.when} options={whens.filter((w) => w.key !== "all")} narrow />
          </div>
          <div className="hidden rounded-full border border-stone-300 bg-white p-0.5 sm:inline-flex" role="group" aria-label="When">
            {whens.map((w) => (
              <Link key={w.key} href={w.href} scroll={false} aria-current={p.when === w.key ? "true" : undefined}
                className={`rounded-full px-3 py-1 ${p.when === w.key ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>{w.label}</Link>
            ))}
          </div>
          <Link href={href(p, { votes: !p.votes })} scroll={false} aria-current={p.votes ? "true" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 max-sm:min-h-10 ${p.votes
              ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`}>
            <Icon name="Gavel" size={14} />Votes<span className="max-sm:sr-only"> only</span>
          </Link>
          {filtered && <Link href="/headlines" className="px-1 text-[var(--brand)] hover:underline max-sm:py-2">Clear</Link>}
        </div>
        <div className="min-w-0 flex-1 sm:min-w-48">
          <SearchBox compact action="/headlines" defaultValue={p.q ?? ""} label="Search the headlines" placeholder="Search meetings"
            hidden={{ board: p.board ?? undefined, when: p.when === "all" ? undefined : p.when, votes: p.votes ? "1" : undefined }} />
        </div>
      </div>

      {!filtered && p.page === 0 && <Today today={today} research={research} />}

      {p.q && <p className="text-sm text-stone-600">Meetings mentioning <strong>{p.q}</strong>, newest first.</p>}

      {stories.length === 0 ? (
        <Empty>No meetings match{p.q ? ` "${p.q}"` : ""}. Try another word or <Link href="/headlines" className="underline">clear the filters</Link>.</Empty>
      ) : (
        <div className="space-y-6">
          {[...days.entries()].map(([d, list]) => <Day key={d} date={d} list={list} today={today} research={research} topicOf={topicOf} />)}
        </div>
      )}

      {(p.page > 0 || more) && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {p.page > 0 ? <Link href={href(p, { page: p.page - 1 })} className="text-[var(--brand)] hover:underline">← Newer</Link> : <span />}
          {more && <Link href={href(p, { page: p.page + 1 })} className="text-[var(--brand)] hover:underline">Older →</Link>}
        </nav>
      )}
      <p className="text-sm text-stone-500">
        Looking for an agenda, packet or a meeting with no summary? <Link href="/meetings" className="text-[var(--brand)] hover:underline">The meeting archive</Link> lists
        every meeting. Coming up: <Link href="/calendar" className="text-[var(--brand)] hover:underline">the calendar</Link>.
      </p>
    </div>
  );
}

type TopicOf = (id: string) => { id: string; title: string } | null;

function Day({ date, list, today, research, topicOf }: { date: string; list: StoryRow[]; today: string; research: boolean; topicOf: TopicOf }) {
  const facts = new Map(list.map((r) => [r.id, storyFacts(r, today)]));
  // Simple: high and medium stories are cards; small meetings fold into "N smaller meetings". Meetings still waiting
  // for a summary share one line per day.
  const pending = list.filter((r) => !facts.get(r.id));
  const done = list.filter((r) => facts.get(r.id));
  const small = (r: StoryRow) => facts.get(r.id)?.size === "line";
  const big = research ? done : done.filter((r) => !small(r));
  const rest = research ? [] : done.filter(small);
  const isLead = (r: StoryRow) => facts.get(r.id)?.size === "lead";
  const leads = big.filter(isLead), cards = big.filter((r) => !isLead(r));
  const lines = (rows: StoryRow[]) => (
    <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">{rows.map((r) => <Line key={r.id} r={r} f={facts.get(r.id) ?? null} />)}</ul>
  );
  return (
    <DayGroup date={date} today={today}>
      {/* Lead stories take the full width; the others sit two by two, an odd last one filling its row. */}
      {big.length > 0 && (
        <ul className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
          {leads.map((r) => <Story key={r.id} r={r} f={facts.get(r.id) ?? null} topicOf={topicOf} research={research} wide />)}
          {cards.map((r, i) => <Story key={r.id} r={r} f={facts.get(r.id) ?? null} topicOf={topicOf} research={research} wide={cards.length % 2 === 1 && i === cards.length - 1} />)}
        </ul>
      )}
      {rest.length > 0 && (big.length === 0 ? lines(rest)
        : <More count={rest.length} noun="" label={`${rest.length} smaller meeting${rest.length === 1 ? "" : "s"}`} className="mt-2 text-sm">{lines(rest)}</More>)}
      {pending.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-stone-500">
          <Icon name="Hourglass" size={14} className="mt-[3px] text-stone-400" />
          <span>Summary coming for{" "}
            {pending.map((r, k) => <span key={r.id}>{k > 0 && (k === pending.length - 1 ? " and " : ", ")}<Link href={`/meetings/${r.id}`} className="text-stone-700 hover:underline">{shortBoardName(r.board)}</Link></span>)}
          </span>
        </p>
      )}
    </DayGroup>
  );
}

/** One meeting as a story: board, headline, the start of its summary, its topics, and at most four facts along the foot. */
function Story({ r, f, topicOf, research, wide }: { r: StoryRow; f: ReturnType<typeof storyFacts>; topicOf: TopicOf; research: boolean; /** Across both columns. */ wide: boolean }) {
  if (!f) return <Line r={r} f={null} />;
  const lead = f.size === "lead";
  const topics = f.topics.map(topicOf).filter((t): t is { id: string; title: string } => !!t)
    .filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i).slice(0, 2);
  return (
    <li className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition-shadow hover:shadow-md ${lead ? "border-stone-300 shadow-sm" : "border-stone-200"} ${wide ? "lg:col-span-2" : ""}`}>
      <div className="flex-1 px-4 py-3.5 md:px-5">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-600"><BodyIcon slug={r.board_slug} name={r.board} size={15} className="text-[var(--brand)]" />{shortBoardName(r.board)}</p>
        <h3 className={`mt-1 font-display font-semibold leading-snug text-[var(--brand-ink)] ${lead ? "text-xl" : "text-lg"}`}>
          <Link href={`/meetings/${r.id}`} className="hover:underline">{f.title}</Link>
        </h3>
        {(lead || research) && f.dek && <p className="mt-1.5 text-[15px] leading-relaxed text-stone-700">{lede(f.dek)}</p>}
        {topics.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {topics.map((t) => (
              <Link key={t.id} href={`/topics/${t.id}`} className="inline-flex items-start gap-1 text-[var(--brand)] hover:underline">
                <Icon name="Tag" size={13} className="mt-1 text-stone-400" />{t.title}
              </Link>
            ))}
          </p>
        )}
      </div>
      <Facts f={f} wide={wide} />
    </li>
  );
}

/** Votes, money, the next date and public comment, each with its icon and its figure first, so the eye can run down them. */
function Facts({ f, wide }: { f: NonNullable<ReturnType<typeof storyFacts>>; wide: boolean }) {
  const bits: { icon: IconName; head: React.ReactNode; text?: string; more?: string }[] = [];
  if (f.vote) bits.push({
    icon: "Gavel", head: <><span className={f.vote.count ? "sr-only" : ""}>Voted</span>{f.vote.count && <VoteDots vote={f.vote.count} />}</>,
    text: tidy(f.vote.title), more: f.votes > 1 ? `+${f.votes - 1} more vote${f.votes > 2 ? "s" : ""}` : undefined,
  });
  if (f.money) bits.push({ icon: "Banknote", head: `${f.money.estimate ? "~" : ""}${usd(f.money.amount)}`, text: tidy(f.money.label) });
  if (f.next) bits.push({ icon: "CalendarClock", head: `Next ${fmtDate(f.next.date, { month: "short", day: "numeric" })}`, text: tidy(f.next.what).replace(/^next (?=\S)(.)/i, (_, c: string) => c.toUpperCase()) });
  if (f.spoke > 0) bits.push({ icon: "MessagesSquare", head: `${f.spoke} resident${f.spoke === 1 ? "" : "s"} spoke` });
  if (!bits.length) return null;
  return (
    <ul className={`grid gap-x-6 gap-y-1.5 border-t border-stone-100 bg-stone-50 px-4 py-2.5 text-sm md:px-5 [&>*]:min-w-0 ${wide && bits.length > 1 ? "lg:grid-cols-2" : ""}`}>
      {bits.map((b) => (
        <li key={b.icon} className="flex items-start gap-2 leading-snug">
          <Icon name={b.icon} size={15} className="mt-0.5 text-[var(--brand)]" />
          <span className="shrink-0 font-semibold text-stone-900">{b.head}</span>
          {b.text && <span className="line-clamp-2 min-w-0 text-stone-600" title={b.text}>{b.text}</span>}
          {b.more && <span className="ml-auto shrink-0 whitespace-nowrap text-xs leading-5 text-stone-500">{b.more}</span>}
        </li>
      ))}
    </ul>
  );
}

/** A small meeting: board and headline on one line. */
function Line({ r, f }: { r: StoryRow; f: ReturnType<typeof storyFacts> }) {
  return (
    <li className="flex items-start gap-2 px-3 py-2 text-sm">
      <BodyIcon name={r.board} size={15} className="mt-0.5 text-stone-500" />
      <span className="min-w-0">
        {!(f && namesBoard(r.board, f.title)) && <>
          <span className="font-medium text-stone-800">{shortBoardName(r.board)}</span>
          <span className="text-stone-400"> · </span>
        </>}
        <Link href={`/meetings/${r.id}`} className={f ? "text-stone-700 hover:underline" : "text-stone-500 hover:underline"}>
          {f ? f.title : "Summary coming"}
        </Link>
      </span>
    </li>
  );
}

/** "2 votes, 1 hearing, 1 for public input": what a meeting's folded agenda line holds. */
function askWords(asks: { kind: string }[]) {
  const votes = asks.filter((i) => i.kind === "vote").length, hearings = asks.filter((i) => i.kind === "hearing").length;
  const input = asks.length - votes - hearings;
  return [votes && `${votes} vote${votes === 1 ? "" : "s"}`, hearings && `${hearings} hearing${hearings === 1 ? "" : "s"}`,
    input && `${input} for public input`].filter(Boolean).join(", ");
}

/** Today's meetings, a line or two each, from their agendas and previews (no new AI), with the votes and hearings folded
 *  in Simple; on a day without, one line naming the next ones. */
async function Today({ today, research }: { today: string; research: boolean }) {
  const meetings = await getDayMeetings(today);
  if (!meetings.length) {
    const next = await getNextMeetingDay(today);
    if (!next) return null;
    const names = next.boards.map(shortBoardName);
    return (
      <section aria-label="Next meetings" className="flex items-center gap-3.5 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm shadow-sm">
        <DateLeaf date={next.d} weekday />
        <p className="min-w-0 flex-1 text-stone-700"><span className="block font-display text-base font-semibold text-[var(--brand-ink)]">No meetings today</span>
          Next, {fmtDate(next.d, { weekday: "long" })}: {names.slice(0, 3).join(", ")}{names.length > 3 ? ` and ${names.length - 3} more` : ""}.</p>
        <Link href="/calendar" className="shrink-0 text-[var(--brand)] hover:underline">Calendar →</Link>
      </section>
    );
  }
  // Three with what they are about (main boards first: the query orders by priority); the rest as one line.
  const shown = meetings.slice(0, 3), also = meetings.slice(3);
  return (
    <section aria-labelledby="today-h" className="overflow-hidden rounded-2xl border border-stone-200 bg-white text-sm shadow-sm">
      <div className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-2 text-white md:px-5">
        <h2 id="today-h" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight"><Icon name="CalendarDays" size={18} className="text-[var(--accent)]" />{meetings.length === 1 ? "Meeting" : `${meetings.length} meetings`} today</h2>
        <Link href="/calendar" className="shrink-0 whitespace-nowrap rounded-full border border-white/30 px-3 py-0.5 hover:bg-white/10">Calendar →</Link>
      </div>
      <div className="flex gap-3.5 px-4 py-3 md:px-5">
        <DateLeaf date={today} weekday className="max-sm:hidden" />
        <div className="min-w-0 flex-1">
          <ul className="space-y-2">
            {shown.map((m) => {
              const time = clockTime(m.preview?.start_time ?? m.zoom_time);
              const asks = (m.preview?.items ?? []).filter((i) => i.kind === "vote" || i.kind === "hearing" || i.public_input);
              return (
                <li key={m.id} className="flex gap-2">
                  <BodyIcon name={m.board} size={16} className="mt-0.5 shrink-0 text-[var(--brand)]" />
                  <div className="min-w-0">
                    <p className="text-stone-700">
                      <Link href={`/meetings/${m.id}`} className="font-medium text-stone-900 hover:underline">{shortBoardName(m.board)}</Link>
                      {time && <span className="text-stone-500"> · {time}</span>}
                      {m.zoom_url && <> · <a href={m.zoom_url} className="text-[var(--brand)] hover:underline">Join by Zoom</a></>}
                      <span className={shown.length > 1 ? "block max-sm:line-clamp-2" : "block"}>{m.preview?.headline ?? (m.has_agenda ? "Agenda posted; open the meeting for it." : "No agenda posted yet.")}</span>
                    </p>
                    {asks.length > 0 && (
                      <FoldLine open={research} className="text-stone-600" line={<><span className="max-sm:sr-only">On the agenda: </span>{askWords(asks)}</>}>
                        <ul className="space-y-0.5">
                          {asks.map((i, k) => (
                            <li key={k} className="flex gap-1.5">
                              <Icon name={i.kind === "hearing" ? "Megaphone" : i.kind === "vote" ? "Gavel" : "MessagesSquare"} size={13} className="mt-[3px] text-stone-400" />
                              <span>{i.kind === "hearing" ? "Public hearing: " : i.kind === "vote" ? "Vote: " : "Public input: "}{tidy(i.title)}</span>
                            </li>
                          ))}
                        </ul>
                      </FoldLine>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {also.length > 0 && (
            <p className="mt-1.5 text-stone-600 max-sm:line-clamp-2">
              <span className="font-medium text-stone-800">Also meeting: </span>
              {also.map((m, k) => <span key={m.id}>{k > 0 && ", "}<Link href={`/meetings/${m.id}`} className="hover:underline">{shortBoardName(m.board)}</Link></span>)}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
