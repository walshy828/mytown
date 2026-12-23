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
 * One day of a list by date (/calendar, /headlines) as one card: the leaf inside it on the left, staying in view while
 * a long day scrolls by, and the day's rows beside it. On a phone the leaf and the day's name head the card instead.
 * `overflow-clip`, not hidden: it rounds the corners without stopping the leaf from sticking.
 */
export function DayGroup({ date, today, id, children }: { date: string; today: string; id?: string; children: ReactNode }) {
  const name = dayName(date, today), near = name === "Today" || name === "Tomorrow";
  return (
    <section id={id} aria-label={fmtDate(date, { weekday: "long", month: "long", day: "numeric" })}
      className="scroll-mt-28 overflow-clip rounded-2xl border border-stone-200 bg-white shadow-sm sm:grid sm:grid-cols-[5.25rem_minmax(0,1fr)]">
      <div className="flex items-center gap-3 max-sm:border-b max-sm:border-stone-100 max-sm:px-4 max-sm:py-2.5 sm:sticky sm:top-16 sm:flex-col sm:gap-1 sm:self-start sm:py-4">
        <DateLeaf date={date} weekday className="sm:self-center" />
        <span className={`text-sm font-semibold sm:text-xs ${near ? "text-[var(--brand)]" : "text-stone-700 sm:hidden"}`}>{name}</span>
      </div>
      <div className="flex min-w-0 flex-col justify-center sm:border-l sm:border-stone-100">{children}</div>
    </section>
  );
}
