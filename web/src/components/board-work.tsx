/**
 * The two chapters of a board's page about its work (docs/boards-design.md):
 *   BoardResults  What has it done?             milestones over time beside its latest votes
 *   FinalSayPath  Who makes the final decision? this board → the bodies that decide after it → Town Meeting → voters,
 *                 each with the matters that went there
 * Counts and lists are read off the meeting summaries by rule; the milestones are the AI profile's outcomes, with any
 * summarized meeting newer than them put on top, so the list is never older than the record.
 */
import Link from "next/link";
import type { RecordRow } from "@/lib/town-record-shared";
import { bodyWords, getBoardDef, POWERS_LABEL, type BoardActivity, type BoardDef, type BoardItem, type Decider, type Outcome, type Profile } from "@/lib/boards";
import { parseVote, type IconName } from "@/lib/visual";
import { More } from "./more";
import { TmArticleList } from "./tm-article-list";
import { fmtDate } from "./ui";
import { BodyIcon, Icon, VoteDots } from "./visual";
import { NewTag, WrittenNote } from "./written-note";

const longDate = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });
const itemHref = (i: BoardItem) => `/meetings/${i.meeting}?item=${i.idx}`;
const label = "text-xs font-semibold uppercase tracking-wide text-stone-500";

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

/** Summarized meetings newer than the newest milestone: what the written list can't have yet. */
export function newerThanWritten(p: Profile | null, act: BoardActivity) {
  const last = p?.outcomes.map((o) => o.date).sort().at(-1) ?? "";
  return act.latest.filter(({ meeting }) => meeting.date > last && !p?.outcomes.some((o) => o.ref.startsWith(`mi:${meeting.joint?.meeting ?? meeting.id}:`)));
}

// ---------------- What has it done? ----------------

