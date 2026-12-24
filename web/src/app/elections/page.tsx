import Link from "next/link";
import { Suspense } from "react";
import { Chapter, Panel } from "@/app/schools/parts";
import { VoteBar } from "@/components/article-story";
import { FamilyHead } from "@/components/family-tabs";
import { DateLeaf } from "@/components/date-leaf";
import { Fold } from "@/components/fold";
import { Stat, StatStrip } from "@/components/stat-strip";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { Icon, StatusPill } from "@/components/visual";
import { ACTION_LABEL, type Article, type Contest, type Election, getElections, type Question, questionName } from "@/lib/elections";
import { getTownRecord } from "@/lib/town-record";
import { getView } from "@/lib/view";

export const metadata = { title: "Town elections" };

const n = (v: number) => v.toLocaleString("en-US");
const long = (d: string) => fmtDate(d, { month: "long", day: "numeric", year: "numeric" });
const source = (e: Election, page: number) => `/documents/${e.doc}?page=${page}`;
const LINK = "text-[var(--brand)] hover:underline";

export default function ElectionsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Elections />
    </Suspense>
  );
}

/** Town elections from the Town Clerk's results: ballot questions, turnout, who ran (docs/town-article-design.md). */
async function Elections() {
  const [view, record] = await Promise.all([getView(), getTownRecord()]);
  const research = view === "research";
  const all = getElections();
  const questions = all.flatMap((e) => e.questions.map((q) => ({ e, q })));
  const counted = all.filter((e) => e.ballots_cast && e.registered_voters);
  const share = (e: Election) => (e.ballots_cast! / e.registered_voters!) * 100;
  const top = [...counted].sort((a, b) => share(b) - share(a))[0];
  const contests = all.flatMap((e) => e.contests), contested = contests.filter((c) => c.contested).length;
  const onRecord = (a: Article) => record.find((r) => r.meeting_date === a.date && r.num === a.num);

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <FamilyHead family="votes" at="/elections" className="" />
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="max-w-3xl">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Town elections</h1>
            <p className="mt-0.5 text-sm text-stone-600">Ballot questions and who was elected, from the Town Clerk&apos;s results. State and national elections aren&apos;t here.</p>
          </div>
          <a href="/elections/download" className={`inline-flex items-center gap-1.5 text-sm ${LINK}`}><Icon name="Download" size={14} />Download as CSV</a>
        </div>
        {all.length > 0 && (
          <StatStrip>
            <Stat icon="Vote" label="Ballot questions" value={String(questions.length)} note={`${questions.filter((x) => x.q.passed).length} passed since ${all.at(-1)!.date.slice(0, 4)}`} href="#questions" />
            {counted[0] && <Stat icon="Users" label="Latest turnout" value={`${share(counted[0]).toFixed(0)}%`} note={`${n(counted[0].ballots_cast!)} ballots, ${fmtDate(counted[0].date, { month: "long", year: "numeric" })}`} href="#turnout" />}
            {top && <Stat icon="TrendingUp" label="Highest turnout" value={`${share(top).toFixed(0)}%`} note={`${n(top.ballots_cast!)} ballots, ${fmtDate(top.date, { month: "long", year: "numeric" })}`} href="#turnout" />}
            <Stat icon="Scale" label="Races with a choice" value={`${contested} of ${contests.length}`} note="more candidates than seats" href="#offices" />
          </StatStrip>
        )}
      </div>

      {all.length === 0 ? <Empty>No election results have been read yet.</Empty> : (
        <>
          <Chapter id="questions" title="Ballot questions"
            answer="An override or debt exclusion raises taxes beyond the yearly limit only if voters pass it here, after Town Meeting has approved the spending.">
            <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
              {questions.map(({ e, q }) => (
                <li key={`${e.date}-${q.page}-${q.num}`} id={`q-${e.date}-${q.page}-${q.num ?? ""}`} className="grid scroll-mt-28 gap-x-8 gap-y-3 px-4 py-4 md:px-5 lg:grid-cols-[minmax(0,1fr)_19rem] [&>*]:min-w-0">
                  <div className="flex gap-4">
                    <DateLeaf date={e.date} />
                    <div className="min-w-0">
                      <p className="text-xs text-stone-600"><strong className="font-semibold">{questionName(q.num)}</strong> · {long(e.date)}</p>
                      <h3 className="mt-0.5 font-display text-lg font-semibold leading-snug text-[var(--brand-ink)]">{q.about ?? questionName(q.num)}</h3>
                      {q.article && <AtTownMeeting a={q.article} row={onRecord(q.article)} />}
                      {q.basis && <p className="mt-1 text-xs text-stone-500">{q.basis.text} <Link href={`/meetings/${q.basis.meeting}`} className={LINK}>That meeting</Link></p>}
                      {research && <p className="mt-1 text-xs"><Link href={source(e, q.page)} className={LINK}>Town Clerk&apos;s results, p. {q.page}</Link></p>}
                    </div>
                  </div>
                  <div>
                    <StatusPill kind={q.passed ? "done" : "urgent"} icon={q.passed ? undefined : "X"}>{q.passed ? "Passed" : "Failed"}</StatusPill>
                    <div className="mt-2 max-w-xs"><VoteBar yes={q.yes} no={q.no} slim /></div>
                    {q.blanks > 0 && <p className="mt-0.5 text-xs text-stone-500">{n(q.blanks)} left it blank</p>}
                  </div>
                </li>
              ))}
            </ul>
          </Chapter>

          {counted.length > 1 && (
            <Chapter id="turnout" title="How many people vote" answer={<>Ballots cast as a share of registered voters{all.length > counted.length ? `. The results for ${all.at(-1)!.date.slice(0, 4)} to ${all.find((e) => !counted.includes(e))!.date.slice(0, 4)} don't print the number of registered voters` : ""}.</>}>
              <Panel icon="Users" title="Turnout by election">
                <ol className="flex items-end gap-1 pb-1 sm:gap-4">
                  {[...counted].reverse().map((e) => (
                    <li key={e.date} className="relative min-w-0 flex-1">
                      <a href={`#e-${e.date}`} title={`${long(e.date)}: ${n(e.ballots_cast!)} of ${n(e.registered_voters!)} registered voters`} className="group block text-center text-[11px] text-stone-600 sm:text-xs">
                        <span className="block font-semibold tabular-nums text-stone-900">{share(e).toFixed(0)}%</span>
                        <span aria-hidden className="mx-auto mt-1 block max-w-12 rounded-t bg-[var(--brand)] group-hover:opacity-80" style={{ height: `${(share(e) / share(top)) * 120}px` }} />
                        <span className="block border-t border-stone-300 pt-1 tabular-nums">{fmtDate(e.date, { month: "short" })}<br /><span className="sm:hidden">&rsquo;{e.date.slice(2, 4)}</span><span className="max-sm:hidden">{e.date.slice(0, 4)}</span></span>
                        <span className="sr-only">, {n(e.ballots_cast!)} ballots</span>
                      </a>
                    </li>
                  ))}
                </ol>
              </Panel>
            </Chapter>
          )}

          <Chapter id="offices" title="Who was elected" answer="Races with more candidates than seats come first; a check marks who won.">
            <div className="border-t border-stone-200">
              {all.filter((e) => e.contests.length > 0).map((e, i) => <Offices key={e.date} e={e} open={research || i === 0} research={research} />)}
            </div>
          </Chapter>
        </>
      )}
      <SimpleFoot research={research} />
    </div>
  );
}

