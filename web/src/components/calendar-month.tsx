/**
 * The weeks ahead as a wall calendar: a gold dot for each meeting and a ring with how many things are due, the same
 * marks as Home's day tiles. A day with anything on it jumps to that day in the list. Server component, no JavaScript.
 */
import { shiftDay } from "@/lib/activity";
import { type AgendaEntry, tally, tallyWords } from "@/lib/agenda";
import { weekOf } from "@/lib/calendar";
import { fmtDate } from "./ui";
import { Icon } from "./visual";

const DOTS = 4;

export function CalendarMonth({ entries, today, until, className = "" }: { entries: AgendaEntry[]; today: string; until: string; className?: string }) {
  const first = weekOf(today), weeks: string[][] = [];
  for (let w = first; w <= until; w = shiftDay(w, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => shiftDay(w, i)));
  const on = new Map<string, AgendaEntry[]>();
  for (const e of entries) on.set(e.date, [...(on.get(e.date) ?? []), e]);
  return (
    <section aria-labelledby="month-h" data-tour="calendar" className={`rounded-2xl border border-stone-200 bg-white p-4 shadow-sm ${className}`}>
      <h2 id="month-h" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]">
        <Icon name="CalendarDays" size={18} className="text-[var(--brand)]" />The weeks ahead
      </h2>
      <table className="mt-2 w-full table-fixed border-separate border-spacing-1">
        <caption className="sr-only">Meetings and due dates by day. A day with something on it links to the list.</caption>
        <thead>
          <tr>{weeks[0].map((d) => <th key={d} scope="col" className="pb-0.5 text-[11px] font-semibold text-stone-500">{fmtDate(d, { weekday: "short" })}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w[0]}>
              {w.map((d) => {
                const list = on.get(d) ?? [], t = tally(list), due = t.decisions + t.deadlines;
                const now = d === today, month = d === first || d.endsWith("-01");
                const face = (
                  <>
                    <span className="flex items-baseline justify-center gap-1 leading-none">
                      {month && <span className="text-[10px] font-semibold uppercase">{fmtDate(d, { month: "short" })}</span>}
                      <span className="font-display text-base font-semibold tabular-nums">{Number(d.slice(8))}</span>
                    </span>
                    <span aria-hidden className="mt-1 flex h-2.5 items-center justify-center gap-0.5 text-[10px] font-semibold leading-none tabular-nums">
                      {Array.from({ length: Math.min(t.meetings, DOTS) }, (_, i) => <span key={i} className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />)}
                      {due > 0 && <><span className={`ml-0.5 h-1.5 w-1.5 rounded-full border ${now ? "border-white" : "border-[var(--brand)]"}`} />{due}</>}
                    </span>
                  </>
                );
                const box = "block rounded-lg border px-0.5 py-1.5 text-center";
                return (
                  <td key={d} className="p-0" aria-current={now ? "date" : undefined}>
                    {list.length
                      ? <a href={`#d-${d}`} title={tallyWords(list) || "Canceled meeting"} aria-label={`${fmtDate(d, { weekday: "long", month: "long", day: "numeric" })}: ${tallyWords(list) || "canceled meeting"}`}
                          className={`${box} ${now ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-200 text-[var(--brand-ink)] hover:border-[var(--brand)]"}`}>{face}</a>
                      : <span className={`${box} ${now ? "border-[var(--brand)] text-[var(--brand-ink)]" : `border-transparent ${d < today ? "text-stone-400" : "bg-stone-100/70 text-stone-500"}`}`}>{face}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-stone-600" aria-label="Key">
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />A meeting</li>
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-1.5 rounded-full border border-[var(--brand)]" />Decisions and deadlines due</li>
      </ul>
    </section>
  );
}
