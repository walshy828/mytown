import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MentionsSection } from "@/components/board-mentions";
import { SelectionTag } from "@/components/boards";
import { BodyReports } from "@/components/body-reports";
import { DateLeaf } from "@/components/date-leaf";
import { FamilyHead } from "@/components/family-tabs";
import { FilterMenu } from "@/components/filter-menu";
import { Fold } from "@/components/fold";
import { Help } from "@/components/help";
import { FollowBoard } from "@/components/my-boards";
import { OpenGaps } from "@/components/open-gaps";
import { OpenOnHash } from "@/components/open-on-hash";
import { MemberCards, SeatLegend } from "@/components/seats";
import { SectionNav } from "@/components/section-nav";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TmArticleList, tmRows } from "@/components/tm-article-list";
import { firstSentence } from "@/components/topic-bits";
import { soonest, TopicSteps } from "@/components/topic-steps";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { BodyIcon, Icon } from "@/components/visual";
import { NewTag, WrittenNote } from "@/components/written-note";
import { getBoardNews } from "@/lib/board-news";
import { shortBoardName } from "@/lib/board-order";
import {
  BASIS_LABEL, bodyWords, getBoardActivity, getBoardDates, getBoardDef, getBoardDefLive, getBoardDefs, getBoardGoalsDoc, getRosterSeats, isDepartment, KIND_LABEL,
  POWERS_LABEL, selectionOf, seatSources, serviceHistory, type BoardDef, type Charter, type Cite, type Outcome,
} from "@/lib/boards";
import { getGaps } from "@/lib/gaps";
import { getRosters } from "@/lib/government";
import { displayName, getBodyHistory } from "@/lib/history";
import { getReferrals, type BodyCount, type Referrals } from "@/lib/links";
import { countMentions, getBoardMentions } from "@/lib/mentions";
import { getTopicScores, type TopicScore } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { getMyBoards, getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";

export async function generateMetadata({ params }: PageProps<"/boards/[slug]">): Promise<Metadata> {
  const d = getBoardDef((await params).slug);
  return { title: d ? `${d.name} · Boards and committees` : "Boards and committees" };
}

export default function BoardPage({ params }: PageProps<"/boards/[slug]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Board params={params} />
    </Suspense>
  );
}

const longDate = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });
const OUTCOME: Record<string, { icon: IconName; word: string }> = {
  decided: { icon: "Gavel", word: "Decided" }, recommended: { icon: "ArrowRight", word: "Recommended" },
  referred: { icon: "ChevronRight", word: "Sent on" }, completed: { icon: "Check", word: "Finished" },
  started: { icon: "Play", word: "Started" }, changed: { icon: "History", word: "Changed" },
};

/** mi:<meeting>:<item> → the meeting page at that item; doc:<id>:<page> → the in-site reader. */
function refHref(ref: string): string {
  const [k, a, b] = ref.split(":");
  return k === "mi" ? `/meetings/${a}?item=${b}` : `/documents/${a}?page=${b}`;
}

