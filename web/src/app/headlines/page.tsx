import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Empty, fmtDate, Loading, PageHeader, usd } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { More } from "@/components/more";
import { BodyIcon, Icon, VoteDots } from "@/components/visual";
import { shortBoardName } from "@/lib/board-order";
import { tidy } from "@/lib/dates";
import {
  getDayMeetings, getNextMeetingDay, getStories, getStoryBoards, lede, type StoryRow, storyFacts, type When, WHEN_DAYS,
} from "@/lib/headlines";
import { getTopicAliases, getTopicScores } from "@/lib/priority";
import { getView } from "@/lib/view";

export const metadata = { title: "Headlines" };

const PAGE = 40;
/** Board chips: the boards most residents follow, in this order; every other board is under "More boards". */
const MAIN_BOARDS = ["select-board", "school-committee", "planning-board", "advisory", "zba", "conservation"];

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

  const chipBoards = MAIN_BOARDS.map((slug) => boards.find((b) => b.slug === slug)).filter((b): b is (typeof boards)[number] => !!b);
  const others = boards.filter((b) => !MAIN_BOARDS.includes(b.slug)).sort((a, b) => a.name.localeCompare(b.name));
  const current = boards.find((b) => b.slug === p.board);
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${on
    ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`;

  const days = new Map<string, StoryRow[]>();
  for (const r of stories) days.set(r.meeting_date, [...(days.get(r.meeting_date) ?? []), r]);

  return (
    <div className="space-y-6">
      <PageHeader title="Headlines"
        intro="What happened at every board's meetings, newest first. Open a story for the full summary, votes, money and video."
        search={<SearchBox action="/headlines" defaultValue={p.q ?? ""} hidden={{ board: p.board ?? undefined }}
          label="Search the headlines" placeholder="Search meetings: Costco, override, Neary…" />} />

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Board">
          <Link href={href(p, { board: null })} className={chip(!p.board)}>All boards</Link>
          {chipBoards.map((b) => (
            <Link key={b.slug} href={href(p, { board: b.slug })} className={chip(p.board === b.slug)}>
              <BodyIcon slug={b.slug} size={14} className={p.board === b.slug ? "text-white" : "text-stone-500"} />{shortBoardName(b.name)}
            </Link>
          ))}
          {current && !chipBoards.includes(current) && (
            <span className={chip(true)}><BodyIcon slug={current.slug} size={14} className="text-white" />{shortBoardName(current.name)}</span>
          )}
          {others.length > 0 && (
            <details className="relative">
              <summary className={`${chip(false)} cursor-pointer list-none`}>More boards <span aria-hidden className="text-xs">▾</span></summary>
              <ul className="absolute left-0 z-20 mt-1 max-h-80 w-72 overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 shadow-lg">
                {others.map((b) => (
                  <li key={b.slug}>
                    <Link href={href(p, { board: b.slug })} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-stone-50">
                      <BodyIcon slug={b.slug} size={14} className="text-stone-500" />{b.name}
                      <span className="ml-auto text-xs text-stone-400">{b.n}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="When">
          {(["week", "month", "all"] as const).map((w) => (
            <Link key={w} href={href(p, { when: w })} className={chip(p.when === w)} aria-pressed={p.when === w}>
              {w === "week" ? "Past week" : w === "month" ? "Past month" : "All"}
            </Link>
          ))}
          <Link href={href(p, { votes: !p.votes })} className={chip(p.votes)} aria-pressed={p.votes}>
            <Icon name="Gavel" size={14} />Votes only
          </Link>
          {filtered && <Link href="/headlines" className="ml-1 text-[var(--brand)] hover:underline">Clear</Link>}
        </div>
      </div>

      {!filtered && p.page === 0 && <Today today={today} />}

      {p.q && <p className="text-sm text-stone-600">Meetings mentioning <strong>{p.q}</strong>, newest first.</p>}

      {stories.length === 0 ? (
        <Empty>No meetings match{p.q ? ` "${p.q}"` : ""}. Try another word or <Link href="/headlines" className="underline">clear the filters</Link>.</Empty>
      ) : (
        <div className="space-y-8">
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

/** Does the headline open with the board's own name (full, short, or without "Southborough")? */
function namesBoard(board: string, title: string) {
  const t = title.toLowerCase();
  return [board, shortBoardName(board), board.replace(/^southborough\s+/i, "")]
    .some((n) => n.length > 2 && t.startsWith(n.toLowerCase()));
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
  const label = date === today ? "Today" : fmtDate(date, { weekday: "long", month: "long", day: "numeric" });
  const lines = (rows: StoryRow[]) => (
    <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">{rows.map((r) => <Line key={r.id} r={r} f={facts.get(r.id) ?? null} />)}</ul>
  );
  return (
    <section aria-label={label}>
      <h2 className="mb-2 border-b border-stone-200 pb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</h2>
      {big.length > 0 && <ul className="space-y-3">{big.map((r) => <Story key={r.id} r={r} f={facts.get(r.id) ?? null} topicOf={topicOf} research={research} />)}</ul>}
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
    </section>
  );
}

/** One meeting as a story: board, headline, the start of its summary, and a strip of at most four facts. */
function Story({ r, f, topicOf, research }: { r: StoryRow; f: ReturnType<typeof storyFacts>; topicOf: TopicOf; research: boolean }) {
  if (!f) return <Line r={r} f={null} />;
  const lead = f.size === "lead";
  const topics = f.topics.map(topicOf).filter((t): t is { id: string; title: string } => !!t)
    .filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i).slice(0, 2);
  return (
    <li className={`rounded-xl border bg-white p-4 ${lead ? "border-stone-300" : "border-stone-200"}`}>
      {/* A headline that already names the board ("Select Board rescinds…") gets the board's icon beside it instead
          of the board label above it, so the name isn't read twice. */}
      {!namesBoard(r.board, f.title) && (
        <p className="mb-1 flex flex-wrap items-center gap-x-2 text-xs font-medium uppercase tracking-wide text-stone-500">
          <BodyIcon name={r.board} size={14} className="text-[var(--brand)]" />{r.board}
        </p>
      )}
      <h3 className={`flex items-start gap-2 font-display font-semibold leading-snug text-[var(--brand-ink)] ${lead ? "text-xl" : "text-lg"}`}>
        {namesBoard(r.board, f.title) && <BodyIcon name={r.board} size={lead ? 20 : 18} className="mt-1 shrink-0 text-[var(--brand)]" />}
        <Link href={`/meetings/${r.id}`} className="hover:underline">{f.title}</Link>
      </h3>
      {(lead || research) && f.dek && <p className="mt-1.5 text-[15px] leading-relaxed text-stone-700">{lede(f.dek)}</p>}
      <Strip f={f} />
      {topics.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {topics.map((t) => (
            <Link key={t.id} href={`/topics/${t.id}`} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline">
              <Icon name="Tag" size={13} className="text-stone-400" />{t.title}
            </Link>
          ))}
        </p>
      )}
    </li>
  );
}

/** Votes, money, the next date and public comment: what a resident scanning the page needs, each with its icon. */
function Strip({ f }: { f: NonNullable<ReturnType<typeof storyFacts>> }) {
  const bits: React.ReactNode[] = [];
  if (f.vote) bits.push(
    <span key="v" className="inline-flex items-center gap-1.5">
      <Icon name="Gavel" size={14} className="text-stone-500" />
      <span>Voted: {tidy(f.vote.title)}{f.votes > 1 ? `, and ${f.votes - 1} more vote${f.votes > 2 ? "s" : ""}` : ""}</span>
      {f.vote.count && <VoteDots vote={f.vote.count} />}
    </span>);
  if (f.money) bits.push(
    <span key="m" className="inline-flex items-center gap-1"><Icon name="Banknote" size={14} className="text-stone-500" />
      <strong className="font-semibold text-stone-900">{f.money.estimate ? "~" : ""}{usd(f.money.amount)}</strong> {tidy(f.money.label)}</span>);
  if (f.next) bits.push(
    <span key="n" className="inline-flex items-center gap-1"><Icon name="CalendarClock" size={14} className="text-stone-500" />
      Next: {fmtDate(f.next.date, { month: "short", day: "numeric" })}, {tidy(f.next.what)}</span>);
  if (f.spoke > 0) bits.push(
    <span key="c" className="inline-flex items-center gap-1"><Icon name="MessagesSquare" size={14} className="text-stone-500" />
      {f.spoke} resident{f.spoke === 1 ? "" : "s"} spoke</span>);
  if (!bits.length) return null;
  return <div className="mt-2.5 flex flex-col gap-1 text-sm text-stone-600 sm:flex-row sm:flex-wrap sm:gap-x-5">{bits}</div>;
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

/** Today's meetings, from their agendas and previews (no new AI); on a day without, one line naming the next ones. */
async function Today({ today }: { today: string }) {
  const meetings = await getDayMeetings(today);
  if (!meetings.length) {
    const next = await getNextMeetingDay(today);
    if (!next) return null;
    const names = next.boards.map(shortBoardName);
    return (
      <p className="flex flex-wrap items-center gap-2 rounded-lg border border-stone-200 bg-white px-4 py-2.5 text-sm text-stone-700">
        <Icon name="CalendarDays" size={15} className="text-[var(--brand)]" />
        <span><strong>No meetings today.</strong> Next: {fmtDate(next.d, { weekday: "long", month: "short", day: "numeric" })},{" "}
          {names.slice(0, 3).join(", ")}{names.length > 3 ? ` and ${names.length - 3} more` : ""}.</span>
        <Link href="/calendar" className="text-[var(--brand)] hover:underline">Calendar →</Link>
      </p>
    );
  }
  const names = [...new Set(meetings.map((m) => shortBoardName(m.board)))];
  // Three in full (main boards first: the query orders by priority); the rest as one line.
  const shown = meetings.slice(0, 3), also = meetings.slice(3);
  return (
    <section aria-label="Today" className="rounded-xl border-2 border-[var(--brand)]/20 bg-[var(--brand)]/[0.03] p-4">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--brand)]">
        <Icon name="CalendarDays" size={14} />Today in Southborough · {fmtDate(today, { weekday: "long", month: "long", day: "numeric" })}
      </p>
      <h2 className="mt-1 font-display text-xl font-semibold text-[var(--brand-ink)]">
        {names.length === 1 ? `${names[0]} meets today` : names.length === 2 ? `${names[0]} and ${names[1]} meet today`
          : `${meetings.length} meetings today`}
      </h2>
      <ul className="mt-3 space-y-3">
        {shown.map((m) => {
          const time = m.preview?.start_time ?? m.zoom_time;
          const asks = (m.preview?.items ?? []).filter((i) => i.kind === "vote" || i.kind === "hearing" || i.public_input).slice(0, 3);
          return (
            <li key={m.id} className="flex gap-2.5">
              <BodyIcon name={m.board} size={17} className="mt-0.5 text-[var(--brand)]" />
              <div className="min-w-0 text-sm">
                <p>
                  <Link href={`/meetings/${m.id}`} className="font-medium text-stone-900 hover:underline">{m.board}</Link>
                  {time && <span className="text-stone-500"> · {time}</span>}
                  {m.zoom_url && <a href={m.zoom_url} className="ml-2 text-[var(--brand)] hover:underline">Join by Zoom</a>}
                </p>
                {m.preview?.headline
                  ? <p className="text-stone-700">{m.preview.headline}</p>
                  : <p className="text-stone-500">{m.has_agenda ? "Agenda posted; open the meeting for it." : "No agenda posted yet."}</p>}
                {asks.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-stone-600">
                    {asks.map((i, k) => (
                      <li key={k} className="flex gap-1.5">
                        <Icon name={i.kind === "hearing" ? "Megaphone" : i.kind === "vote" ? "Gavel" : "MessagesSquare"} size={13} className="mt-[3px] text-stone-400" />
                        <span>{i.kind === "hearing" ? "Public hearing: " : i.kind === "vote" ? "Vote: " : "Public input: "}{tidy(i.title)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {also.length > 0 && (
        <p className="mt-3 text-sm text-stone-600">
          <span className="font-medium text-stone-800">Also meeting: </span>
          {also.map((m, k) => <span key={m.id}>{k > 0 && ", "}<Link href={`/meetings/${m.id}`} className="hover:underline">{shortBoardName(m.board)}</Link></span>)}
        </p>
      )}
      <p className="mt-3 text-sm"><Link href="/calendar" className="text-[var(--brand)] hover:underline">The rest of the week on the calendar →</Link></p>
    </section>
  );
}
