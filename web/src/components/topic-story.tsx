import Link from "next/link";
import type { ItemRow } from "@/lib/dashboard";
import { CONSENSUS, itemRef, refHref, STANCE, type Story, type StoryIssue, type StoryShift, type StoryStance } from "@/lib/story";
import { fmtDate } from "./ui";
import { FoldLine } from "./fold";
import { More } from "./more";
import { BodyIcon, BodyName, Icon, Legend, StatusPill, VoteDots } from "./visual";

/**
 * The topic page's story (lib/story.ts, Pass S): The latest, what's driving it, the choices on the table, where
 * everyone stands, how positions moved, and chapters of how we got here. Every line links to what it rests on.
 * Simple shows the main choice, the main proposals and the chapters' text; Research shows everything.
 * Design: docs/topic-story-design.md §2.2-2.5.
 */

const short = (d: string) => fmtDate(d, { month: "short", day: "numeric" });
const span = (d: string) => (d.length === 7 ? fmtDate(`${d}-15`, { month: "short", year: "numeric" }) : fmtDate(d, { month: "short", year: "numeric" }));

/** Small numbered links to the records a line rests on. */
function Refs({ refs, max = 3 }: { refs: string[]; max?: number }) {
  const links = refs.map((r) => ({ r, href: refHref(r) })).filter((x) => x.href).slice(0, max);
  if (!links.length) return null;
  return (
    <span className="ml-1 inline-flex gap-1 align-baseline text-xs">
      {links.map((x, i) => (
        <Link key={x.r} href={x.href!} className="text-[var(--brand)] hover:underline"
          aria-label={x.r.startsWith("doc:") ? "Document page" : "Meeting record"}>
          [{x.r.startsWith("doc:") ? "doc" : "mtg"}{links.length > 1 ? ` ${i + 1}` : ""}]
        </Link>
      ))}
    </span>
  );
}

/**
 * "The latest": any meeting since the story was written (marked New), then the story's newest developments. Simple shows
 * the newest one and folds the rest.
 */
export function StoryLatestList({ story, newer, research }: { story: Story; newer: ItemRow[]; research: boolean }) {
  const rows = [
    ...newer.map((r) => ({ date: r.meeting_date, body: r.board, text: r.item.title + (r.item.summary ? `: ${r.item.summary}` : ""),
      items: [itemRef(r)], fresh: true })),
    ...story.latest.map((l) => ({ ...l, fresh: false })),
  ];
  const row = (e: (typeof rows)[number], i: number) => {
    const href = refHref(e.items[0]);
    const head = `${short(e.date)} · ${e.body}`;
    return (
      <li key={i} className="flex gap-3">
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-stone-200 bg-stone-50" aria-hidden><BodyIcon name={e.body} size={14} /></span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-stone-500">
            {href ? <Link href={href} className="font-medium text-stone-700 hover:underline">{head}</Link> : <span className="font-medium text-stone-700">{head}</span>}
            {e.fresh && <span className="rounded-full bg-[var(--accent)]/25 px-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--brand-ink)]">New</span>}
          </p>
          <p className="leading-relaxed text-stone-800">{e.text}{research && <Refs refs={e.items} />}</p>
        </div>
      </li>
    );
  };
  const first = research ? rows.length : 1;
  return (
    <>
      <ul className="mt-3 space-y-3">{rows.slice(0, first).map(row)}</ul>
      <More count={rows.length - first} noun="" label={`Show ${rows.length - first} earlier update${rows.length - first === 1 ? "" : "s"}`}><ul className="space-y-3">{rows.slice(first).map(row)}</ul></More>
      {research && newer.length > 0 && <p className="mt-4 text-xs text-stone-500">&ldquo;New&rdquo; marks meetings since this story was last written.</p>}
    </>
  );
}

/** What's driving it: the forces behind the change, one line each; the detail opens under it. */
export function StoryDrivers({ story, research }: { story: Story; research: boolean }) {
  if (!story.drivers.length) return null;
  return (
    <>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-stone-500"><Icon name="TrendingUp" size={14} />What&apos;s driving it</p>
      <ul className="mt-3 space-y-1.5 text-sm">
        {story.drivers.map((d, i) => (
          <li key={i}><FoldLine open={research} line={<span className="font-medium text-stone-900">{d.what}</span>}>
            <p className="text-stone-600">{d.effect}{research && <Refs refs={d.items} max={2} />}</p>
          </FoldLine></li>
        ))}
      </ul>
    </>
  );
}