function AtTownMeeting({ a, row }: { a: Article; row?: { tm_key: string; num: number } }) {
  const href = row ? `/town-meeting/${row.tm_key}/${row.num}` : a.doc ? `/documents/${a.doc}${a.page ? `?page=${a.page}` : ""}` : null;
  const text = `Town Meeting, ${long(a.date)}, Article ${a.num}${a.action ? `: ${ACTION_LABEL[a.action] ?? a.action}` : ""}`;
  return (
    <p className="mt-1 flex items-start gap-1.5 text-sm text-stone-700">
      <Icon name="Landmark" size={14} className="mt-0.5 text-stone-500" />
      {href ? <Link href={href} className={LINK}>{text}</Link> : text}
    </p>
  );
}

function Offices({ e, open, research }: { e: Election; open: boolean; research: boolean }) {
  const races = e.contests.filter((c) => c.contested), rest = e.contests.filter((c) => !c.contested);
  const gist = [e.ballots_cast ? `${n(e.ballots_cast)} ballots` : null, `${e.contests.length} office${e.contests.length === 1 ? "" : "s"}`,
    races.length ? `${races.length} contested` : "none contested"].filter(Boolean).join(" · ");
  const name = (c: Contest) => <>{c.office}{c.term ? <span className="font-normal text-stone-500"> · {c.term}</span> : null}</>;
  return (
    <Fold sub id={`e-${e.date}`} title={`${long(e.date)}${e.kind === "special" ? " (special)" : ""}`} gist={gist} open={open}>
      <div className="space-y-4">
        {races.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            {races.map((c, i) => <Race key={i} c={c} title={name(c)} href={research ? source(e, c.page) : null} />)}
          </div>
        )}
        {rest.length > 0 && (
          <div>
            <h4 className="mb-1.5 text-sm font-semibold text-stone-700">No contest</h4>
            <ul className="grid gap-x-8 text-sm md:grid-cols-2">
              {rest.map((c, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4 border-b border-stone-200 py-1.5">
                  <span className="min-w-0 text-stone-600">{name(c)}</span>
                  <span className="min-w-0 text-right text-stone-900">{c.winners.join(", ") || <span className="text-stone-500">{c.candidates.length ? "no winner recorded" : "no candidate on the ballot"}</span>}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {research && <p className="text-xs"><Link href={source(e, e.page ?? e.contests[0].page)} className={LINK}>The Town Clerk&apos;s results</Link></p>}
      </div>
    </Fold>
  );
}

/** One contested race: a bar per candidate on one scale, winners checked. */
function Race({ c, title, href }: { c: Contest; title: React.ReactNode; href: string | null }) {
  const list = [...c.candidates].sort((a, b) => b.votes - a.votes), max = list[0]?.votes || 1;
  return (
    <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 text-sm">
      <h4 className="font-semibold text-stone-900">{href ? <Link href={href} className="hover:underline">{title}</Link> : title}</h4>
      <p className="text-xs text-stone-500">{c.seats} seat{c.seats === 1 ? "" : "s"}, {list.length} candidates</p>
      <ul className="mt-2.5 space-y-2">
        {list.map((p) => {
          const won = c.winners.includes(p.name);
          return (
            <li key={p.name} className="grid grid-cols-[1rem_minmax(0,9rem)_minmax(0,1fr)_3rem] items-center gap-2">
              {won ? <Icon name="Check" size={14} strokeWidth={2.5} className="text-[var(--brand)]" label="Won" /> : <span />}
              <span className={won ? "font-medium text-stone-900" : "text-stone-600"}>{p.name}</span>
              <span aria-hidden className={`h-2.5 rounded-sm ${won ? "bg-[var(--brand)]" : "bg-[var(--brand)]/35"}`} style={{ width: `${(p.votes / max) * 100}%` }} />
              <span className="text-right tabular-nums text-stone-700">{n(p.votes)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
