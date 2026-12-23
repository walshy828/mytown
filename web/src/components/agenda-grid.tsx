/**
 * The calendar as a grid: weeks across, boards down (docs/ui-review-2026-12.md §4). A meeting is a solid navy tile in
 * its board's row and week; a day with only something due is an outlined one. Under the number: how many are due.
 * Server component, no JavaScript; on phones the grid scrolls sideways with the board names held on the left.
 */
import Link from "next/link";
import { fmtDate } from "./ui";
import { BodyIcon, Icon } from "./visual";
import type { AgendaEntry } from "@/lib/agenda";
import { shortBoardName } from "@/lib/board-order";
import { bodyKey, otherTown, weekOf } from "@/lib/calendar";

function Tile({ e }: { e: AgendaEntry }) {
  const d = new Date(e.date + "T12:00:00");
  const m = e.meeting;
  const what = e.items.map((x) => (x.decision ? `Decision: ${x.what}` : x.what)).join("; ");
  const title = `${e.body ?? "Deadline"}, ${fmtDate(e.date, { weekday: "short", month: "short", day: "numeric" })}${m?.canceled ? " (canceled)" : ""}${what ? `: ${what}` : ""}`;
  const n = e.items.length, solid = !!m && !m.canceled;
  const face = (
    <>
      <span className={`text-[10px] font-semibold leading-none ${solid ? "text-white/80" : "text-stone-500"}`}>{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
      <span className="font-display text-base font-semibold leading-tight tabular-nums">{d.getDate()}</span>
      {n > 0 && (
        <span aria-hidden className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] font-semibold leading-none">
          <Icon name={e.items.some((x) => x.decision) ? "Gavel" : "Clock"} size={10} className={solid ? "text-[var(--accent)]" : e.items.some((x) => x.decision) ? "text-[var(--brand)]" : "text-[var(--status-attention)]"} />{n}
        </span>
      )}
    </>
  );
  const tone = solid ? "border-[var(--brand)] bg-[var(--brand)] text-white" : m ? "border-stone-200 bg-stone-100 text-stone-500 line-through" : "border-stone-300 bg-white text-[var(--brand-ink)]";
  const cls = `inline-flex w-11 flex-col items-center rounded-md border px-1 py-1.5 ${tone}`;
  const href = m?.href ?? e.items[0]?.href;
  return href
    ? <Link href={href} title={title} className={`${cls} hover:border-[var(--brand)] hover:shadow-md`} aria-label={title}>{face}</Link>
    : <span title={title} className={cls} role="img" aria-label={title}>{face}</span>;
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
    <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
      <table className="w-full min-w-[34rem] border-collapse text-sm">
        <caption className="sr-only">Meetings and deadlines by board and week</caption>
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs font-semibold text-stone-500">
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
                  <span>{shortBoardName(b.name)}{otherTown(b.name) && <span className="ml-1 rounded bg-stone-100 px-1 text-[10px] font-normal text-stone-600">Northborough</span>}</span>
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
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3.5 w-3.5 rounded-sm border border-[var(--brand)] bg-[var(--brand)]" />Meeting</li>
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3.5 w-3.5 rounded-sm border border-stone-400 bg-white" />Something due, no meeting posted</li>
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3.5 w-3.5 rounded-sm border border-stone-200 bg-stone-100" />Canceled</li>
        <li className="inline-flex items-center gap-1.5"><Icon name="Gavel" size={13} className="text-[var(--brand)]" />Decisions due (with any deadlines)</li>
        <li className="inline-flex items-center gap-1.5"><Icon name="Clock" size={13} className="text-[var(--status-attention)]" />Deadlines only</li>
      </ul>
    </div>
  );
}
