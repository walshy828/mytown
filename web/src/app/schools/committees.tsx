/** The school committees' side of a Schools page: headlines on the first screen, then a chapter with what they did and what to read. */
import Link from "next/link";
import { Fold, FoldLine } from "@/components/fold";
import { Help } from "@/components/help";
import { More } from "@/components/more";
import { Empty } from "@/components/ui";
import { BodyIcon, Icon, VoteDots } from "@/components/visual";
import { shortBoardName } from "@/lib/board-order";
import { lede } from "@/lib/headlines";
import { type CommitteeItem, type CommitteeStory, getCommitteePapers, getCommitteeStories, getOtherBoardItems, isJointBody, isRegionalBody, type OtherItem, PAPER, type Paper } from "@/lib/school-committees";
import type { SchoolsPlan } from "@/lib/schools";
import { areaVisual, parseVote } from "@/lib/visual";
import { Chapter, Panel } from "./parts";
import { day, mentions, todayHere } from "./shared";

type School = SchoolsPlan["schools"][number];
type Event = SchoolsPlan["calendar"]["events"][number];
/** `own`: the items about this school, on a school's own page. */
export type SchoolStory = CommitteeStory & { own: CommitteeItem[] };
export type CommitteeNews = { stories: SchoolStory[]; papers: Paper[]; others: OtherItem[] };

const about = (i: { title: string; topic_id?: string | null }) => `${i.title} ${(i.topic_id ?? "").replaceAll("-", " ")}`;

/** At most three from one packet before the next packet's turn, so one long meeting doesn't fill the list. */
function spread(papers: Paper[]) {
  const n = new Map<number, number>();
  const turn = new Map(papers.map((p) => { const k = n.get(p.document_id) ?? 0; n.set(p.document_id, k + 1); return [p, Math.floor(k / 3)]; }));
  return [...papers].sort((a, b) => turn.get(a)! - turn.get(b)!);
}

/**
 * The committees' news for /schools (no school), or for one school: its own committee's meetings and the joint ones,
 * leaving out a meeting or paper that is only about another school.
 */
export async function getCommitteeNews(schools: School[], school?: School): Promise<CommitteeNews> {
  const [stories, papers, others] = await Promise.all([getCommitteeStories(), getCommitteePapers(), getOtherBoardItems()]);
  if (!school) return { stories: stories.map((s) => ({ ...s, own: [] })), papers: spread(papers), others };
  const rest = schools.filter((s) => s.id !== school.id);
  const elsewhere = (text: string) => !mentions(text, school) && rest.some((s) => mentions(text, s));
  const ours = (slug: string) => isJointBody(slug) || isRegionalBody(slug) === !!school.regional;
  return {
    stories: stories.filter((s) => ours(s.board_slug)).flatMap((s) => {
      const items = s.items.filter((i) => !elsewhere(about(i)));
      // On the regional committee everything is about Algonquin, so nothing needs pointing out.
      const own = isRegionalBody(s.board_slug) ? [] : items.filter((i) => mentions(about(i), school));
      // A meeting mostly about another school is that school's news, even with one shared item in it.
      const mostly = own.length > 0 || items.length * 2 >= s.items.length;
      return items.length && mostly ? [{ ...s, items, own }] : [];
    }),
    // The school's own papers first; both lists are newest first already.
    papers: [...papers].filter((p) => ours(p.board_slug) && !elsewhere(p.title))
      .sort((a, b) => Number(mentions(b.title, school)) - Number(mentions(a.title, school))),
    others: others.filter((i) => (school.regional ? mentions(about(i), school) : !elsewhere(about(i)))),
  };
}

const itemHref = (meeting: number, i: CommitteeItem) => `/meetings/${meeting}?item=${i.idx}#item-${i.idx}`;