async function Board({ params }: { params: PageProps<"/boards/[slug]">["params"] }) {
  const { slug } = await params;
  const d = await getBoardDefLive(slug);
  if (!d) notFound();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  // Its annual reports: here for a board, on the department's own page for one that is both (the Library, the Senior Center).
  const department = d.history && isDepartment(d.history) ? d.history : null;
  const [view, { as_of, seats: all }, act, dates, rosters, gaps, gaps2, refs, mentions, mine, goalsDoc, news, scores, warrant] = await Promise.all([
    getView(), getRosterSeats(), getBoardActivity(slug), getBoardDates(), getRosters(), getGaps({ who: slug }), d.history && d.history !== slug && !department ? getGaps({ who: d.history }) : [],
    getReferrals(slug), getBoardMentions(slug), getMyBoards(), getBoardGoalsDoc(slug), getBoardNews(today), getTopicScores(), tmRows((r) => r.proposed_by_body === d.slug),
  ]);
  const research = view === "research";
  const seats = all.filter((s) => d.roster_names.includes(s.board_name));
  const sel = selectionOf(d, seats);
  const c = d.charter, p = d.profile;
  const parent = d.parent ? getBoardDef(d.parent) : null;
  const subs = getBoardDefs().filter((x) => x.parent === d.slug);
  const pageRoster = d.meeting_boards.map((b) => rosters.get(b)).find(Boolean);
  const hist = d.history ? getBodyHistory(d.history) : null, reports = department ? null : hist;
  const service = serviceHistory(d, seats, as_of ? +as_of.slice(0, 4) : null);
  const open = seats.filter((s) => s.vacant).length;
  const step = news.find((b) => b.slug === d.slug)?.step ?? null;
  const asks = countMentions(mentions, today);
  const questions = [...gaps, ...gaps2];

  // Open topics it took up in the last six months, the ones with a step dated soon first.
  const lately = act.lately.map((id) => scores.find((t) => t.topic_id === id)).filter((t) => !!t && t.status !== "closed" && !/-(general|operations|schedule)$/.test(t.topic_id)).slice(0, 8) as TopicScore[];
  const cards = await getTopicCards(lately);
  const working = soonest(lately.map((topic) => ({ topic })), cards, 4, today);
  const yearly = dates.get(d.slug)?.n ?? 0;
  const passed = warrant.filter((r) => ["passed", "passed_amended", "consent"].includes(r.action ?? "")).length, failed = warrant.filter((r) => r.action === "failed").length;
  // A board that has hardly met has little to show but what it is for, so that comes first and open.
  const quiet = act.summarized === 0;
  const since = act.first ? `since ${fmtDate(act.first, { month: "short", year: "numeric" })}` : "";
  const figures = [
    yearly > 0 && <Stat key="m" icon="CalendarDays" label="Meetings" value={String(yearly)} note="in the last 12 months" href="#meetings" />,
    act.items > 0 && <Stat key="v" icon="Gavel" label="Voted on" value={act.voted.toLocaleString("en-US")} note={`of ${act.items.toLocaleString("en-US")} items ${since}`} href="#practice" />,
    act.items > 0 && <Stat key="d" icon="Clock" label="Put off" value={String(act.deferred)} note="to a later meeting" href="#practice" />,
    asks.asks > 0 && <Stat key="a" icon="MessagesSquare" label="Asked by other boards" value={String(asks.asks)} note={asks.open ? `${asks.open} with no sign yet` : "in the last 12 months"} href="#mentioned" />,
    seats.length > 0 && <Stat key="s" icon="Users" label="Seats" value={String(seats.length)} note={open ? `${open} open` : "all filled"} href="#members" />,
  ].filter((x) => !!x);

  const why = (
    <Fold key="why" id="why" title="Why does it exist?" open={research || quiet} gist={c ? (c.basis === "unknown" ? "Its charge, power and sources" : `Set up by: ${BASIS_LABEL[c.basis]}`) : "Its charge isn't in the record yet"}>
      <Why d={d} c={c} sel={sel.label} seats={seats.length} subs={subs} />
    </Fold>
  );
  const nav = [
    { id: "now", label: "Right now" }, ...(questions.length ? [{ id: "unanswered", label: "Open questions" }] : []),
    ...(act.items || p ? [{ id: "practice", label: "What it decides" }] : []),
    ...(mentions.length || refs.incoming.length || refs.outgoing.length ? [{ id: "mentioned", label: "Other boards" }] : []),
    ...(warrant.length ? [{ id: "town-meeting", label: "Town Meeting" }] : []),
    { id: "members", label: "Who serves" }, { id: "why", label: "Why it exists" }, ...(reports ? [{ id: "reports", label: "Did it do it?" }] : []),
  ];

  return (
    <div>
      <OpenOnHash />
      <FamilyHead family="boards" at="/boards" className="pb-2" name={<span className="inline-flex items-center gap-2.5"><BodyIcon slug={d.slug} name={d.name} size={24} />{d.name}</span>}
        line={<span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
          <SelectionTag s={sel} size={15} />
          {c && (
            <Help label={POWERS_LABEL[c.powers].means} trigger={
              <span className="inline-flex items-center gap-1 text-xs text-stone-600"><Icon name="Gavel" size={15} className="text-[var(--brand)]" />{POWERS_LABEL[c.powers].word}</span>
            }>{POWERS_LABEL[c.powers].means}</Help>
          )}
          {c?.kind && c.kind !== "standing" && <span className="inline-flex items-center gap-1 text-xs text-stone-600"><Icon name="Milestone" size={15} className="text-[var(--brand)]" />{KIND_LABEL[c.kind]}</span>}
          {parent && <span className="text-xs">Part of <Link href={`/boards/${parent.slug}`} className="text-[var(--brand)] hover:underline">{parent.name}</Link></span>}
        </span>}
        side={<span className="max-sm:hidden"><FilterMenu label="Board" all="All boards" allHref="/boards" current={d.slug} end
          options={[...getBoardDefs()].map((b) => ({ key: b.slug, label: shortBoardName(b.name), href: `/boards/${b.slug}`, icon: <BodyIcon slug={b.slug} name={b.name} size={16} className="text-stone-500" /> }))
            .sort((x, y) => x.label.localeCompare(y.label))} /></span>} />
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 pb-2">
        <p className="line-clamp-3 min-w-0 max-w-4xl flex-1 basis-80 leading-snug text-stone-700 sm:line-clamp-2">{firstSentence(c?.charge ?? p?.summary, 260)}</p>
        <FollowBoard slug={d.slug} picked={mine} />
      </div>
      <SectionNav items={nav} />

      <div id="now" className="flex scroll-mt-28 flex-col gap-4 pt-4">
        {figures.length > 1 && <div className="max-lg:order-last"><StatStrip>{figures}</StatStrip></div>}
        <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
          {working.length > 0 && <TopicSteps className="lg:col-span-7" title="What it is working on" topics={working} cards={cards} empty="" />}
          <MeetingsCard className={working.length ? "lg:col-span-5" : "lg:col-span-12"} d={d} act={act} today={today} step={step} rows={working.length > 2 ? 5 : 4} />
        </div>
      </div>

      <div className="mt-6">
        {quiet && why}
        {questions.length > 0 && (
          <Fold id="unanswered" title="Questions the record doesn't answer yet" gist={`${questions.length} ${questions.length === 1 ? "question" : "questions"}`} open={research}>
            <OpenGaps gaps={questions} showWho={false} research={research} />
          </Fold>
        )}
        {(act.items > 0 || p) && (
          <Fold id="practice" title="What does it decide?" open={research} gist={act.items ? <>{act.voted} votes in {act.summarized} {act.summarized === 1 ? "meeting" : "meetings"} {since}</> : undefined}>
            <Practice d={d} act={act} research={research} />
            {p && p.outcomes.length > 0 && <Outcomes outcomes={p.outcomes} />}
          </Fold>
        )}
        {(mentions.length > 0 || refs.incoming.length > 0 || refs.outgoing.length > 0) && (
          <Fold id="mentioned" title="What do other boards want from it?" open={research}
            gist={asks.asks ? <>{asks.asks} asked in 12 months{asks.open ? `, ${asks.open} with no sign yet` : ""}</> : asks.total ? `Named ${asks.total} times in 12 months` : "Matters sent back and forth"}>
            {mentions.length > 0 && <MentionsSection mentions={mentions} today={today} research={research} />}
            <WorksWith refs={refs} />
          </Fold>
        )}
        {warrant.length > 0 && (
          <Fold id="town-meeting" title="What has it brought to Town Meeting?" open={research} gist={<>{warrant.length} {warrant.length === 1 ? "article" : "articles"} since 2013: {passed} passed, {failed} failed</>}>
            <TmArticleList rows={warrant} />
            <p className="mt-2 text-sm"><Link href="/town-meeting/votes" className="text-[var(--brand)] hover:underline">How the town votes →</Link></p>
          </Fold>
        )}
        <Fold id="members" title="Who serves?" open={research} gist={seats.length ? <>{seats.length} seats{open ? `, ${open} open` : ", all filled"}</> : undefined}>
          {seats.length > 0 ? (
            <>
              <p className="mb-3 max-w-3xl text-sm text-stone-500">
                From the Town Clerk&rsquo;s list of board members{as_of ? ` (${longDate(as_of)})` : ""}.
                {seatSources(seats).length > 0 && <> Seats: {seatSources(seats).map((x) => `${x.n} ${x.label.toLowerCase()}`).join(", ")}.</>}
              </p>
              <MemberCards seats={seats} today={today} />
              <SeatLegend className="mt-3" />
              {open > 0 && <p className="mt-2 text-sm"><Link href="/involved" className="text-[var(--brand)] hover:underline">How to apply for an open seat →</Link></p>}
            </>
          ) : <Empty>This body isn&rsquo;t on the Town Clerk&rsquo;s list of board members.</Empty>}
          {pageRoster?.group_email && <p className="mt-2 text-sm text-stone-600">Write to the whole board: <a href={`mailto:${pageRoster.group_email}`} className="text-[var(--brand)] hover:underline">{pageRoster.group_email}</a></p>}
          {service.rows.length > 1 && service.years.length > 1 && <ServiceGrid service={service} research={research} />}
        </Fold>
        {!quiet && why}
        {reports && (
          <Fold id="reports" title="Did it do what it said?" open={research} gist={`Its annual reports, ${reports.years[0]}–${reports.years.at(-1)}`}>
            <BodyReports h={reports} research={research} sub />
          </Fold>
        )}
      </div>

      <div className="mt-6 space-y-2 text-sm">
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {hist && department && <li><Link href={`/government/${department}`} className="text-[var(--brand)] hover:underline">{displayName(hist)}, the department: numbers, plans and annual reports {hist.years[0]}–{hist.years.at(-1)} →</Link></li>}
          {goalsDoc && <li><a href={goalsDoc.url} target="_blank" rel="noreferrer" className="text-[var(--brand)] hover:underline">{goalsDoc.title} (town PDF) ↗</a></li>}
        </ul>
        {(c || p) && (
          <p className="text-xs text-stone-500">
            {c && <>Why it exists was {c.by === "human" ? "written by an editor" : "drafted by AI from the cited pages and checked against them"}{c.as_of ? ` (${longDate(c.as_of)})` : ""}. </>}
            {p && <>What it decides and its outcomes were {p.by === "human" ? "written by an editor" : "summarized by AI from its meeting summaries and annual reports"}; each outcome links to its source.</>}
          </p>
        )}
      </div>
    </div>
  );
}

