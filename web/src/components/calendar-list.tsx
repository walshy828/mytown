/**
 * The calendar as a list: weeks, then days, each day under one date leaf. Meetings lead with the board's icon, time and
 * what it is about; what is only due that day leads with a gavel (decision) or clock (deadline), so the two never
 * look alike. Smaller boards' and canceled meetings share one line a day in Simple.
 */
import Link from "next/link";
import { shiftDay } from "@/lib/activity";
import { type AgendaEntry, type AgendaItem, tallyWords } from "@/lib/agenda";
import { shortBoardName } from "@/lib/board-order";
import { otherTown, weekOf } from "@/lib/calendar";
import { tidy } from "@/lib/dates";
import { DayGroup } from "./date-leaf";
import { Fold } from "./fold";
import { More } from "./more";
import { Empty, fmtDate } from "./ui";
import { BodyIcon, Icon, StatusPill } from "./visual";

/** Weeks open in Simple, and items shown per board before "Show N more". */
const WEEKS_OPEN = 3, ITEMS = 2;

const board = (name: string | null) => (name ? shortBoardName(name) : "Deadline");
const Northborough = ({ body }: { body: string | null }) => (otherTown(body) ? <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-normal text-stone-600">Northborough</span> : null);

function Items({ items }: { items: AgendaItem[] }) {
  return (
    <ul className="space-y-1">
      {items.map((x, i) => (
        <li key={i} className="flex gap-2 text-sm leading-snug">
          {x.decision ? <Icon name="Gavel" size={14} className="mt-[3px] text-[var(--brand)]" label="Decision" />
            : <Icon name="Clock" size={14} className="mt-[3px] text-[var(--status-attention)]" label="Deadline" />}
          <Link href={x.href} className="min-w-0 text-stone-800 hover:underline">{tidy(x.what)}</Link>
        </li>
      ))}
    </ul>
  );
}

/** Decisions first; the rest of a long list opens in place. */
function Due({ items }: { items: AgendaItem[] }) {
  const all = [...items].sort((a, b) => Number(!!b.decision) - Number(!!a.decision));
  // "Show 1 more" would take the line it saves.
  const cut = all.length <= ITEMS + 1 ? all.length : ITEMS;
  return (
    <>
      <Items items={all.slice(0, cut)} />
      <More count={all.length - cut} noun="due that day" className="!mt-0.5 pl-[22px]"><Items items={all.slice(cut)} /></More>
    </>
  );
}

function Entry({ e }: { e: AgendaEntry }) {
  const m = e.meeting;
  if (!m) return (
    <li className="px-3.5 py-2.5">
      <p className="mb-1 pl-[22px] text-xs font-semibold text-stone-500">{board(e.body)}<Northborough body={e.body} /></p>
      <Due items={e.items} />
    </li>
  );
  return (
    <li className="flex gap-2.5 px-3.5 py-3">
      <BodyIcon name={e.body} size={18} className={`mt-0.5 ${m.canceled ? "text-stone-400" : "text-[var(--brand)]"}`} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 leading-snug">
          <Link href={m.href} className={`font-semibold hover:underline ${m.canceled ? "text-stone-500 line-through" : "text-stone-900"}`}>{board(e.body)}</Link>
          <Northborough body={e.body} />
          {m.canceled ? <StatusPill kind="quiet">Canceled</StatusPill> : m.time && <span className="text-sm tabular-nums text-stone-600">{m.time}</span>}
          {!m.canceled && m.zoom && <a href={m.zoom} className="text-sm text-[var(--brand)] hover:underline">Join by Zoom</a>}
        </p>
        {!m.canceled && m.about && <p className="mt-0.5 text-sm leading-snug text-stone-600">{tidy(m.about)}</p>}
        {e.items.length > 0 && <div className="mt-1.5"><Due items={e.items} /></div>}
      </div>
    </li>
  );
}

function Day({ date, today, list, research }: { date: string; today: string; list: AgendaEntry[]; research: boolean }) {
  // Only a bare minor meeting joins the one-line list: anything with something due stays a row.
  const small = (e: AgendaEntry) => !research && !!e.meeting?.minor && !e.items.length;
  const rows = list.filter((e) => !small(e)), also = list.filter(small);
  return (
    <DayGroup id={`d-${date}`} date={date} today={today}>
      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
        {rows.length > 0 && <ul className="divide-y divide-stone-100">{rows.map((e, i) => <Entry key={i} e={e} />)}</ul>}
        {also.length > 0 && (
          <ul className={`flex flex-wrap gap-x-4 gap-y-1 px-3.5 py-2.5 text-sm ${rows.length ? "border-t border-stone-100 bg-stone-50" : ""}`} aria-label="Smaller boards and canceled meetings">
            {also.map((e, i) => (
              <li key={i} className="flex items-center gap-1.5 text-stone-600">
                <BodyIcon name={e.body} size={15} className="text-stone-500" />
                <Link href={e.meeting!.href} className={`hover:underline ${e.meeting!.canceled ? "line-through" : "text-stone-800"}`}>{board(e.body)}</Link>
                {e.meeting!.canceled ? <span className="text-xs">canceled</span> : e.meeting!.time && <span className="tabular-nums">{e.meeting!.time}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </DayGroup>
  );
}

export function CalendarList({ entries, today, research }: { entries: AgendaEntry[]; today: string; research: boolean }) {
  if (!entries.length) return <Empty>Nothing posted yet for the coming weeks.</Empty>;
  const weeks = [...new Set(entries.map((e) => weekOf(e.date)))], now = weekOf(today);
  const title = (w: string) => (w === now ? "This week" : w === shiftDay(now, 7) ? "Next week" : `Week of ${fmtDate(w, { month: "long", day: "numeric" })}`);
  const days = (w: string) => {
    const list = entries.filter((e) => weekOf(e.date) === w);
    return <div className="space-y-4">{[...new Set(list.map((e) => e.date))].map((d) => <Day key={d} date={d} today={today} list={list.filter((e) => e.date === d)} research={research} />)}</div>;
  };
  const gist = (w: string) => tallyWords(entries.filter((e) => weekOf(e.date) === w));
  const open = research ? weeks : weeks.slice(0, WEEKS_OPEN), later = weeks.slice(open.length);
  return (
    <div>
      <div className="space-y-7">
        {open.map((w) => (
          <section key={w} aria-label={title(w)}>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 border-b border-stone-200 pb-1">
              <h2 className="font-display text-lg font-semibold text-[var(--brand-ink)]">{title(w)}</h2>
              <span className="text-sm text-stone-600">{gist(w)}</span>
            </div>
            {days(w)}
          </section>
        ))}
      </div>
      {later.length > 0 && <div className="mt-6 border-t border-stone-200">{later.map((w) => <Fold key={w} sub id={`w-${w}`} title={title(w)} gist={gist(w)}>{days(w)}</Fold>)}</div>}
    </div>
  );
}