/** A subcommittee by its own name: "Regional Operational Budget Subcommittee". */
const bodyLabel = (board: string) => shortBoardName(board).replace(/School Committee (?=.*Subcommittee)/, "");
const tally = (vote: string | null) => { const v = parseVote(vote); return v ? `${v.yes}-${v.no}${v.abstain ? `-${v.abstain}` : ""}` : null; };

/** A vote as dots, "Decision by Jan 14", else nothing: talk needs no label. */
function Outcome({ i, today }: { i: CommitteeItem; today: string }) {
  const t = i.status === "voted" ? tally(i.vote) : null, cls = "whitespace-nowrap text-xs text-stone-600";
  if (t) return <VoteDots vote={t} className={`shrink-0 ${cls}`} />;
  if (i.status === "voted") return <span className={`inline-flex items-center gap-1 ${cls}`}><Icon name="Check" size={12} className="text-[var(--brand)]" />Voted</span>;
  if (i.decide_by && i.decide_by >= today) return <span className={`inline-flex items-center gap-1 ${cls}`}><Icon name="CalendarClock" size={12} className="text-[var(--brand)]" />Decision by {day(i.decide_by)}</span>;
  return null;
}

/** The meeting's date as a leaf off a calendar: the picture that says "a meeting happened". */
function DateLeaf({ date }: { date: string }) {
  const [month, d] = day(date).split(" ");
  return (
    <span className="block w-10 shrink-0 self-start overflow-hidden rounded-md border border-stone-300 bg-white text-center leading-none">
      <span className="block bg-[var(--brand)] py-[3px] text-[10px] font-semibold uppercase tracking-wide text-white">{month}</span>{" "}
      <span className="block py-1 font-display text-lg font-semibold leading-none tabular-nums text-[var(--brand-ink)]">{d}</span>
    </span>
  );
}

/** The one fact a tile shows as a picture: its main counted vote, else the next decision it set up, else how much it took up. */
function TileFact({ s, today }: { s: SchoolStory; today: string }) {
  const main = s.items.filter((i) => i.category !== "nice");
  const vote = main.find((i) => i.status === "voted" && tally(i.vote));
  const next = main.filter((i) => i.decide_by && i.decide_by >= today).sort((a, b) => a.decide_by!.localeCompare(b.decide_by!))[0];
  const i = vote ?? next;
  return (
    <p className="flex min-w-0 items-center gap-2 text-xs text-stone-600">
      {i ? <><Outcome i={i} today={today} />{vote && <span className="truncate" title={vote.title}>{vote.title}</span>}</>
        : <><Icon name="ListChecks" size={12} className="text-[var(--brand)]" />{s.items.length} item{s.items.length === 1 ? "" : "s"} taken up</>}
    </p>
  );
}

/**
 * First screen, under What's being decided: the committees' newest meetings as white tiles on the schools tint, so it
 * reads as its own thing beside the step bars above and the newsletter list on the right. `roomy` adds the start of each
 * summary when few decisions leave space; `next` goes here when no other card shows the next date.
 */