/** What is posted next, then the latest meetings with their headlines. A dated step with no posted meeting gets a dashed leaf, so it never reads as one. */
function MeetingsCard({ d, act, today, step, rows, className }: {
  d: BoardDef; act: Awaited<ReturnType<typeof getBoardActivity>>; today: string; step: { date: string; what: string; topic: string } | null; rows: number; className: string;
}) {
  const written = d.profile?.by !== "human" ? d.profile?.as_of : undefined;
  const next = act.upcoming.filter((m) => m.date >= today).slice(0, 2);
  const expected = step && !next.some((m) => m.date <= step.date) ? step : null;
  const row = "grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-3 px-4 py-2 md:px-5";
  return (
    <section id="meetings" aria-labelledby="meetings-title" className={`scroll-mt-28 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-2.5 text-white md:px-5">
        <h2 id="meetings-title" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight"><Icon name="CalendarDays" size={18} className="text-[var(--accent)]" />Meetings</h2>
        {act.total > 0 && <Link href={`/meetings?board=${d.meeting_boards[0]}`} className="shrink-0 whitespace-nowrap rounded-full border border-white/30 px-3 py-1 text-sm hover:bg-white/10">All {act.total} →</Link>}
      </div>
      {act.total === 0 && !expected ? <p className="p-4 text-sm text-stone-600">No meetings of this body are in the town&rsquo;s agenda center or on video.</p> : (
        <ul className="divide-y divide-stone-100">
          {next.map((m) => (
            <li key={m.id} className={`${row} bg-[var(--brand)]/5`}>
              <DateLeaf date={m.date} />
              <p className="text-sm"><Link href={`/meetings/${m.id}`} className="font-semibold text-stone-900 hover:underline">{m.date === today ? "Today" : "Next meeting"}</Link>
                <span className="block text-stone-600">{m.agenda ? "Agenda posted" : "No agenda yet"}</span></p>
            </li>
          ))}
          {expected && (
            <li className={`${row} bg-stone-50`}>
              <DateLeaf date={expected.date} className="border-dashed opacity-75" />
              <p className="min-w-0 text-sm"><Link href={`/topics/${expected.topic}`} className="line-clamp-2 text-stone-800 hover:underline">{expected.what}</Link>
                <span className="block text-xs text-stone-500">Expected. No agenda posted yet.</span></p>
            </li>
          )}
          {act.recent.slice(0, rows).map((m) => (
            <li key={m.id} className={row}>
              <DateLeaf date={m.date} />
              <p className="min-w-0 self-center text-sm leading-snug">
                <Link href={`/meetings/${m.id}`} className={`hover:underline ${m.headline ? "line-clamp-2 text-stone-900" : "text-stone-600"}`}>{m.headline ?? (m.summarized ? "Meeting" : "No summary yet")}</Link>
                {written && m.summarized && m.date > written && <NewTag />}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A part inside a fold: a smaller heading, and an anchor other pages link to. */
const Part = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => (
  <section id={id} className="mt-8 scroll-mt-28"><h3 className="mb-3 font-semibold text-stone-900">{title}</h3>{children}</section>
);

function CiteLinks({ cites, field }: { cites: Cite[]; field: string | string[] }) {
  const fields = typeof field === "string" ? [field] : field;
  // Numbered as in the Sources list beside it.
  const cs = cites.map((x, n) => ({ x, n: n + 1 })).filter(({ x }) => fields.some((f) => x.supports.includes(f)));
  if (!cs.length) return null;
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-baseline">
      {cs.map(({ x, n: i }) => (
        <Help key={i} label={x.label} trigger={
          <a href={x.href} className="text-[11px] font-medium text-[var(--brand)] hover:underline">[{i}]</a>
        }>
          <span className="block font-medium">{x.label}</span>
          {x.quote && <span className="mt-1 block italic">&ldquo;{x.quote}&rdquo;</span>}
        </Help>
      ))}
    </span>
  );
}

function Fact({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1.5rem_8.5rem_1fr] items-baseline gap-x-2 py-2 text-sm">
      <Icon name={icon} size={15} className="translate-y-0.5 text-[var(--brand)]" />
      <dt className="font-medium text-stone-500">{label}</dt>
      <dd className="text-stone-800">{children}</dd>
    </div>
  );
}

function Why({ d, c, sel, seats, subs }: { d: BoardDef; c: Charter | null; sel: string; seats: number; subs: BoardDef[] }) {
  if (!c) {
    return (
      <Empty>We haven&rsquo;t found this body&rsquo;s charge in the record yet.</Empty>
    );
  }
  const unknown = <span className="text-stone-400">The record we hold doesn&rsquo;t say</span>;
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <dl className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-5">
          <Fact icon="ScrollText" label="Its charge">{c.charge ?? unknown}<CiteLinks cites={c.cites} field="charge" /></Fact>
          <Fact icon="Landmark" label="Set up by">
            {c.basis === "unknown" ? unknown : <>{BASIS_LABEL[c.basis]}{c.law ? `, ${c.law}` : ""}{c.established ? ` (${c.established})` : ""}</>}
            <CiteLinks cites={c.cites} field={["basis", "law", "established"]} />
          </Fact>
          <Fact icon="UserCheck" label="Members">
            {sel}{c.seats ? `; ${c.seats} seats` : seats ? `; ${seats} seats on the Town Clerk's list` : ""}{c.term_years ? `, ${c.term_years}-year terms` : ""}
            <CiteLinks cites={c.cites} field={["selection", "appointed_by", "seats", "term_years"]} />
          </Fact>
          <Fact icon="Gavel" label="Its power">
            <strong className="font-medium">{POWERS_LABEL[c.powers].word}.</strong> {POWERS_LABEL[c.powers].means}
            {c.decides?.length ? <span className="mt-1 block">Has the final say on: {c.decides.join("; ")}.</span> : null}
            {c.recommends_to?.length ? <span className="mt-1 block">Recommends to {c.recommends_to.map(bodyWords).join(" and ")}.</span> : null}
          </Fact>
          {c.kind === "ad_hoc" && <Fact icon="Hourglass" label="When it ends">{c.ends ?? unknown}<CiteLinks cites={c.cites} field="ends" /></Fact>}
          {subs.length > 0 && (
            <Fact icon="Users" label="Subcommittees">
              {subs.map((s, i) => <span key={s.slug}>{i > 0 && ", "}<Link href={`/boards/${s.slug}`} className="text-[var(--brand)] hover:underline">{s.name}</Link></span>)}
            </Fact>
          )}
        </dl>
        {c.cites.length > 0 && (
          <aside className="self-start rounded-2xl border border-stone-200 bg-[var(--paper)] p-4 text-sm">
            <p className="font-medium text-stone-900">Sources</p>
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-stone-700">
              {c.cites.map((x, i) => (
                <li key={i}>
                  <a href={x.href} className="text-[var(--brand)] hover:underline">{x.label}</a>
                  {x.quote && <span className="mt-0.5 block text-xs italic text-stone-500">&ldquo;{x.quote}&rdquo;</span>}
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>
    </>
  );
}

function Practice({ d, act, research }: { d: BoardDef; act: Awaited<ReturnType<typeof getBoardActivity>>; research: boolean }) {
  const p = d.profile;
  const bars = [
    { label: "Voted on", n: act.voted, kind: "done" as const },
    { label: "Discussed", n: act.discussed, kind: "active" as const },
    { label: "Put off", n: act.deferred, kind: "attention" as const },
  ];
  const max = Math.max(1, ...bars.map((b) => b.n));
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {p ? (
            <>
              <p className="leading-relaxed text-stone-800">{p.summary}</p>
              <p className="flex gap-2 leading-relaxed text-stone-700"><Icon name="ArrowRight" size={16} className="mt-1 shrink-0 text-[var(--brand)]" />{p.pattern}</p>
              {p.focus.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">What it mostly talks about</p>
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {p.focus.map((f) => <li key={f} className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-sm text-stone-700">{f}</li>)}
                  </ul>
                </div>
              )}
              {p.good_to_know?.length ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Good to know</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-stone-700">{p.good_to_know.map((g, i) => <li key={i}>{g}</li>)}</ul>
                </div>
              ) : null}
            </>
          ) : <Empty>Not enough meetings summarized yet to say what it does in practice.</Empty>}
          {p && p.by !== "human" && (
            <WrittenNote what="This profile" date={p.as_of} noun="summarized meeting" href="#meetings"
              since={act.summarizedDates.filter((x) => x > p.as_of!).length} />
          )}
          {act.topics.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Topics it works on</p>
              <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {act.topics.map((t) => <li key={t.topic_id}><Link href={`/topics/${t.topic_id}`} className="text-[var(--brand)] hover:underline">{t.title}</Link> <span className="text-stone-400 tabular-nums">{t.n}</span></li>)}
              </ul>
            </div>
          )}
        </div>
        <aside className="self-start rounded-2xl border border-stone-200 bg-white p-4 text-sm">
          <p className="font-medium text-stone-900">From {act.summarized} summarized meeting{act.summarized === 1 ? "" : "s"}</p>
          <p className="text-xs text-stone-500">{act.items} agenda items{act.first ? ` since ${longDate(act.first)}` : ""}</p>
          <ul className="mt-3 space-y-2">
            {bars.map((b) => (
              <li key={b.label}>
                <span className="flex justify-between text-xs text-stone-600"><span>{b.label}</span><span className="tabular-nums">{b.n}</span></span>
                <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <span className="block h-full rounded-full" style={{ width: `${(b.n / max) * 100}%`, background: `var(--status-${b.kind})` }} />
                </span>
              </li>
            ))}
          </ul>
          {act.elsewhere.length > 0 && (
            <div className="mt-4">
              <p className="font-medium text-stone-900">Decided by someone else</p>
              <p className="text-xs text-stone-500">Items it took up where another body has the final say</p>
              <ul className="mt-1.5 space-y-0.5 text-stone-700">
                {act.elsewhere.slice(0, research ? 6 : 4).map((e) => <li key={e.body} className="flex justify-between gap-2"><span>{e.body}</span><span className="tabular-nums text-stone-500">{e.n}</span></li>)}
              </ul>
            </div>
          )}
          {act.perYear.length > 1 && (
            <div className="mt-4">
              <p className="font-medium text-stone-900">Meetings on record by year</p>
              <ul className="mt-1.5 flex items-end gap-2">
                {act.perYear.map((y) => (
                  <li key={y.year} className="flex flex-col items-center gap-0.5 text-[11px] text-stone-500">
                    <span className="tabular-nums">{y.n}</span>
                    <span className="block w-6 rounded-t bg-[var(--brand)]/60" style={{ height: `${(y.n / Math.max(...act.perYear.map((x) => x.n))) * 40 + 2}px` }} />
                    <span>{y.year}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
      {act.votes.length > 0 && (
        <div className="mt-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Latest votes</p>
          <ul className="mt-1 divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-4">
            {act.votes.slice(0, research ? 12 : 6).map((v) => (
              <li key={`${v.meeting}-${v.idx}`} className="grid gap-x-4 py-2 text-sm sm:grid-cols-[6.5rem_1fr]">
                <span className="text-stone-500 tabular-nums">{longDate(v.date)}</span>
                <span>
                  <Link href={`/meetings/${v.meeting}?item=${v.idx}`} className="font-medium text-stone-900 hover:text-[var(--brand)] hover:underline">{v.title}</Link>
                  {(v.outcome || v.vote) && <span className="block text-stone-600">{[v.outcome, v.vote].filter(Boolean).join(" · ")}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function Outcomes({ outcomes }: { outcomes: Outcome[] }) {
  const sorted = [...outcomes].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Part id="outcomes" title="Major outcomes">
      <ol className="relative space-y-4 border-l border-stone-200 pl-6">
        {sorted.map((o, i) => {
          const k = OUTCOME[o.kind] ?? OUTCOME.changed;
          const yearOnly = o.ref.startsWith("doc:") && o.date.endsWith("-12-31");
          return (
            <li key={i} className="relative">
              <span className="absolute -left-[2.05rem] top-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-stone-200 bg-white">
                <Icon name={k.icon} size={13} className="text-[var(--brand)]" />
              </span>
              <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{k.word} · {yearOnly ? `${o.date.slice(0, 4)} annual report` : longDate(o.date)}</p>
              <p className="mt-0.5 text-stone-800">{o.what} <Link href={refHref(o.ref)} className="whitespace-nowrap text-sm text-[var(--brand)] hover:underline">Source →</Link></p>
            </li>
          );
        })}
      </ol>
    </Part>
  );
}

/** Which bodies send matters here and where this one sends them on: read off summary items' decisions by rule. */
function WorksWith({ refs }: { refs: Referrals }) {
  if (!refs.incoming.length && !refs.outgoing.length) return null;
  const col = (title: string, icon: "ArrowRight" | "Network", rows: BodyCount[], none: string) => (
    <div>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500"><Icon name={icon} size={13} />{title}</p>
      {rows.length ? (
        <ul className="mt-1 divide-y divide-stone-100">
          {rows.slice(0, 8).map((r) => (
            <li key={r.slug} className="py-1.5 text-sm">
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-900">
                <BodyIcon slug={r.slug} name={r.name} size={15} />
                {r.href ? <Link href={r.href} className="text-[var(--brand)] hover:underline">{r.name}</Link> : r.name}
              </span>
              <span className="ml-2 text-stone-500 tabular-nums">{r.n} {r.n === 1 ? "item" : "items"}</span>
              <p className="text-xs text-stone-500">
                Latest: <Link href={`/meetings/${r.latest.meeting}${r.latest.item != null ? `?item=${r.latest.item}` : ""}`} className="hover:underline">
                  {r.latest.title || "meeting item"}</Link> · {longDate(r.latest.date)}
              </p>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-sm text-stone-500">{none}</p>}
    </div>
  );
  return (
    <Part id="works-with" title="Works with">
      <p className="-mt-1 mb-3 max-w-3xl text-sm text-stone-500">
        Where a meeting summary says the decision goes to another body. Counted from the summaries, not from any charter.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {col("Sends on to", "ArrowRight", refs.outgoing, "No item here has been sent on to another body.")}
        {col("Sent here by", "Network", refs.incoming, "No other body has sent an item here.")}
      </div>
    </Part>
  );
}

function ServiceGrid({ service, research }: { service: ReturnType<typeof serviceHistory>; research: boolean }) {
  const years = research ? service.years : service.years.slice(-8);
  const rows = service.rows.filter((r) => years.some((y) => r.years.has(y))).slice(0, research ? 60 : 24);
  return (
    <div className="mt-8">
      <p className="font-medium text-stone-900">Members over time</p>
      <p className="mb-3 max-w-3xl text-sm text-stone-500">
        A dot means that year&rsquo;s annual town report names the person on this body (the last column is the Town Clerk&rsquo;s current list).
        It shows who the reports mention, not exact terms.{!research && service.years.length > years.length && " Research view shows every year."}
      </p>
      <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-xs text-stone-500">
              <th className="sticky left-0 bg-white px-3 py-2 text-left font-medium">Person</th>
              {years.map((y) => <th key={y} className="px-1.5 py-2 font-medium tabular-nums">{y}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="sticky left-0 whitespace-nowrap bg-white px-3 py-1.5 text-stone-800">
                  {r.name}{r.now && <span className="ml-2 text-xs text-stone-500">now{r.role ? `, ${r.role}` : ""}</span>}
                </td>
                {years.map((y) => {
                  const role = r.years.get(y);
                  return (
                    <td key={y} className="px-1.5 py-1.5 text-center">
                      {role ? (
                        <Help label={`${y}: ${role}`} trigger={
                          <span className={`inline-block h-3 w-3 rounded-full ${/\bchair/i.test(role) && !/vice/i.test(role) ? "bg-[var(--brand)]" : "bg-[var(--brand)]/45"}`} />
                        }>{y}: {role}</Help>
                      ) : <span className="inline-block h-3 w-3" />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 flex items-center gap-3 text-xs text-stone-500">
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full bg-[var(--brand)]" />Chair that year</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full bg-[var(--brand)]/45" />Named on the board</span>
      </p>
    </div>
  );
}
