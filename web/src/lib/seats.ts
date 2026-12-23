/**
 * Who sits on a board, ready to draw (pure: no database, no React). Every place that shows a board's members goes through
 * `orderSeats` and `seatState`, so the order, the marks and the words match on every page (docs/visual-language.md §4.2).
 */

/** Terms ending within this many days are flagged (most appointed terms end June 30). */
export const TERM_SOON_DAYS = 183;

export type SeatState = "held" | "soon" | "past" | "open" | "ex_officio";

type SeatFacts = { vacant: boolean; indefinite: boolean; term_end: string | null; role: string | null };

export function seatState(s: SeatFacts, today: string): SeatState {
  if (s.vacant) return "open";
  if (s.indefinite) return "ex_officio";
  if (!s.term_end) return "held";
  if (s.term_end < today) return "past";
  const days = (new Date(s.term_end).getTime() - new Date(today).getTime()) / 86_400_000;
  return days <= TERM_SOON_DAYS ? "soon" : "held";
}

export const isChair = (role: string | null) => /^(co-?)?chair/i.test(role ?? "");

/** Chair, vice chair, other officers, members, alternates, ex officio, then the open seats together at the end. */
export function orderSeats<T extends SeatFacts>(seats: T[]): T[] {
  const rank = (s: T) => s.vacant ? 6 : isChair(s.role) ? 0 : /vice/i.test(s.role ?? "") ? 1
    : /alternate/i.test(s.role ?? "") ? 4 : s.role ? 2 : s.indefinite ? 5 : 3;
  return seats.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
}

/** One seat as the token, the contact card and the member lists draw it. */
export type SeatView = {
  state: SeatState; chair: boolean;
  /** "Open seat" when no one holds it. */
  name: string; first: string; last: string;
  role: string | null; title: string | null;
  term: string; email: string | null;
  also: { name: string; href: string | null }[];
};

/** The whole seat in one line, for screen readers: "Kathryn Cook, Chair. Term ends May 11, 2027". */
export const seatLine = (p: SeatView) => `${[p.name, p.role, p.title].filter(Boolean).join(", ")}${p.term ? `. ${p.term}` : ""}`;