export function CommitteeCard({ stories, n, roomy = false, next, short, className = "" }: { stories: SchoolStory[]; n: number; roomy?: boolean; next?: Event; short?: string; className?: string }) {
  const today = todayHere(), look = areaVisual({ area_id: "schools" });
  return (
    <section id="committee-news" aria-labelledby="committee-title" style={{ background: look.tint }}
      className={`flex scroll-mt-28 flex-col rounded-2xl border border-[var(--brand)]/20 p-2.5 shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-2 px-1.5 pb-2">
        <h2 id="committee-title" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]"><Icon name={look.icon} size={18} className="text-[var(--brand)]" />From the school committees</h2>
        <Link href="#committees" className="shrink-0 whitespace-nowrap text-sm text-[var(--brand)] hover:underline"><span className="sm:hidden">Files ↓</span><span className="max-sm:hidden">More and files ↓</span></Link>
      </div>
      {stories.length ? (
        <ul className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2 [&>*]:min-w-0">
          {stories.slice(0, n).map((s, i) => (
            <li key={s.id} className={`relative flex gap-2.5 rounded-xl bg-white p-2 transition-shadow hover:shadow-md ${i > 2 ? "max-sm:hidden" : ""}`}>
              <DateLeaf date={s.date} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="truncate text-xs font-semibold leading-none text-stone-600" title={s.board}>{bodyLabel(s.board)}</p>
                <h3 className="text-sm font-medium leading-snug text-stone-900"><Link href={`/meetings/${s.id}`} className="after:absolute after:inset-0 after:rounded-xl hover:underline">{s.title}</Link></h3>
                {roomy && s.summary && <p className="line-clamp-2 text-[13px] leading-snug text-stone-600">{lede(s.summary)}</p>}
                <div className="mt-auto">
                  {short && s.own[0]
                    ? <p className="truncate text-xs text-stone-600">On {short}: <Link href={itemHref(s.id, s.own[0])} title={s.own[0].title} className="relative z-10 text-[var(--brand)] hover:underline">{s.own[0].title}</Link></p>
                    : <TileFact s={s} today={today} />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : <div className="rounded-xl bg-white p-4"><Empty>No committee meetings have been summarized in the last four months.</Empty></div>}
      {next && (
        <a href="#next" className="mt-2 flex items-baseline gap-2 px-1.5 py-1 text-sm hover:underline">
          <Icon name="CalendarClock" size={14} className="translate-y-0.5 text-[var(--brand)]" />
          <span className="min-w-0"><span className="font-semibold text-stone-900">Next date, {day(next.date)}:</span> <span className="text-stone-700">{next.what}</span></span>
        </a>
      )}
    </section>
  );
}

/** One meeting, folded to its headline: open, everything it took up and what came of it. */
function Meeting({ s, today, open }: { s: SchoolStory; today: string; open: boolean }) {
  // This school's items first, then the ones that matter most; housekeeping last.
  const weight = (i: CommitteeItem) => (s.own.includes(i) ? 0 : i.category === "nice" ? 2 : 1);
  const items = [...s.items].sort((a, b) => weight(a) - weight(b) || a.idx - b.idx);
  const votes = s.items.filter((i) => i.status === "voted").length;
  return (
    <li className="py-2">
      <FoldLine open={open} line={<span className="flex gap-2.5 text-sm leading-snug"><DateLeaf date={s.date} /><span className="min-w-0">
        <span className="block text-xs text-stone-500"><span className="font-semibold text-stone-700">{bodyLabel(s.board)}</span> · {s.items.length} item{s.items.length === 1 ? "" : "s"}{votes ? `, ${votes} vote${votes === 1 ? "" : "s"}` : ""}</span>
        <span className="font-medium text-stone-900">{s.title}</span></span></span>}>
        <div className="pb-1 pl-[21px] pt-2 sm:pl-[71px]">
          <ul className="space-y-1.5 text-sm">
            {items.map((i) => (
              <li key={i.idx} className="flex flex-wrap items-baseline gap-x-2.5">
                <Link href={itemHref(s.id, i)} className={`min-w-0 hover:underline ${i.category === "nice" && !s.own.includes(i) ? "text-stone-600" : "text-[var(--brand)]"}`}>{i.title}</Link><Outcome i={i} today={today} />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm"><Link href={`/meetings/${s.id}`} className="text-[var(--brand)] hover:underline">Read the meeting →</Link></p>
        </div>
      </FoldLine>
    </li>
  );
}

function Papers({ papers }: { papers: Paper[] }) {
  return (
    <ul className="divide-y divide-stone-100">
      {papers.map((p) => (
        <li key={`${p.document_id}-${p.page}`} className="flex gap-2.5 py-2 text-sm leading-snug">
          <Icon name={PAPER[p.kind].icon} size={16} className="mt-0.5 shrink-0 text-[var(--brand)]" />
          <span className="min-w-0">
            <Link href={`/documents/${p.document_id}?page=${p.page}`} className="font-medium text-stone-900 hover:underline">{p.title}</Link>
            <span className="block text-xs text-stone-500">{PAPER[p.kind].word} · {shortBoardName(p.board)}, {day(p.date)}, page {p.page}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const MEETINGS = 4, PAPERS = 6;

/** The chapter: what the committees took up, meeting by meeting, beside the papers they were shown. `children`: more folds. */
export function CommitteesChapter({ news, short, today, research, children }: { news: CommitteeNews; short?: string; today: string; research: boolean; children?: React.ReactNode }) {
  const { stories, papers, others } = news;
  const votes = stories.reduce((t, s) => t + s.items.filter((i) => i.status === "voted").length, 0);
  const from = stories.at(-1)?.date;
  const meetings = (list: SchoolStory[], first: number) => <ul className="divide-y divide-stone-100">{list.map((s, i) => <Meeting key={s.id} s={s} today={today} open={first + i === 0} />)}</ul>;
  return (
    <Chapter id="committees" title="What are the school committees working on?"
      answer={<>The principals&apos; newsletters say what is happening at school. The committees set the budget, the policies and the building plans.{" "}
        {stories.length && from ? <>{stories.length} meeting{stories.length === 1 ? "" : "s"}{short ? ` that touch ${short}` : ""} since {day(from)} {stories.length === 1 ? "is" : "are"} summarized here, with {votes} vote{votes === 1 ? "" : "s"}.</> : null}</>}>
      <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <div className="lg:col-span-7">
          <Panel icon="Vote" title="Meeting by meeting" note={short ? `Newest first. Items about ${short} come first in each.` : "Newest first. Open one for everything it took up."}>
            {stories.length ? <>
              {meetings(stories.slice(0, MEETINGS), 0)}
              <More count={stories.length - MEETINGS} noun="meetings" label={`Show ${stories.length - MEETINGS} earlier meeting${stories.length - MEETINGS === 1 ? "" : "s"}`}>{meetings(stories.slice(MEETINGS), MEETINGS)}</More>
            </> : <Empty>No committee meetings have been summarized in the last four months.</Empty>}
          </Panel>
        </div>
        <div className="lg:col-span-5">
          <Panel icon="Files" title={<>What they were shown <Help label="How these are picked">Slides, plans, reports and memos from the committees&apos; meeting packets in the last four months, found by their title pages. Routine papers such as minutes, warrants and monthly spending are left out, and a memo that comes back each month shows once, at its latest.</Help></>} note="Each opens at its page in the meeting packet.">
            {papers.length ? <>
              <Papers papers={papers.slice(0, PAPERS)} />
              <More count={papers.length - PAPERS} noun="files"><Papers papers={papers.slice(PAPERS)} /></More>
            </> : <Empty>No presentations or memos found in recent packets.</Empty>}
          </Panel>
        </div>
      </div>
      <div className="mt-3">
        {others.length > 0 && (
          <Fold sub id="other-boards" open={research} title="What other town boards said about the schools" gist={`${others.length} item${others.length === 1 ? "" : "s"}, latest ${shortBoardName(others[0].board)}, ${day(others[0].date)}`}>
            <ul className="divide-y divide-stone-100 text-sm">
              {others.map((i) => (
                <li key={`${i.meeting_id}-${i.idx}`} className="flex gap-2.5 py-2 leading-snug">
                  <BodyIcon slug={i.board_slug} name={i.board} size={16} className="mt-0.5 shrink-0 text-[var(--brand)]" />
                  <span className="min-w-0"><span className="block text-xs text-stone-500"><span className="font-semibold text-stone-700">{shortBoardName(i.board)}</span> · {day(i.date)}</span>
                    <Link href={itemHref(i.meeting_id, i)} className="font-medium text-stone-900 hover:underline">{i.title}</Link> <Outcome i={i} today={today} /></span>
                </li>
              ))}
            </ul>
          </Fold>
        )}
        {children}
      </div>
    </Chapter>
  );
}
