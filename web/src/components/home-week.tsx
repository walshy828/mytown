/**
 * Home's "This week": seven day tiles, today open, and what each day holds: its meetings (with the time and what they
 * are about) and any step due on a topic. Under it, the next dated steps on the town's big topics, so a quiet week
 * still says what is coming. No AI here: agendas, previews and topic roadmaps already written.
 */
import Link from "next/link";
import { shortBoardName } from "@/lib/board-order";
import { otherTown } from "@/lib/calendar";
import { shiftDay } from "@/lib/activity";
import { tidy } from "@/lib/dates";
import { getDayMeetings, type TodayMeeting } from "@/lib/headlines";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { PickOne } from "./pick-one";
import { fmtDate, MoreLink } from "./ui";
import { BodyIcon, Icon, StatusPill } from "./visual";

/** How many of the top topics' next steps count as "dates to watch", and how far ahead. */
const TOPICS = 25, AHEAD_DAYS = 45, SHOWN = 3;

export const townToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export async function getWeek(today: string) {
  const [meetings, scores] = await Promise.all([getDayMeetings(today, shiftDay(today, 6)), getTopicScores()]);
  const topics = scores.filter((t) => t.status !== "closed").slice(0, TOPICS);
  const cards = await getTopicCards(topics);
  const seen = new Set<string>();
  const steps = topics.flatMap((t) => {
    const n = cards.get(t.topic_id)?.next;
    return n?.date && !n.month && n.date >= today && n.date <= shiftDay(today, AHEAD_DAYS) ? [{ topic: t.topic_id, title: t.title, date: n.date, who: n.who, text: n.text }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date))
    // One line per board and day: the highest-ranked topic's (the sort keeps rank order within a day).
    .filter((s) => { const k = `${s.date}|${s.who}`; return !seen.has(k) && !!seen.add(k); });
  return { meetings, steps };
}

export async function HomeWeek({ today, className = "" }: { today: string; className?: string }) {
  const { meetings, steps } = await getWeek(today);
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(today, i));
  const nextDay = days.slice(1).find((d) => meetings.some((m) => m.meeting_date === d));
  const choices = days.map((d, i) => {
    const list = meetings.filter((m) => m.meeting_date === d), due = steps.filter((s) => s.date === d);
    const n = list.length;
    return {
      id: d, off: !n && !due.length,
      tab: (
        <span className="flex flex-col items-center">
          <span className="text-[11px] font-semibold leading-tight">{i === 0 ? "Today" : fmtDate(d, { weekday: "short" })}</span>
          <span className="font-display text-lg font-semibold leading-tight">{Number(d.slice(8))}</span>
          <span aria-hidden className="flex h-2 items-center gap-0.5">
            {list.slice(0, 4).map((m) => <span key={m.id} className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />)}
            {due.length > 0 && <span className="h-1.5 w-1.5 rounded-full border border-[var(--accent)]" />}
          </span>
          <span className="sr-only">{fmtDate(d, { month: "long", day: "numeric" })}: {n} meeting{n === 1 ? "" : "s"}{due.length ? `, ${due.length} due` : ""}</span>
        </span>
      ),
      panel: (
        <div className="pt-2.5">
          {n || due.length ? (
            <ul className="space-y-2">
              {list.slice(0, 3).map((m) => <Meeting key={m.id} m={m} />)}
              {due.map((s) => <Step key={s.topic} s={s} />)}
              {n > 3 && <li className="pl-7 text-sm"><Link href="/calendar" className="text-[var(--brand)] hover:underline">{n - 3} more meeting{n === 4 ? "" : "s"} →</Link></li>}
            </ul>
          ) : (
            <p className="text-sm text-stone-600">No meetings today.{nextDay ? ` The next ones are ${fmtDate(nextDay, { weekday: "long" })}.` : " None are posted for the rest of the week."}</p>
          )}
        </div>
      ),
    };
  });
  const later = steps.filter((s) => s.date > days[6]).slice(0, SHOWN);
  return (
    <section id="week" aria-labelledby="week-h" className={`scroll-mt-20 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 id="week-h" className="font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]">This week</h2>
        <MoreLink href="/calendar">Full calendar</MoreLink>
      </div>
      <PickOne label="Pick a day" look="tiles" start={today} choices={choices} />
      {later.length > 0 && (
        <div className="mt-3 border-t border-stone-100 pt-2.5">
          <h3 className="text-xs font-semibold text-stone-500">Dates to watch</h3>
          <ul className="mt-1 space-y-1">
            {later.map((s, i) => (
              <li key={s.topic} className={`flex items-baseline gap-2 text-sm ${i > 1 ? "short:hidden" : ""}`}>
                <span className="w-12 shrink-0 font-semibold tabular-nums text-[var(--brand)]">{fmtDate(s.date, { month: "short", day: "numeric" })}</span>
                <Link href={`/topics/${s.topic}`} title={s.title} className="line-clamp-2 text-stone-800 hover:underline sm:line-clamp-1">
                  {s.text}<span className="text-stone-500"> · {s.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Meeting({ m }: { m: TodayMeeting }) {
  const time = (m.preview?.start_time ?? m.zoom_time)?.replace(/\b([ap])\.?m\.?/i, (_, x: string) => `${x.toUpperCase()}M`);
  return (
    <li className="flex gap-2.5">
      <BodyIcon slug={m.board_slug} size={18} className="mt-0.5 text-[var(--brand)]" />
      <div className="min-w-0 text-sm leading-snug">
        <p className="flex flex-wrap items-center gap-x-2">
          <Link href={`/meetings/${m.id}`} className="font-semibold text-stone-900 hover:underline">{shortBoardName(m.board)}</Link>
          {m.status === "held" ? <StatusPill kind="done">Held</StatusPill> : time && <span className="text-stone-500">{time}</span>}
          {otherTown(m.board) && <span className="text-xs text-stone-500">Northborough</span>}
        </p>
        <p className="line-clamp-2 text-stone-600 short:line-clamp-1">{m.news ? tidy(m.news) : m.preview?.headline ? tidy(m.preview.headline) : m.has_agenda ? "Agenda posted." : "No agenda posted yet."}</p>
      </div>
    </li>
  );
}

function Step({ s }: { s: { topic: string; title: string; text: string } }) {
  return (
    <li className="flex gap-2.5 text-sm leading-snug">
      <Icon name="Clock" size={18} className="mt-0.5 text-[var(--status-attention)]" label="Due" />
      <p className="min-w-0"><Link href={`/topics/${s.topic}`} className="font-semibold text-stone-900 hover:underline">{s.text}</Link>
        <span className="block text-stone-600">{s.title}</span></p>
    </li>
  );
}
