import Link from "next/link";
import { Help } from "@/components/help";
import { More } from "@/components/more";
import { fmtDate } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { GRACE_DAYS, MENTION_KIND, mentionHref, noSignYet, tracked, type Mention } from "@/lib/mentions";
import type { BodyCount, Referrals } from "@/lib/links";
import { clockOf, watchUrl } from "@/lib/video";
import type { StatusKind } from "@/lib/visual";

/**
 * "Mentioned elsewhere": where another board's meeting named this one (docs/board-mentions-design.md). Rows from
 * lib/mentions.ts; the kind is read off the summary's wording by rules until the discussion pass reads it.
 */
const day = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

export function KindTag({ m }: { m: Mention }) {
  const k = MENTION_KIND[m.kind];
  return (
    <Help label={k.means} trigger={
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700"><Icon name={k.icon} size={14} className="text-[var(--brand)]" />{k.word}</span>
    }>{k.means}. Sorted by the summary&rsquo;s wording, so read the sentence to be sure.</Help>
  );
}

/** Taken up (with a link to that meeting), no sign yet, or nothing for mentions that ask nothing. */
export function FollowThrough({ m, today }: { m: Mention; today: string }) {
  if (!tracked(m) || m.date > today) return null;
  if (m.takenUp) {
    return (
      <Link href={`/meetings/${m.takenUp.meeting_id}`} className="hover:opacity-80">
        <StatusPill kind="done">{m.takenUp.how === "agenda" && m.takenUp.date >= today ? "On its agenda" : "Taken up"} {day(m.takenUp.date)}</StatusPill>
      </Link>
    );
  }
  if (noSignYet(m, today)) return <StatusPill kind="attention">No sign yet</StatusPill>;
  return <StatusPill kind="quiet">Not taken up yet</StatusPill>;
}

export function MentionRow({ m, today, compact = false }: { m: Mention; today: string; compact?: boolean }) {
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <KindTag m={m} />
        <span className="inline-flex items-center gap-1.5 text-sm text-stone-700">
          <BodyIcon slug={m.from} name={m.fromName} size={14} />
          {m.fromHref ? <Link href={m.fromHref} className="hover:underline">{m.fromName}</Link> : m.fromName}
        </span>
        <span className="text-xs text-stone-500">{m.source === "agenda" ? (m.date >= today ? "Agenda for " : "Agenda of ") : ""}{day(m.date)}</span>
        <FollowThrough m={m} today={today} />
      </div>
      {m.title && <p className="mt-1 font-medium text-stone-900"><Link href={mentionHref(m)} className="hover:underline">{m.title}</Link></p>}
      {(!compact || !m.title) && <p className="mt-0.5 max-w-3xl text-sm leading-relaxed text-stone-700">{m.sentence}</p>}
      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <Link href={mentionHref(m)} className="text-[var(--brand)] hover:underline">{m.source === "agenda" ? "See the agenda" : "Read the item"}</Link>
        {m.video && m.start_s != null && (
          <a href={watchUrl(m.video, m.start_s)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline">
            <Icon name="Video" size={13} />Watch from {clockOf(m.start_s)}<Icon name="ExternalLink" size={11} />
          </a>
        )}
        {m.video && m.source === "summary" && <Link href={`/meetings/${m.meeting_id}#transcript`} className="text-[var(--brand)] hover:underline">Transcript</Link>}
        {!compact && m.topic_id && m.topic_title && <Link href={`/topics/${m.topic_id}`} className="text-stone-500 hover:underline">Topic: {m.topic_title}</Link>}
      </p>
    </li>
  );
}

const YEAR = 365;
const daysAgo = (today: string, n: number) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);

/**
 * "What have other boards asked of it?" on a board's page: asks still open, asks it took up, then the boards it trades
 * matters with, and mentions that ask nothing, folded. Each group says what its rows have in common, so a row carries
 * only who asked, what, and (when taken up) when.
 */