function Shift({ s, research }: { s: StoryShift; research: boolean }) {
  return (
    <li className="text-sm">
      <span className="font-medium text-stone-900">{s.who}</span><span className="text-stone-500"> · {short(s.date)}</span>
      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-stone-700">
        <span className="text-stone-500 line-through decoration-stone-300">{s.from}</span>
        <Icon name="ArrowRight" size={13} className="text-stone-400" />
        <span>{s.to}</span>
      </span>
      {s.because && s.because !== "not stated" && <span className="block text-stone-600">Why: {s.because}{research && <Refs refs={s.items} max={2} />}</span>}
    </li>
  );
}

function IssueCard({ issue, shifts, research }: { issue: StoryIssue; shifts: StoryShift[]; research: boolean }) {
  const c = CONSENSUS[issue.consensus];
  const per = (o: string, side: "for" | "against") => issue.points.filter((p) => p.option === o && p.side === side);
  const options = issue.options.filter((o) => issue.points.some((p) => p.option === o));
  const cap = research ? 8 : 2;
  const hasDetail = options.length > 0 || !!issue.agreement || shifts.length > 0 || issue.still_open.length > 0;
  const detail = (
    <>
      {options.length > 0 && (
        <div className={`mt-4 grid gap-4 ${options.length > 1 ? "md:grid-cols-2" : ""}`}>
          {options.map((o) => (
            <div key={o}>
              <p className="text-sm font-semibold text-stone-900">{o}</p>
              <ul className="mt-1.5 space-y-2">
                {(["for", "against"] as const).flatMap((side) => per(o, side).slice(0, cap).map((p, i) => (
                  <li key={side + i} className="flex gap-2 text-sm">
                    <span className="mt-0.5 inline-flex w-16 shrink-0 items-center gap-1 text-xs text-stone-500">
                      <Icon name={side === "for" ? "Check" : "X"} size={13} />{side === "for" ? "For" : "Against"}
                    </span>
                    <span className="text-stone-800">{p.point} <span className="text-stone-500">({p.who})</span>{research && <Refs refs={p.items} max={2} />}</span>
                  </li>
                )))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {issue.agreement && <p className="mt-4 text-sm"><span className="font-medium text-stone-900">Where they agree: </span><span className="text-stone-700">{issue.agreement}</span></p>}
      {shifts.length > 0 && (research || issue.status === "open") && (
        <div className="mt-4">
          <p className="flex items-center gap-1.5 text-sm font-medium text-stone-900"><Icon name="History" size={14} className="text-stone-500" />How positions moved</p>
          <ul className="mt-1.5 space-y-2">{shifts.map((s, i) => <Shift key={i} s={s} research={research} />)}</ul>
        </div>
      )}
      {issue.still_open.length > 0 && (
        <div className="mt-4 text-sm">
          <p className="flex items-center gap-1.5 font-medium text-stone-900"><Icon name="CircleHelp" size={14} className="text-stone-500" />Still open</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-stone-700">{issue.still_open.slice(0, research ? 4 : 2).map((q, i) => <li key={i}>{q}</li>)}</ul>
        </div>
      )}
    </>
  );
  return (
    <article className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg font-semibold text-stone-900">{issue.question}</h3>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-stone-600">
        {issue.status === "open" ? <StatusPill kind="active">Open</StatusPill> : <StatusPill kind="done">Settled</StatusPill>}
        <StatusPill kind={c.kind} icon={issue.consensus === "split" ? "Scale" : issue.consensus === "broad" ? "Users" : undefined}>{c.word}</StatusPill>
        {issue.decided_by.length > 0 && <span>Decides: {issue.decided_by.join(" → ")}</span>}
      </p>
      <p className="mt-2 text-sm text-stone-600">{issue.consensus_note}</p>
      {research ? detail : hasDetail && (
        <FoldLine className="mt-2" line={<span className="text-sm font-medium text-[var(--brand)]">{options.length > 0 ? "The points for and against" : "More on this choice"}</span>}>
          <div className="-ml-[21px]">{detail}</div>
        </FoldLine>
      )}
    </article>
  );
}

/** What's being decided: one card per choice on the table, the main one first. */
export function StoryIssues({ story, research }: { story: Story; research: boolean }) {
  const issues = research ? story.issues : story.issues.slice(0, 2);
  const loose = story.shifts.filter((s) => s.issue == null || s.issue >= story.issues.length);
  return (
    <div className="space-y-4">
      {issues.map((iss, i) => <IssueCard key={i} issue={iss} research={research} shifts={story.shifts.filter((s) => s.issue === i)} />)}
      {!research && story.issues.length > issues.length && (
        <More count={story.issues.length - issues.length} noun={story.issues.length - issues.length === 1 ? "choice" : "choices"}>
          <div className="space-y-4">{story.issues.slice(issues.length).map((iss, i) => (
            <IssueCard key={i} issue={iss} research={research} shifts={story.shifts.filter((s) => s.issue === i + issues.length)} />))}</div>
        </More>
      )}
      {loose.length > 0 && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <p className="flex items-center gap-1.5 text-sm font-medium text-stone-900"><Icon name="History" size={14} className="text-stone-500" />How positions moved</p>
          <ul className="mt-2 space-y-2">{loose.map((s, i) => <Shift key={i} s={s} research={research} />)}</ul>
        </div>
      )}
    </div>
  );
}

/**
 * Where everyone stands: one row per board, its latest position on each proposal, a vote's count beside it. A board ×
 * proposal grid reads well only when boards weigh in on the same proposals; most topics (each department's own budget)
 * would leave it nearly empty, so this lists them. Boards with a recorded vote first, then by date.
 */
export function StanceGridView({ story, research }: { story: Story; research: boolean }) {
  if (!story.stances.length) return null;
  const byBody = new Map<string, StoryStance[]>();
  for (const s of [...story.stances].sort((a, b) => a.date.localeCompare(b.date))) byBody.set(s.body, [...(byBody.get(s.body) ?? []), s]);
  const rows = [...byBody.entries()].sort(([, a], [, b]) =>
    Number(b.some((s) => s.vote)) - Number(a.some((s) => s.vote)) || b[b.length - 1].date.localeCompare(a[a.length - 1].date));
  const shown = research ? rows : rows.slice(0, 6);
  const used = [...new Set(story.stances.map((s) => s.stance))];
  const row = ([body, list]: [string, StoryStance[]]) => (
    <li key={body} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[14rem_1fr]">
      <BodyName name={body} className="font-medium text-stone-900" />
      <ul className="space-y-1.5">
        {list.map((s, i) => {
          const st = STANCE[s.stance];
          const href = refHref(s.item);
          return (
            <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <StatusPill kind={st.kind}>{st.word}</StatusPill>
              <span className="text-stone-800">{s.proposal}</span>
              {s.vote && <VoteDots vote={s.vote} className="text-xs text-stone-600" />}
              {href ? <Link href={href} className="text-xs text-[var(--brand)] hover:underline">{short(s.date)}</Link>
                : <span className="text-xs text-stone-500">{short(s.date)}</span>}
            </li>
          );
        })}
      </ul>
    </li>
  );
  return (
    <>
      <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-5">{shown.map(row)}</ul>
      {rows.length > shown.length && (
        <More count={rows.length - shown.length} noun={rows.length - shown.length === 1 ? "board" : "boards"} className="mt-2">
          <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-5">{rows.slice(shown.length).map(row)}</ul>
        </More>
      )}
      <Legend className="mt-2" items={used.map((k) => ({ kind: STANCE[k].kind, label: STANCE[k].word }))} />
      <p className="mt-1 text-xs text-stone-500">Approved, recommended and opposed come from a recorded vote; the rest from what was said. Each date links to its meeting.</p>
    </>
  );
}

/** How we got here, as chapters: the past told forwards, each with its milestones. */
export function StoryChapters({ story, stageLabels, research }: { story: Story; stageLabels: string[]; research: boolean }) {
  return (
    <ol className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-5">
      {story.chapters.map((c, i) => (
        <li key={i} className="py-3">
          <FoldLine open={research} line={
            <span className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-display text-lg font-semibold text-stone-900">{c.title}</span>
              <span className="text-sm text-stone-500">{span(c.start)}{c.end.slice(0, 7) !== c.start.slice(0, 7) ? ` – ${span(c.end)}` : ""}</span>
            </span>}>
            <p className="leading-relaxed text-stone-700">{c.text}</p>
            {research && c.milestones.length > 0 && (
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="inline-flex items-center gap-1 text-stone-500"><Icon name="Milestone" size={14} />Milestones</span>
                {c.milestones.map((m, j) => {
                  const href = refHref(m);
                  return href ? <Link key={m} href={href} className="text-[var(--brand)] hover:underline">Record {j + 1}</Link> : null;
                })}
              </p>
            )}
            {research && c.stages.length > 0 && stageLabels.length > 0 && (
              <p className="mt-1 text-xs text-stone-500">Decision path: {c.stages.map((s) => stageLabels[s]).filter(Boolean).join(" · ")}</p>
            )}
          </FoldLine>
        </li>
      ))}
    </ol>
  );
}