export function BoardResults({ d, act, research }: { d: BoardDef; act: BoardActivity; research: boolean }) {
  const p = d.profile, newer = newerThanWritten(p, act);
  const outcomes = [...(p?.outcomes ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const first = Math.max(2, 5 - newer.length);
  // A meeting it held with another board can be older than the profile and still not be in it: it used to be missed.
  const behind = p?.as_of ? act.summarizedDates.filter((x) => x > p.as_of!).length + newer.filter((n) => n.meeting.joint && n.meeting.date <= p.as_of!).length : 0;
  const milestones = newer.length > 0 || outcomes.length > 0;
  return (
    <>
      {p && <p className="mb-5 max-w-4xl leading-relaxed text-stone-800">{p.summary}</p>}
      <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-12 [&>*]:min-w-0">
        {milestones && (
          <section id="outcomes" aria-labelledby="outcomes-title" className={`scroll-mt-28 ${act.votes.length ? "lg:col-span-7" : "lg:col-span-12"}`}>
            <h3 id="outcomes-title" className="mb-3 flex items-center gap-2 font-semibold text-stone-900"><Icon name="Milestone" size={17} className="text-[var(--brand)]" />Milestones</h3>
            <ol className="relative space-y-4 border-l border-stone-200 pl-6">
              {newer.map(({ meeting: m, items }) => <NewestMeeting key={m.id} m={m} items={items} tag={!!p} />)}
              {outcomes.slice(0, first).map((o) => <Milestone key={o.ref + o.what} o={o} />)}
            </ol>
            <More count={outcomes.length - first} noun="" label={`Show ${outcomes.length - first} earlier`}>
              <ol className="relative space-y-4 border-l border-stone-200 pl-6">{outcomes.slice(first).map((o) => <Milestone key={o.ref + o.what} o={o} />)}</ol>
            </More>
          </section>
        )}
        {act.votes.length > 0 && <LatestVotes votes={act.votes} rows={research ? 8 : 5} className={milestones ? "lg:col-span-5" : "lg:col-span-12"} />}
      </div>
      {act.topics.length > 0 && (
        <div className="mt-6">
          <p className={label}>Topics it works on</p>
          <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {act.topics.map((t) => <li key={t.topic_id}><Link href={`/topics/${t.topic_id}`} className="text-[var(--brand)] hover:underline">{t.title}</Link> <span className="text-stone-500 tabular-nums">{t.n} {t.n === 1 ? "item" : "items"}</span></li>)}
          </ul>
        </div>
      )}
      {/* Written with the profile, so it goes stale with it: only while nothing newer is on record. */}
      {p?.good_to_know?.length && !behind ? (
        <div className="mt-6">
          <p className={label}>Good to know</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-stone-700">{p.good_to_know.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
      ) : null}
      {research && <InNumbers act={act} focus={p?.focus ?? []} />}
      {p && p.by !== "human" && <WrittenNote className="mt-5" what="This summary" date={p.as_of} noun="summarized meeting" href="#meetings" since={behind} />}
    </>
  );
}

const Dot = ({ icon }: { icon: IconName }) => (
  <span className="absolute -left-[2.3rem] top-0 inline-flex h-6 w-6 items-center justify-center rounded-full border border-stone-200 bg-white"><Icon name={icon} size={13} className="text-[var(--brand)]" /></span>
);

function Milestone({ o }: { o: Outcome }) {
  const k = OUTCOME[o.kind] ?? OUTCOME.changed, yearOnly = o.ref.startsWith("doc:") && o.date.endsWith("-12-31");
  return (
    <li className="relative">
      <Dot icon={k.icon} />
      <p className="text-sm text-stone-500"><span className="font-semibold text-stone-700">{k.word}</span> · {yearOnly ? `${o.date.slice(0, 4)} annual report` : longDate(o.date)}</p>
      <p className="mt-0.5 text-stone-800">{o.what} <Link href={refHref(o.ref)} className="whitespace-nowrap text-sm text-[var(--brand)] hover:underline">{yearOnly ? "Read the page" : "See the meeting"} →</Link></p>
    </li>
  );
}

/** A meeting the written milestones don't have yet: its headline, and what its items came to. */
function NewestMeeting({ m, items, tag }: { m: BoardActivity["latest"][number]["meeting"]; items: BoardItem[]; tag: boolean }) {
  const came = items.filter((i) => i.outcome).sort((a, b) => Number(b.status === "voted") - Number(a.status === "voted")).slice(0, 2);
  return (
    <li className="relative">
      <Dot icon="CalendarDays" />
      <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-stone-500"><span className="font-semibold text-stone-700">Meeting</span> · {longDate(m.date)}{m.joint && <> · with the {m.joint.board}</>}{tag && <NewTag />}</p>
      <p className="mt-0.5 text-stone-800">{m.headline} <Link href={`/meetings/${m.joint?.meeting ?? m.id}`} className="whitespace-nowrap text-sm text-[var(--brand)] hover:underline">See the meeting →</Link></p>
      {came.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-stone-600">{came.map((i) => <li key={i.idx}><Link href={itemHref(i)} className="hover:underline">{i.outcome}</Link></li>)}</ul>}
    </li>
  );
}

function LatestVotes({ votes, rows, className }: { votes: BoardItem[]; rows: number; className: string }) {
  const list = (some: BoardItem[]) => (
    <ul className="divide-y divide-stone-100">
      {some.map((v) => (
        <li key={`${v.meeting}-${v.idx}`} className="px-4 py-2.5 text-sm">
          <Link href={itemHref(v)} className="font-medium text-stone-900 hover:text-[var(--brand)] hover:underline">{v.title}</Link>
          {v.outcome && <p className="mt-0.5 line-clamp-2 text-stone-600">{v.outcome}</p>}
          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-stone-500"><span className="tabular-nums">{longDate(v.date)}</span>{v.vote && parseVote(v.vote) && <VoteDots vote={v.vote.match(/^[\s\d–-]+/)![0].trim()} />}</p>
        </li>
      ))}
    </ul>
  );
  return (
    <section aria-labelledby="votes-title" className={`overflow-hidden rounded-2xl border border-stone-200 bg-white ${className}`}>
      <h3 id="votes-title" className="flex items-center gap-2 border-b border-stone-100 px-4 py-2.5 font-semibold text-stone-900"><Icon name="Gavel" size={17} className="text-[var(--brand)]" />Latest votes</h3>
      {list(votes.slice(0, rows))}
      {votes.length > rows && <div className="border-t border-stone-100 px-4 pb-2"><More count={votes.length - rows} noun="" label={`Show ${votes.length - rows} earlier`} className="!mt-1"><div className="-mx-4">{list(votes.slice(rows))}</div></More></div>}
    </section>
  );
}

/** Research: how its items ended, meetings by year and what it mostly talks about. */
function InNumbers({ act, focus }: { act: BoardActivity; focus: string[] }) {
  const bars = [{ label: "Voted on", n: act.voted, kind: "done" }, { label: "Discussed", n: act.discussed, kind: "active" }, { label: "Put off", n: act.deferred, kind: "attention" }];
  const max = Math.max(1, ...bars.map((b) => b.n)), most = Math.max(1, ...act.perYear.map((x) => x.n));
  return (
    <div className="mt-6 grid gap-6 rounded-2xl border border-stone-200 bg-white p-4 text-sm md:grid-cols-3">
      <div>
        <p className="font-medium text-stone-900">How its {act.items} items ended</p>
        <p className="text-xs text-stone-500">{act.summarized} summarized meetings{act.first ? ` since ${longDate(act.first)}` : ""}</p>
        <ul className="mt-2 space-y-2">
          {bars.map((b) => (
            <li key={b.label}>
              <span className="flex justify-between text-xs text-stone-600"><span>{b.label}</span><span className="tabular-nums">{b.n}</span></span>
              <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-stone-100"><span className="block h-full rounded-full" style={{ width: `${(b.n / max) * 100}%`, background: `var(--status-${b.kind})` }} /></span>
            </li>
          ))}
        </ul>
      </div>
      {act.perYear.length > 1 && (
        <div>
          <p className="font-medium text-stone-900">Meetings on record by year</p>
          <ul className="mt-1.5 flex items-end gap-2">
            {act.perYear.map((y) => (
              <li key={y.year} className="flex flex-col items-center gap-0.5 text-[11px] text-stone-500">
                <span className="tabular-nums">{y.n}</span><span className="block w-6 rounded-t bg-[var(--brand)]/60" style={{ height: `${(y.n / most) * 40 + 2}px` }} /><span>{y.year}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {focus.length > 0 && (
        <div>
          <p className="font-medium text-stone-900">What it mostly talks about</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-stone-700">{focus.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

// ---------------- Who makes the final decision? ----------------

type Stop = { key: string; name: string; href: string | null; role: string; decider: Decider | null };
const BOARDS = 3;

/** The bodies after this board, in the order a matter reaches them: other boards, Town Meeting, the voters. */
export function pathOf(d: BoardDef, act: BoardActivity): { stops: Stop[]; rest: Decider[] } {
  const to = d.charter?.recommends_to ?? [], by = new Map(act.deciders.map((x) => [x.key, x]));
  const boards: Stop[] = to.filter((s) => s !== "town-meeting" && s !== d.slug).map((s) => {
    const name = bodyWords(s).replace(/^the /, "");
    return { key: s, name, href: getBoardDef(s) ? `/boards/${s}` : null, role: "Gets its recommendations", decider: by.get(s) ?? null };
  });
  // A board it isn't set up to report to counts as a stop only when it decided more than the odd item.
  for (const x of act.deciders) if (x.kind === "board" && x.n > 1 && boards.length < BOARDS && !boards.some((b) => b.key === x.key)) boards.push({ key: x.key, name: x.name, href: x.href, role: "Decides some of what it takes up", decider: x });
  const tm = by.get("town-meeting"), voters = by.get("voters");
  const stops = [...boards];
  if (tm || to.includes("town-meeting")) stops.push({ key: "town-meeting", name: "Town Meeting", href: "/town-meeting", role: "Votes on money, bylaws and town land", decider: tm ?? null });
  if (voters) stops.push({ key: "voters", name: "Voters at an election", href: "/elections", role: "Vote on ballot questions", decider: voters });
  const on = new Set(stops.map((s) => s.key));
  return { stops, rest: act.deciders.filter((x) => !on.has(x.key)) };
}

export function FinalSayPath({ d, act, tmVotes, research }: {
  d: BoardDef; act: BoardActivity; /** Town Meeting's votes on this board's main topic. */ tmVotes: { topic: string; rows: RecordRow[] } | null; research: boolean;
}) {
  const c = d.charter, { stops, rest } = pathOf(d, act);
  const away = act.deciders.reduce((n, x) => n + x.n, 0);
  // Boards that hear from it do so side by side, not one after another, so they share a step.
  const boards = stops.filter((s) => s.key !== "town-meeting" && s.key !== "voters");
  const steps = [boards, stops.filter((s) => s.key === "town-meeting"), stops.filter((s) => s.key === "voters")].filter((x) => x.length);
  const cols = ["max-w-md", "max-w-3xl lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4"][steps.length];
  return (
    <>
      {d.profile?.pattern && <p className="mb-4 max-w-4xl leading-relaxed text-stone-800">{d.profile.pattern}</p>}
      <ol className={`grid items-start gap-x-7 gap-y-6 ${cols} [&>*]:min-w-0`}>
        <li className="overflow-hidden rounded-2xl border border-[var(--brand)] bg-white">
          <p className="flex items-center gap-2 bg-[var(--brand)] px-4 py-2.5 font-semibold leading-tight text-white"><BodyIcon slug={d.slug} name={d.name} size={17} className="text-[var(--accent)]" />This board</p>
          <div className="space-y-2 px-4 py-3 text-sm text-stone-700">
            {c && c.powers !== "unknown" && <p><b className="font-semibold text-stone-900">{POWERS_LABEL[c.powers].word}.</b> {POWERS_LABEL[c.powers].means}</p>}
            {c?.decides?.length ? <div><p className="font-semibold text-stone-900">Final say on</p><ul className="list-disc pl-5">{c.decides.map((x) => <li key={x}>{x}</li>)}</ul></div> : null}
            {act.items > 0 && <p className="text-stone-600">{away ? <><b className="tabular-nums text-stone-900">{away}</b> of the {act.items} items it took up {away === 1 ? "was" : "were"} for someone else to decide.</> : <>No item it took up is recorded as someone else&rsquo;s to decide.</>}</p>}
          </div>
        </li>
        {steps.map((step) => (
          <li key={step[0].key} className="relative">
            {/* The arrow sits in the gap: sideways on a desktop, down on a phone. */}
            <Icon name="ArrowRight" size={18} className="absolute text-[var(--brand)] max-lg:-top-[1.35rem] max-lg:left-4 max-lg:rotate-90 lg:-left-[1.45rem] lg:top-3" />
            <div className="divide-y divide-stone-200 overflow-hidden rounded-2xl border border-stone-200 bg-white">
              {step.map((s) => <StopCard key={s.key} s={s} rows={step.length > 1 ? 2 : 3} />)}
            </div>
          </li>
        ))}
      </ol>
      {rest.length > 0 && research && (
        <p className="mt-4 text-sm text-stone-600"><span className="font-medium text-stone-800">Also decided by:</span> {rest.slice(0, 8).map((x) => `${x.name} (${x.n})`).join(", ")}</p>
      )}
      {tmVotes && tmVotes.rows.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 flex items-center gap-2 font-semibold text-stone-900"><Icon name="Vote" size={17} className="text-[var(--brand)]" />Town Meeting votes so far: {tmVotes.topic}</h3>
          <TmArticleList rows={tmVotes.rows} max={3} />
        </div>
      )}
      <p className="mt-4 text-xs text-stone-500">Read from the meeting summaries, which note whose decision each item is. An item listed here may have been decided since.</p>
    </>
  );
}

function StopCard({ s, rows }: { s: Stop; rows: number }) {
  return (
    <div>
      <div className="bg-stone-50 px-4 py-2.5">
        <p className="flex items-center gap-2 font-semibold leading-tight text-stone-900">
          {s.key === "voters" ? <Icon name="Vote" size={17} className="text-[var(--brand)]" /> : <BodyIcon slug={s.key} name={s.name} size={17} />}
          {s.href ? <Link href={s.href} className="hover:underline">{s.name}</Link> : s.name}</p>
        <p className="mt-0.5 text-xs text-stone-600">{s.role}</p>
      </div>
      {s.decider ? <Matters x={s.decider} rows={rows} /> : <p className="px-4 py-3 text-sm text-stone-500">No item on record names it as the one to decide.</p>}
    </div>
  );
}

function Matters({ x, rows }: { x: Decider; rows: number }) {
  const row = (i: BoardItem) => (
    <li key={`${i.meeting}-${i.idx}`} className="text-sm leading-snug">
      <Link href={itemHref(i)} className="text-stone-800 hover:text-[var(--brand)] hover:underline">{i.title}</Link>
      <span className="block text-xs text-stone-500 tabular-nums">{longDate(i.date)}</span>
    </li>
  );
  return (
    <div className="px-4 py-3">
      <p className="mb-1.5 text-xs font-semibold text-stone-600">{x.n === 1 ? "1 item" : `${x.n} items`} for it to decide{x.n > rows ? ", newest first" : ""}</p>
      <ul className="space-y-2">{x.items.slice(0, rows).map(row)}</ul>
      <More count={x.items.length - rows} noun=""><ul className="space-y-2">{x.items.slice(rows).map(row)}</ul></More>
    </div>
  );
}