export function MentionsSection({ mentions, refs, today, research }: { mentions: Mention[]; refs: Referrals; today: string; research: boolean }) {
  const coming = mentions.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = mentions.filter((m) => m.date < today), since = daysAgo(today, YEAR);
  const asks = past.filter((m) => tracked(m) && m.date >= since);
  const open = asks.filter((m) => !m.takenUp).sort((a, b) => Number(noSignYet(b, today)) - Number(noSignYet(a, today)) || b.date.localeCompare(a.date));
  const taken = asks.filter((m) => m.takenUp);
  const other = past.filter((m) => !asks.includes(m));
  return (
    <div className="space-y-5">
      <div className="grid items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        {coming.length > 0 && <Group kind="active" icon="CalendarClock" title="On another board's agenda soon" rows={coming} today={today} research={research} />}
        {open.length > 0 && <Group kind="attention" icon="Hourglass" title="Still open" rows={open} today={today} research={research}
          help={`This board hasn't had the same topic on an agenda or in a meeting since it was asked. After ${GRACE_DAYS} days without that, the row says there is no sign yet. It may have been handled outside a meeting.`} />}
        {taken.length > 0 && <Group kind="done" icon="Check" title="Taken up" rows={taken} today={today} research={research}
          help="This board had the same topic on an agenda or in a meeting within 180 days of being asked. That doesn't say it did what was asked." />}
      </div>
      {!coming.length && !asks.length && <p className="text-sm text-stone-600">No other board&rsquo;s meeting has asked something of this one in the last 12 months.</p>}
      <TradesWith refs={refs} />
      {other.length > 0 && (
        <More count={other.length} noun="" label={`Show ${other.length} other ${other.length === 1 ? "mention" : "mentions"}: named with nothing asked, or over a year ago`}>
          <ul className="divide-y divide-stone-100">{other.map((m) => <MentionRow key={m.id} m={m} today={today} />)}</ul>
        </More>
      )}
      <p className="text-xs text-stone-500">Found by rule in meeting summaries and posted agendas from the last two years, and sorted by their wording.</p>
    </div>
  );
}

const SHOWN = 4;
function Group({ kind, icon, title, rows, today, research, help }: {
  kind: StatusKind; icon: "CalendarClock" | "Hourglass" | "Check"; title: string; rows: Mention[]; today: string; research: boolean; help?: string;
}) {
  const list = (some: Mention[]) => <ul className="divide-y divide-stone-100">{some.map((m) => <AskRow key={m.id} m={m} today={today} research={research} />)}</ul>;
  return (
    <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <h3 className="flex items-center gap-2 border-b border-stone-100 px-4 py-2.5 font-semibold text-stone-900">
        <span style={{ color: `var(--status-${kind})` }}><Icon name={icon} size={17} /></span><span>{title}</span>
        <span className="font-normal tabular-nums text-stone-500">{rows.length}</span>
        {help && <span className="ml-auto text-xs font-normal"><Help label={`What "${title}" means`} trigger={<span className="inline-flex items-center gap-1 text-stone-600"><Icon name="CircleHelp" size={14} />What this means</span>}>{help}</Help></span>}
      </h3>
      {list(rows.slice(0, SHOWN))}
      {rows.length > SHOWN && <div className="border-t border-stone-100 px-4 pb-2"><More count={rows.length - SHOWN} noun="" className="!mt-1"><div className="-mx-4">{list(rows.slice(SHOWN))}</div></More></div>}
    </section>
  );
}

