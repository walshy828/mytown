import Link from "next/link";
import { Help } from "@/components/help";
import { fmtDate } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { countMentions, GRACE_DAYS, MENTION_KIND, mentionHref, noSignYet, tracked, type Mention } from "@/lib/mentions";
import { clockOf, watchUrl } from "@/lib/video";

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
        <StatusPill kind="done">{m.takenUp.how === "agenda" && m.takenUp.date >= today ? "On your agenda" : "Taken up"} {day(m.takenUp.date)}</StatusPill>
      </Link>
    );
  }
  if (noSignYet(m, today)) return <StatusPill kind="attention">No sign yet it reached this board</StatusPill>;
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

const SHOWN = 8;

export function MentionsSection({ mentions, today, research }: { mentions: Mention[]; today: string; research: boolean }) {
  const coming = mentions.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = mentions.filter((m) => m.date < today);
  const c = countMentions(mentions, today);
  // Simple: what asks something of this board first; Research: everything, newest first.
  const list = research ? past : [...past.filter((m) => MENTION_KIND[m.kind].asks), ...past.filter((m) => !MENTION_KIND[m.kind].asks)];
  const head = list.slice(0, SHOWN), rest = list.slice(SHOWN);
  return (
    <>
      <p className="-mt-1 mb-3 max-w-3xl text-sm text-stone-500">
        Where another board&rsquo;s meeting named this one: a question, a request, something waiting on it, or information it has.
        Found in the meeting summaries and posted agendas; the kind is read from the wording. &ldquo;Taken up&rdquo; means this board later had the
        same topic on an agenda or in a meeting within 180 days; after {GRACE_DAYS} days without that, the page says there&rsquo;s no sign yet.
      </p>
      {c.total > 0 && (
        <p className="mb-3 text-sm text-stone-700">
          Last 12 months: <b className="tabular-nums">{c.total}</b> {c.total === 1 ? "mention" : "mentions"} by {c.boards} {c.boards === 1 ? "board" : "boards"}
          {c.asks > 0 && <> · <b className="tabular-nums">{c.asks}</b> asked something of this board, {c.takenUp} taken up{c.open > 0 && <>, <b className="tabular-nums">{c.open}</b> with no sign yet</>}</>}
        </p>
      )}
      {coming.length > 0 && (
        <div className="mb-4 rounded-xl border border-stone-200 bg-white px-4 py-2">
          <p className="flex items-center gap-1.5 pt-1 text-xs font-semibold uppercase tracking-wide text-stone-500"><Icon name="CalendarClock" size={13} />Coming up elsewhere</p>
          <ul className="divide-y divide-stone-100">{coming.map((m) => <MentionRow key={m.id} m={m} today={today} />)}</ul>
        </div>
      )}
      {list.length === 0 ? <p className="text-sm text-stone-500">No other board&rsquo;s meeting has named this one in the last two years.</p> : (
        <>
          <ul className="divide-y divide-stone-100">{head.map((m) => <MentionRow key={m.id} m={m} today={today} />)}</ul>
          {rest.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer text-sm text-[var(--brand)] hover:underline">Show {rest.length} more</summary>
              <ul className="divide-y divide-stone-100">{rest.map((m) => <MentionRow key={m.id} m={m} today={today} />)}</ul>
            </details>
          )}
        </>
      )}
    </>
  );
}
