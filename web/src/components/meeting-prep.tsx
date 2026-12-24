/**
 * The meeting page's stage pieces (docs/meeting-page-design.md): the stage rail, "Before you go", the agenda item by
 * item with the packet pages behind each, the topics with what happened last time, and matters the board left open.
 * Server components, no client JavaScript.
 */
import Link from "next/link";
import { daysUntil, fmtDate } from "./ui";
import { Icon, IconHeading, StatusPill } from "./visual";
import { firstSentence } from "./topic-bits";
import { dayOf, tidy } from "@/lib/dates";
import {
  PREP_KIND, STAGE, topicFor,
  type BoardMeeting, type MeetingPreview, type MeetingTopic, type OpenItem, type PrepItem, type Stage, type StageStep,
} from "@/lib/meeting-page";
import { STATUS } from "@/lib/visual";
import { byBoard, type Activity } from "@/lib/activity";
import { Elsewhere } from "./connections";

const back = (id: number) => `from=${encodeURIComponent(`/meetings/${id}`)}`;

/** Where the meeting is: Scheduled → Agenda → Packet → Meeting → Summary → Minutes, with a pill for the stage. */
export function StageRail({ stage, steps }: { stage: Stage; steps: StageStep[] }) {
  const s = STAGE[stage];
  return (
    // One band: where the meeting is (pill and a line) beside the steps on wide screens, above them on phones.
    <section aria-label="Where this meeting is"
      className="grid gap-x-6 gap-y-2 rounded-lg border border-stone-200 bg-white px-3 py-2.5 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:items-center">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 md:flex-col md:items-start">
        <StatusPill kind={s.kind} icon={s.icon}>{s.label}</StatusPill>
        <span className="text-xs leading-snug text-stone-600">{s.line}</span>
      </div>
      {stage !== "canceled" && (
        <ol className="flex overflow-x-auto [scrollbar-width:none]">
          {steps.map((st, i) => {
            const color = st.state === "done" ? STATUS.done.color : st.state === "current" ? STATUS.active.color : undefined;
            return (
              <li key={st.key} className="relative flex min-w-[3rem] flex-1 flex-col items-center text-center sm:min-w-[4.75rem]">
                {i > 0 && <span aria-hidden className={`absolute right-1/2 top-[9px] h-0.5 w-full ${steps[i - 1].state === "done" && st.state !== "ahead" ? "bg-[var(--status-done)]" : "bg-stone-200"}`} />}
                <span aria-hidden className={`relative z-10 grid h-5 w-5 place-items-center rounded-full border-2 bg-[var(--paper)] ${
                  st.state === "missed" ? "border-dashed border-stone-300" : st.state === "ahead" ? "border-stone-300" : ""}`}
                  style={color ? { borderColor: color, background: st.state === "done" ? color : undefined } : undefined}>
                  {st.state === "done" && <Icon name="Check" size={11} strokeWidth={3} className="text-white" />}
                  {st.state === "current" && <span className="h-2 w-2 rounded-full" style={{ background: color }} />}
                </span>
                <span className={`mt-1 text-[11px] sm:text-xs ${st.state === "current" ? "font-semibold text-stone-900" : st.state === "done" ? "text-stone-700" : "text-stone-400"}`}>
                  {st.label}
                  <span className="sr-only">: {st.state === "done" ? "done" : st.state === "current" ? "next" : st.state === "missed" ? "none" : "not yet"}</span>
                </span>
                {st.note && <span className="hidden text-[11px] leading-tight text-stone-400 sm:block">{st.note}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function DuePill({ date }: { date: string }) {
  const d = daysUntil(date);
  return (
    <StatusPill kind={d < 0 ? "quiet" : d <= 14 ? "attention" : "active"} icon="CalendarClock">
      Decision due {fmtDate(date, { month: "short", day: "numeric" })}
    </StatusPill>
  );
}

/** "Before you go": when and where, how to take part, what's due, what to read. Every line points into the page. */
export function PrepGlance({ meetingId, date, preview, time, packetId, prev, zoom, research }: {
  research: boolean; meetingId: number; date: string; preview: MeetingPreview | null; time: string | null; packetId: number | null;
  prev: BoardMeeting | null; zoom?: React.ReactNode;
}) {
  const items = preview?.items ?? [];
  const hearings = items.map((it, i) => ({ it, i })).filter((x) => x.it.public_input);
  const due = items.map((it, i) => ({ it, i })).filter((x) => x.it.decision_due).sort((a, b) => a.it.decision_due!.localeCompare(b.it.decision_due!));
  const decide = items.map((it, i) => ({ it, i })).filter((x) => x.it.ask && !x.it.public_input && !["minutes", "routine", "report"].includes(x.it.kind));
  const pages = new Set(items.flatMap((it) => it.packet.map((p) => p.page)));
  const row = (icon: Parameters<typeof Icon>[0]["name"], children: React.ReactNode) => (
    <li className="flex gap-2.5"><Icon name={icon} size={16} className="mt-0.5 shrink-0 text-stone-500" /><div>{children}</div></li>
  );
  const jump = (list: { it: PrepItem; i: number }[]) => list.map((x, k) => (
    <span key={x.i}>{k > 0 && "; "}<a href={`#agenda-${x.i}`} className="text-[var(--brand)] hover:underline">{x.it.title}</a></span>
  ));
  return (
    <section id="prep" className="scroll-mt-28 space-y-3 rounded-lg border border-stone-200 bg-white p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--brand)]"><Icon name="ClipboardList" size={19} />Before you go</h2>
      {preview?.headline && <p className="text-stone-800">{preview.headline}</p>}
      <ul className="space-y-2 text-sm text-stone-700">
        {row("CalendarDays", <><strong className="font-medium text-stone-900">{fmtDate(date, { weekday: "long", month: "long", day: "numeric" })}</strong>{time ? `, ${time}` : ""}</>)}
        {preview?.location && row("MapPin", preview.location)}
        {preview?.remote && !zoom && row("Video", preview.remote)}
        {hearings.length > 0 && row("Megaphone", <>You can speak at {hearings.length === 1 ? "the public hearing" : `${hearings.length} public hearings`}: {jump(hearings)}.</>)}
        {decide.length > 0 && row("Gavel", <>{hearings.length ? "Also before the board" : "Before the board"}: {jump(decide)}.</>)}
        {due.length > 0 && row("CalendarClock", <>Decision deadlines: {due.map((x, k) => (
          <span key={x.i}>{k > 0 && "; "}<a href={`#agenda-${x.i}`} className="text-[var(--brand)] hover:underline">{x.it.title}</a> by {dayOf(x.it.decision_due!)}</span>))}.</>)}
        {packetId && row("Files", <>The <a href={`/documents/${packetId}?${back(meetingId)}`} className="text-[var(--brand)] hover:underline">packet</a> holds the supporting documents.
          {research && pages.size > 0 && ` The ${pages.size} pages that matter most are linked under each item below.`}</>)}
        {!packetId && row("Files", <span className="text-stone-500">No packet posted yet. Boards often post it a day or two before the meeting.</span>)}
        {prev && row("History", <>Last meeting: <Link href={`/meetings/${prev.id}`} className="text-[var(--brand)] hover:underline">{fmtDate(prev.date, { month: "short", day: "numeric" })}</Link>
          {prev.headline ? `: ${prev.headline}` : ""}</>)}
      </ul>
      {zoom}
    </section>
  );
}

/** One agenda item: what it is, what's asked, the packet pages to read, its topic and the last time it came up. */
function AgendaItem({ it, i, meetingId, packetId, topic, after, elsewhere, research }: {
  research: boolean; it: PrepItem; i: number; meetingId: number; packetId: number | null; topic: MeetingTopic | null; elsewhere?: React.ReactNode;
  /** After the meeting: the summary item for the same topic. */ after?: { idx: number; title: string } | null;
}) {
  const k = PREP_KIND[it.kind] ?? PREP_KIND.other;
  const last = topic?.last && topic.last.meeting_id !== meetingId ? topic.last : null;
  return (
    <li id={`agenda-${i}`} className="scroll-mt-28 rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--brand)]/10 px-1 text-[11px] font-semibold tabular-nums text-[var(--brand-ink)]" aria-hidden>{i + 1}</span>
        {it.time && <span className="text-xs tabular-nums text-stone-500">{it.time}</span>}
        <h3 className="font-medium">{it.title}</h3>
        <span className="inline-flex items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700"><Icon name={k.icon} size={12} />{k.label}</span>
        {it.public_input && it.kind !== "hearing" && <span className="inline-flex items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700"><Icon name="Megaphone" size={12} />Public comment</span>}
        {it.decision_due && <DuePill date={it.decision_due} />}
      </div>
      <p className="mt-1.5 text-sm text-stone-700">{tidy(it.what)}</p>
      {(it.ask || it.history) && (
        <dl className="mt-2 space-y-1 text-sm text-stone-700">
          {it.ask && (
            <div className="flex gap-2">
              <dt className="flex w-[5.5rem] shrink-0 items-center gap-1 font-medium text-stone-900"><Icon name="Gavel" size={13} className="text-stone-500" />Asked</dt>
              <dd>{tidy(it.ask)}</dd>
            </div>
          )}
          {it.history && (
            <div className="flex gap-2">
              <dt className="flex w-[5.5rem] shrink-0 items-center gap-1 font-medium text-stone-900"><Icon name="History" size={13} className="text-stone-500" />So far</dt>
              <dd>{tidy(it.history)}</dd>
            </div>
          )}
        </dl>
      )}
      {it.packet.length > 0 && packetId && !research && (
        <p className="mt-3 text-sm">
          <a href={`/documents/${packetId}?page=${it.packet[0].page}&q=${encodeURIComponent(it.packet[0].quote.slice(0, 160))}&${back(meetingId)}`}
            className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="Files" size={13} />Read the packet pages behind this ({it.packet.length})</a>
        </p>
      )}
      {it.packet.length > 0 && packetId && research && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500"><Icon name="Files" size={12} />In the packet</p>
          <ul className="mt-1 space-y-1 text-sm">
            {it.packet.map((p, j) => (
              <li key={j} className="flex gap-2">
                <a href={`/documents/${packetId}?page=${p.page}&q=${encodeURIComponent(p.quote.slice(0, 160))}&${back(meetingId)}`}
                  className="shrink-0 self-start rounded border border-stone-200 px-1.5 text-xs leading-5 tabular-nums text-[var(--brand)] hover:border-[var(--brand)]">p. {p.page}</a>
                <span className="text-stone-700">{tidy(p.what)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(topic || last || after || (research && elsewhere)) && (
        <div className="mt-3 space-y-1 border-t border-stone-100 pt-2 text-sm">
          {after && (
            <p><a href={`#item-${after.idx}`} className="inline-flex items-center gap-1 font-medium text-[var(--brand)] hover:underline">
              <Icon name="ArrowRight" size={13} />What happened: {after.title}</a></p>
          )}
          {last && (
            <p className="text-stone-600">
              <span className="font-medium text-stone-800">Last time</span> ({fmtDate(last.date, { month: "short", day: "numeric" })}, {last.board}):{" "}
              {firstSentence(tidy(last.outcome || last.summary), 200)}{" "}
              <Link href={`/meetings/${last.meeting_id}#item-${last.idx}`} className="text-[var(--brand)] hover:underline">Read</Link>
            </p>
          )}
          {topic && (
            <p className="text-stone-600">Topic: <Link href={`/topics/${topic.topic_id}`} className="text-[var(--brand)] hover:underline">{topic.title}</Link>
              {topic.next_deadline?.date && topic.next_deadline.date >= new Date().toISOString().slice(0, 10) && <> · next: {dayOf(topic.next_deadline.date)}, {tidy(topic.next_deadline.what)}</>}
            </p>
          )}
          {research && elsewhere}
        </div>
      )}
      {research && (
        <details className="mt-2 text-xs text-stone-500">
          <summary className="cursor-pointer">Agenda wording</summary>
          <p className="mt-1 whitespace-pre-line">{it.agenda_quote}</p>
        </details>
      )}
    </li>
  );
}

export function AgendaItems({ preview, meetingId, packetId, topics, aliases, credit, summaryFor, activity, board, today, research }: {
  research: boolean; preview: MeetingPreview; meetingId: number; packetId: number | null; topics: MeetingTopic[]; aliases: Map<string, string>;
  /** Other boards' activity on these topics (Elsewhere chips), this meeting's own board left out. */
  activity: Activity[]; board: string; today: string;
  credit: string; summaryFor?: (topicId: string | null) => { idx: number; title: string } | null;
}) {
  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {preview.items.map((it, i) => {
          const topic = topicFor(topics, it.topic_id, aliases);
          const groups = topic ? byBoard(activity, topic.topic_id, today, board) : [];
          return <AgendaItem key={i} research={research} it={it} i={i} meetingId={meetingId} packetId={packetId} topic={topic}
            after={summaryFor ? summaryFor(topic?.topic_id ?? it.topic_id) : undefined}
            elsewhere={topic && groups.length ? <Elsewhere groups={groups} topicId={topic.topic_id} today={today} /> : undefined} />;
        })}
      </ol>
      {research && preview.caveats.length > 0 && <p className="text-xs text-stone-500">Caveats: {preview.caveats.join(" ")}</p>}
      <p className="text-xs text-stone-400">{credit}</p>
    </div>
  );
}

/** The agenda as posted, when no item-by-item guide has been written yet. */
export function RawAgenda({ lines, href }: { lines: string[]; href: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <div className="max-h-[60vh] overflow-y-auto font-mono text-xs leading-relaxed text-stone-700">
        {lines.map((l, i) => (l ? <p key={i}>{l}</p> : <p key={i} className="h-2" aria-hidden />))}
      </div>
      <p className="mt-3 text-xs text-stone-500">
        The agenda as posted. <a href={href} className="text-[var(--brand)] hover:underline">Open the agenda</a>. A plain-language guide to
        each item, with the packet pages behind it, appears here once the agenda has been read (usually overnight).
      </p>
    </div>
  );
}

/** Topics on the agenda: what each is, what happens next, and what happened last time. */
export function TopicsBackground({ topics, meetingId }: { topics: MeetingTopic[]; meetingId: number }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {topics.map((t) => (
        <li key={t.topic_id} className="rounded-lg border border-stone-200 bg-white p-4 text-sm">
          <Link href={`/topics/${t.topic_id}`} className="font-medium text-[var(--brand)] hover:underline">{t.title}</Link>
          {t.what_it_is && <p className="mt-1 text-stone-700">{firstSentence(tidy(t.what_it_is), 240)}</p>}
          {t.last && t.last.meeting_id !== meetingId && (
            <p className="mt-2 text-stone-600"><span className="font-medium text-stone-800">Last time</span>{" "}
              (<Link href={`/meetings/${t.last.meeting_id}#item-${t.last.idx}`} className="text-[var(--brand)] hover:underline">{fmtDate(t.last.date, { month: "short", day: "numeric" })}, {t.last.board}</Link>):{" "}
              {firstSentence(tidy(t.last.outcome || t.last.summary), 200)}</p>
          )}
          {t.next_deadline?.what && (
            <p className="mt-2 text-stone-600"><span className="font-medium text-stone-800">{t.next_deadline.date && t.next_deadline.date < new Date().toISOString().slice(0, 10) ? "Latest step" : "Next"}</span>
              {t.next_deadline.date ? ` (${dayOf(t.next_deadline.date)})` : ""}: {tidy(t.next_deadline.what)}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** What this board left open at recent meetings: a likely guide to what comes back before the agenda is out. */
export function OpenItems({ items }: { items: OpenItem[] }) {
  return (
    <ul className="space-y-2 text-sm">
      {items.map((o) => (
        <li key={`${o.meeting_id}-${o.idx}`} className="rounded-lg border border-stone-200 bg-white px-4 py-3">
          <Link href={`/meetings/${o.meeting_id}#item-${o.idx}`} className="font-medium text-[var(--brand)] hover:underline">{o.title}</Link>
          <span className="text-stone-500"> · {fmtDate(o.date, { month: "short", day: "numeric" })}</span>
          <p className="text-stone-700"><Icon name="ArrowRight" size={13} className="mr-1 inline text-stone-500" />{tidy(o.next_step)}{o.decide_by ? ` (by ${dayOf(o.decide_by)})` : ""}</p>
        </li>
      ))}
    </ul>
  );
}

/** The board's previous and next meeting. */
export function BoardNeighbors({ prev, next, board }: { prev: BoardMeeting | null; next: BoardMeeting | null; board: { name: string; href: string } | null }) {
  if (!prev && !next && !board) return null;
  return (
    <nav aria-label="This board's other meetings" className="flex flex-wrap justify-between gap-2 text-sm">
      {prev ? <Link href={`/meetings/${prev.id}`} className="text-stone-600 hover:underline">← Previous meeting, {fmtDate(prev.date, { month: "short", day: "numeric" })}</Link> : <span />}
      {board && <Link href={board.href} className="font-medium text-[var(--brand)] hover:underline">About the {board.name}</Link>}
      {next && <Link href={`/meetings/${next.id}`} className="text-stone-600 hover:underline">Next meeting, {fmtDate(next.date, { month: "short", day: "numeric" })} →</Link>}
    </nav>
  );
}

export { IconHeading };