/** One ask: who asked and when, what about, the words, and what became of it. */
function AskRow({ m, today, research }: { m: Mention; today: string; research: boolean }) {
  return (
    <li className="px-4 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-stone-500">
        <BodyIcon slug={m.from} name={m.fromName} size={14} />
        <span className="font-semibold text-stone-700">{m.fromHref ? <Link href={m.fromHref} className="hover:underline">{m.fromName}</Link> : m.fromName}</span>
        <span>· {day(m.date)}</span>
        {m.date < today && <span>· {MENTION_KIND[m.kind].word.toLowerCase()}</span>}
      </p>
      {m.title && <p className="mt-0.5 font-medium text-stone-900"><Link href={mentionHref(m)} className="hover:underline">{m.title}</Link></p>}
      {/* The summary's sentence often repeats the title of an agenda line. */}
      {m.sentence !== m.title && <p className="mt-0.5 line-clamp-3 text-stone-600">{m.sentence}</p>}
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs empty:hidden">
        {m.takenUp ? <Link href={`/meetings/${m.takenUp.meeting_id}`} className="text-[var(--brand)] hover:underline">{m.takenUp.how === "agenda" ? "On its agenda" : "Discussed"} {day(m.takenUp.date)} →</Link>
          : m.date < today && (noSignYet(m, today) ? <StatusPill kind="attention">No sign yet</StatusPill> : <StatusPill kind="quiet">Asked in the last {GRACE_DAYS} days</StatusPill>)}
        {!m.title && <Link href={mentionHref(m)} className="text-[var(--brand)] hover:underline">{m.source === "agenda" ? "See the agenda" : "Read the item"} →</Link>}
        {research && m.video && m.start_s != null && <a href={watchUrl(m.video, m.start_s)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="Video" size={13} />Watch from {clockOf(m.start_s)}<Icon name="ExternalLink" size={11} /></a>}
        {research && m.topic_id && m.topic_title && <Link href={`/topics/${m.topic_id}`} className="text-stone-500 hover:underline">Topic: {m.topic_title}</Link>}
      </p>
    </li>
  );
}

/** The boards matters go back and forth with: how many items each way, and the latest. Read off the summaries' decisions. */
function TradesWith({ refs }: { refs: Referrals }) {
  const by = new Map<string, { b: BodyCount; in: number; out: number }>();
  for (const [dir, list] of [["in", refs.incoming], ["out", refs.outgoing]] as const) for (const b of list) {
    if (b.slug === "town-meeting") continue; // it has its own place under "Who makes the final decision?"
    const x = by.get(b.slug) ?? { b, in: 0, out: 0 };
    x[dir] = b.n;
    if (b.latest.date > x.b.latest.date) x.b = b;
    by.set(b.slug, x);
  }
  const rows = [...by.values()].sort((a, b) => b.in + b.out - a.in - a.out);
  if (!rows.length) return null;
  const list = (some: typeof rows) => (
    <ul className="divide-y divide-stone-100">
      {some.map(({ b, in: i, out }) => (
        <li key={b.slug} className="grid items-baseline gap-x-5 gap-y-0.5 px-4 py-2 text-sm sm:grid-cols-[17rem_12rem_minmax(0,1fr)]">
          <span className="inline-flex items-center gap-1.5 font-medium text-stone-900"><BodyIcon slug={b.slug} name={b.name} size={15} />{b.href ? <Link href={b.href} className="hover:underline">{b.name}</Link> : b.name}</span>
          <span className="tabular-nums text-stone-600">{[i && `${i} sent here`, out && `${out} sent there`].filter(Boolean).join(", ")}</span>
          <span className="min-w-0 truncate text-stone-600">Latest: <Link href={`/meetings/${b.latest.meeting}${b.latest.item != null ? `?item=${b.latest.item}` : ""}`} className="hover:underline">{b.latest.title || "meeting item"}</Link>, {day(b.latest.date)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <section id="works-with" className="scroll-mt-28 overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <h3 className="flex items-center gap-2 border-b border-stone-100 px-4 py-2.5 font-semibold text-stone-900"><Icon name="Network" size={17} className="text-[var(--brand)]" />Boards it works with</h3>
      {list(rows.slice(0, 5))}
      {rows.length > 5 && <div className="border-t border-stone-100 px-4 pb-2"><More count={rows.length - 5} noun="" className="!mt-1"><div className="-mx-4">{list(rows.slice(5))}</div></More></div>}
    </section>
  );
}
