import Link from "next/link";
import { Fold } from "@/components/fold";
import { Empty, fmtDate, PageHeader } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { ACTION_LABEL, type Article, type Contest, type Election, getElections, type Question, questionName } from "@/lib/elections";
import { getView } from "@/lib/view";
import { Suspense } from "react";

export const metadata = { title: "Town elections" };

const n = (v: number) => v.toLocaleString("en-US");

export default function ElectionsPage() {
  return (
    <Suspense>
      <Elections />
    </Suspense>
  );
}

async function Elections() {
  const research = (await getView()) === "research";
  const all = getElections();
  const questions = all.flatMap((e) => e.questions.map((q) => ({ e, q })));
  return (
    <div className="space-y-6">
      <PageHeader title="Town elections"
        intro="Ballot questions and who was elected, from the Town Clerk's results. State and national elections aren't listed. An override or debt exclusion raises taxes only if voters pass it here." />
      {all.length === 0 ? <Empty>No election results have been read yet.</Empty> : (
        <>
          <p className="text-sm">
            <a href="/elections/download" className="inline-flex items-center gap-1.5 text-[var(--brand)] hover:underline">
              <Icon name="FileText" size={14} />Download everything as CSV
            </a>
          </p>
          <section id="questions" aria-labelledby="questions-title">
            <h2 id="questions-title" className="mb-2 text-lg font-semibold text-[var(--brand)]">Ballot questions</h2>
            {questions.length === 0 ? <Empty>No ballot questions in the results read so far.</Empty> : (
              <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
                {questions.map(({ e, q }) => <QuestionRow key={`${e.date}-${q.page}-${q.num}`} e={e} q={q} />)}
              </ul>
            )}
          </section>
          <section aria-labelledby="offices-title">
            <h2 id="offices-title" className="mb-2 text-lg font-semibold text-[var(--brand)]">Who was elected</h2>
            <div className="space-y-2">
              {all.filter((e) => e.contests.length > 0).map((e, i) => <Offices key={e.date} e={e} open={research || i === 0} />)}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

const long = (d: string) => fmtDate(d, { month: "long", day: "numeric", year: "numeric" });
const source = (e: Election, page: number) => `/documents/${e.doc}?page=${page}`;

function QuestionRow({ e, q }: { e: Election; q: Question }) {
  const votes = q.yes + q.no;
  return (
    <li className="space-y-1.5 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-stone-900">{q.about ?? questionName(q.num)}</h3>
        <StatusPill kind={q.passed ? "done" : "urgent"}>{q.passed ? "Passed" : "Failed"}</StatusPill>
      </div>
      <p className="text-sm text-stone-600">
        <Link href={source(e, q.page)} className="hover:text-[var(--brand)] hover:underline">{long(e.date)} · {questionName(q.num)}</Link>
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
        <span aria-hidden className="flex h-2 w-40 overflow-hidden rounded-full bg-stone-200">
          <span className="bg-stone-600" style={{ width: `${votes ? (100 * q.yes) / votes : 0}%` }} />
        </span>
        <span>{n(q.yes)} yes, {n(q.no)} no</span>
        {q.blanks > 0 && <span className="text-stone-500">{n(q.blanks)} blank</span>}
      </div>
      {q.article && <AtTownMeeting a={q.article} />}
      {q.basis && (
        <p className="text-xs text-stone-500">
          {q.basis.text} <Link href={`/meetings/${q.basis.meeting}`} className="text-[var(--brand)] hover:underline">That meeting</Link>
        </p>
      )}
    </li>
  );
}

function AtTownMeeting({ a }: { a: Article }) {
  const text = `Town Meeting, ${long(a.date)}, article ${a.num}: ${a.action ? ACTION_LABEL[a.action] ?? a.action : "no result recorded"}`;
  return (
    <p className="text-sm text-stone-700">
      <Icon name="Landmark" size={13} className="mr-1.5 inline text-stone-500" />
      {a.doc ? <Link href={`/documents/${a.doc}${a.page ? `?page=${a.page}` : ""}`} className="hover:text-[var(--brand)] hover:underline">{text}</Link> : text}
    </p>
  );
}

function Offices({ e, open }: { e: Election; open: boolean }) {
  const contested = e.contests.filter((c) => c.contested).length;
  const gist = [e.ballots_cast ? `${n(e.ballots_cast)} ballots` : null, `${e.contests.length} offices`,
    contested ? `${contested} contested` : "none contested"].filter(Boolean).join(" · ");
  return (
    <Fold sub id={`e-${e.date}`} title={`${long(e.date)}${e.kind === "special" ? " (special)" : ""}`} gist={gist} open={open}>
      <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
        {e.contests.map((c, i) => <Office key={i} e={e} c={c} />)}
      </ul>
    </Fold>
  );
}

function Office({ e, c }: { e: Election; c: Contest }) {
  return (
    <li className="grid gap-x-4 gap-y-1 px-4 py-2 text-sm sm:grid-cols-[18rem_minmax(0,1fr)]">
      <Link href={source(e, c.page)} className="text-stone-600 hover:text-[var(--brand)] hover:underline">
        {c.office}{c.term ? ` · ${c.term}` : ""}
      </Link>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {[...c.candidates].sort((a, b) => b.votes - a.votes).map((p) => (
          <span key={p.name} className={c.winners.includes(p.name) ? "text-stone-900" : "text-stone-500"}>
            {c.winners.includes(p.name) && <Icon name="Check" size={13} className="mr-1 inline" />}
            {p.name} <span className="tabular-nums text-stone-500">{n(p.votes)}</span>
          </span>
        ))}
        {c.candidates.length === 0 && <span className="text-stone-500">no candidate on the ballot</span>}
      </div>
    </li>
  );
}
