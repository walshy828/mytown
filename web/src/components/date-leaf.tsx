/**
 * A date as a leaf off a wall calendar: month on a navy band, the number, and the day of the week when `weekday` is
 * set. The site's one picture for "this happened, or happens, on this day" (docs/visual-language.md §14).
 */
import type { ReactNode } from "react";
import { fmtDate } from "./ui";

export function DateLeaf({ date, weekday = false, className = "" }: { date: string; weekday?: boolean; className?: string }) {
  return (
    <span className={`block shrink-0 self-start overflow-hidden rounded-md border border-stone-300 bg-white text-center leading-none ${weekday ? "w-12" : "w-10"} ${className}`}>
      <span className="block bg-[var(--brand)] py-[3px] text-[10px] font-semibold uppercase tracking-wide text-white">{fmtDate(date, { month: "short" })}</span>{" "}
      <span className={`block font-display font-semibold leading-none tabular-nums text-[var(--brand-ink)] ${weekday ? "pt-1 text-xl" : "py-1 text-lg"}`}>{Number(date.slice(8))}</span>
      {weekday && <>{" "}<span className="block pb-1 pt-0.5 text-[11px] font-semibold text-stone-600">{fmtDate(date, { weekday: "short" })}</span></>}
    </span>
  );
}

/** "Today", "Tomorrow", else the weekday and date in full. */
export function dayName(date: string, today: string) {
  const n = Math.round((Date.parse(date) - Date.parse(today)) / 864e5);
  return n === 0 ? "Today" : n === 1 ? "Tomorrow" : fmtDate(date, { weekday: "long", month: "long", day: "numeric" });
}

/**
 * One day of a list by date (/calendar, /headlines): the leaf holds the left edge and stays in view while its day
 * scrolls by. On a phone it sits beside the day's name instead, so the rows below keep the full width.
 */
export function DayGroup({ date, today, id, children }: { date: string; today: string; id?: string; children: ReactNode }) {
  const name = dayName(date, today), near = name === "Today" || name === "Tomorrow";
  return (
    <section id={id} aria-label={fmtDate(date, { weekday: "long", month: "long", day: "numeric" })}
      className="scroll-mt-28 gap-3.5 sm:grid sm:grid-cols-[3.5rem_minmax(0,1fr)]">
      <div className="flex items-center gap-2.5 max-sm:mb-2 sm:sticky sm:top-20 sm:flex-col sm:gap-1 sm:self-start">
        <DateLeaf date={date} weekday className="sm:self-center" />
        <span className={`text-sm font-semibold sm:text-xs ${near ? "text-[var(--brand)]" : "text-stone-700 sm:hidden"}`}>{name}</span>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
