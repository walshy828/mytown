/**
 * The calendar as a grid: weeks across, boards down (docs/ui-review-2026-12.md §4). Each meeting is one of the
 * site's navy date tiles in its board's row and week; a clock marks a deadline that falls on a day with no meeting.
 * Server component, no JavaScript; on phones the grid scrolls sideways with the board names held on the left.
 */
import Link from "next/link";
import { fmtDate } from "./ui";
import { BodyIcon, Icon } from "./visual";
import { bodyKey, otherTown } from "@/lib/calendar";

export type AgendaEntry = {
  date: string; body: string | null;
  meeting?: { href: string; canceled: boolean; important: boolean; minor: boolean };
  /** `decision`: a decision due that day (Gavel), else a deadline (Clock). */
  items: { what: string; href: string; decision?: boolean }[];
};

function weekOf(date: string) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d.toISOString().slice(0, 10);
}

function Tile({ e }: { e: AgendaEntry }) {
  const d = new Date(e.date + "T12:00:00");
  const m = e.meeting;
  const what = e.items.map((x) => (x.decision ? `Decision: ${x.what}` : x.what)).join("; ");
  const title = `${e.body ?? "Deadline"}, ${fmtDate(e.date, { weekday: "short", month: "short", day: "numeric" })}${m?.canceled ? " (canceled)" : ""}${what ? `: ${what}` : ""}`;
  const face = (
    <>
      <span className="text-[9px] uppercase leading-none tracking-wide text-white/70">{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
      <span className="font-display text-base font-semibold leading-tight">{d.getDate()}</span>
    </>
  );
  const tone = m?.canceled ? "bg-stone-300 line-through" : m ? "bg-[var(--brand)]" : "bg-[var(--status-attention)]";
  const cls = `relative inline-flex w-10 flex-col items-center rounded-md px-1 py-1 text-white ${tone} ${m?.important ? "ring-2 ring-[var(--accent)] ring-offset-1" : ""}`;
  const mark = e.items.length > 0 && (
    <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-0.5 text-[9px] font-semibold text-stone-800 shadow ring-1 ring-stone-300" aria-hidden>
      {e.items.length}
    </span>
  );
  const href = m?.href ?? e.items[0]?.href;
  return href
    ? <Link href={href} title={title} className={`${cls} hover:brightness-110`} aria-label={title}>{face}{mark}</Link>
    : <span title={title} className={cls} role="img" aria-label={title}>{face}{mark}</span>;
}

export function AgendaGrid({ entries, showMinor }: { entries: AgendaEntry[]; showMinor: boolean }) {
  // Rows: boards with a main meeting or any deadline; smaller boards only when asked for (Research view).
  const keep = entries.filter((e) => showMinor || !e.meeting?.minor || e.items.length);
  const weeks = [...new Set(keep.map((e) => weekOf(e.date)))].sort();
  const bodies = new Map<string, { name: string; n: number; first: string }>();
  for (const e of keep) {
    const k = bodyKey(e.body) || "other";
    const b = bodies.get(k) ?? { name: e.body ?? "Deadlines", n: 0, first: e.date };
    b.n++; bodies.set(k, b);
  }
  const rows = [...bodies.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first.localeCompare(b[1].first));
  if (!weeks.length) return null;
  const cell = (k: string, wk: string) => keep.filter((e) => (bodyKey(e.body) || "other") === k && weekOf(e.date) === wk);
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full min-w-[34rem] border-collapse text-sm">
        <caption className="sr-only">Meetings and deadlines by board and week</caption>
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs font-semibold uppercase tracking-wide text-stone-500">
            <th scope="col" className="sticky left-0 z-10 bg-white px-3 py-2">Board</th>
            {weeks.map((w) => <th key={w} scope="col" className="px-2 py-2 font-semibold">Week of {fmtDate(w, { month: "short", day: "numeric" })}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map(([k, b]) => (
            <tr key={k}>
              <th scope="row" className="sticky left-0 z-10 w-40 bg-white px-3 py-2 text-left font-medium text-stone-800">
                <span className="flex items-start gap-1.5">
                  {b.name === "Deadlines" ? <Icon name="Clock" size={15} className="mt-[3px] text-[var(--status-attention)]" /> : <BodyIcon name={b.name} size={15} className="mt-[3px] text-[var(--brand)]" />}
                  <span>{b.name}{otherTown(b.name) && <span className="ml-1 rounded bg-stone-100 px-1 text-[10px] font-normal text-stone-600">Northborough</span>}</span>
                </span>
              </th>
              {weeks.map((w) => (
                <td key={w} className="px-2 py-2 align-top">
                  <span className="flex flex-wrap gap-1.5">{cell(k, w).map((e, i) => <Tile key={i} e={e} />)}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t border-stone-100 px-3 py-2 text-xs text-stone-600" aria-label="Key">
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3.5 w-3.5 rounded-sm bg-[var(--brand)]" />Meeting (number = decisions and deadlines that day)</li>
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3.5 w-3.5 rounded-sm bg-[var(--status-attention)]" />Deadline, no meeting</li>
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3.5 w-3.5 rounded-sm bg-stone-300" />Canceled</li>
      </ul>
    </div>
  );
}
