/**
 * Seat grids: one small square per seat on a board, so "where are the gaps" reads at a glance
 * (docs/visual-language.md §4.2). Filled = held, dashed = open, amber edge = term ending soon or past.
 * Tap or hover a square for who holds it and when the term ends.
 */
import { Help } from "./help";
import { fmtDate } from "./ui";
import { initials } from "@/lib/visual";
import { seatName, type Seat } from "@/lib/roster";

/** Terms ending within this many days are flagged (most appointed terms end June 30). */
export const TERM_SOON_DAYS = 183;

export type SeatState = "held" | "soon" | "past" | "open" | "ex_officio";

export function seatState(s: Seat, today: string): SeatState {
  if (s.vacant) return "open";
  if (s.indefinite) return "ex_officio";
  if (!s.term_end) return "held";
  if (s.term_end < today) return "past";
  const days = (new Date(s.term_end).getTime() - new Date(today).getTime()) / 86_400_000;
  return days <= TERM_SOON_DAYS ? "soon" : "held";
}

const longDate = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

export function seatLine(s: Seat, today: string): string {
  const st = seatState(s, today);
  const who = s.vacant ? "Open seat" : seatName(s) || "Member";
  const role = s.role ? ` (${s.role})` : "";
  const term = st === "open" ? "" : st === "ex_officio" ? " · ex officio, no set term" : !s.term_end ? " · no term listed"
    : st === "past" ? ` · term ended ${longDate(s.term_end)}, still listed` : ` · term ends ${longDate(s.term_end)}`;
  return `${who}${role}${term}`;
}

function Square({ s, today, size, align }: { s: Seat; today: string; size: number; align?: "left" | "right" | "center" }) {
  const st = seatState(s, today);
  const base = "inline-flex items-center justify-center rounded-[4px] text-[9px] font-semibold leading-none";
  const look =
    st === "open" ? "border border-dashed border-[var(--status-open)] bg-white"
    : st === "soon" || st === "past" ? "bg-[var(--brand)]/80 text-white ring-2 ring-[var(--status-attention)] ring-offset-1"
    : st === "ex_officio" ? "bg-stone-300 text-stone-700"
    : "bg-[var(--brand)]/80 text-white";
  const label = seatLine(s, today);
  return (
    <Help label={label} align={align} trigger={
      <span className={`${base} ${look}`} style={{ width: size, height: size }}>
        {!s.vacant && size >= 20 ? initials(seatName(s)) : null}
      </span>
    }>
      {label}
    </Help>
  );
}

/** One square per seat, in the list's order (chairs first where the list puts them first). */
/** `align`: which edge the tap/hover card hangs from; use "right" where the grid sits at the right edge of a clipped card. */
export function SeatGrid({ seats, today, size = 20, align }: { seats: Seat[]; today: string; size?: number; align?: "left" | "right" | "center" }) {
  const open = seats.filter((s) => s.vacant).length;
  return (
    <span className="inline-flex flex-wrap gap-1" role="group"
      aria-label={`${seats.length} seats, ${open} open`}>
      {seats.map((s, i) => <Square key={i} s={s} today={today} size={size} align={align} />)}
    </span>
  );
}

/** The key for seat grids. */
export function SeatLegend({ className = "" }: { className?: string }) {
  const sq = "inline-block h-3.5 w-3.5 rounded-[3px]";
  const items: [string, string][] = [
    [`${sq} bg-[var(--brand)]/80`, "Seat held (initials; tap for name and term)"],
    [`${sq} bg-[var(--brand)]/80 ring-2 ring-[var(--status-attention)] ring-offset-1`, `Term ends within ${Math.round(TERM_SOON_DAYS / 30)} months, or has passed`],
    [`${sq} border border-dashed border-[var(--status-open)] bg-white`, "Open seat"],
    [`${sq} bg-stone-300`, "Ex officio"],
  ];
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600 ${className}`} aria-label="Key">
      {items.map(([c, l]) => <li key={l} className="inline-flex items-center gap-1.5"><span aria-hidden className={c} />{l}</li>)}
    </ul>
  );
}
