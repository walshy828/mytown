import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";

export type Seat = {
  last_name: string | null; first_name: string | null; role: string | null; title: string | null;
  term_end: string | null; indefinite: boolean; vacant: boolean;
  /** The town or school address the Clerk's list prints; a personal or mistyped one is left out (`TOWN_EMAIL`). */
  email: string | null;
  /** The other boards on the list this person sits on (matched by name). */
  also: string[];
};
export type BoardRoster = { name: string; elected: boolean; seats: Seat[]; board_slug: string | null };
export type Roster = { as_of: string | null; boards: BoardRoster[]; total_seats: number; total_vacant: number };

/** Addresses we show: the town's and the schools'. The list also prints a few personal ones, which stay off the site. */
const TOWN_EMAIL = /@(southboroughma\.(gov|com)|nsboro\.k12\.ma\.us)$/i;

/**
 * Who serves on every board and committee, from the Town Clerk's "Board and Committee Members" list
 * (worker adapter `roster_pdf`, latest snapshot). Null until the first collection.
 */
export const getRoster = cache(async (): Promise<Roster | null> => {
  try {
    const snap = await q<{ id: number; as_of: string | null; total_seats: number; total_vacant: number }>(
      `SELECT id, to_char(as_of,'YYYY-MM-DD') AS as_of, total_seats, total_vacant FROM roster_snapshots
        WHERE town_slug=$1 ORDER BY as_of DESC NULLS LAST, captured_at DESC LIMIT 1`, [TOWN]);
    if (!snap[0]) return null;
    const rows = await q<Omit<Seat, "also"> & { board_name: string; elected: boolean; slug: string | null }>(
      `SELECT e.board_name, e.elected, b.slug, e.last_name, e.first_name, e.role, e.title,
              to_char(e.term_end,'YYYY-MM-DD') AS term_end, e.indefinite, e.vacant, e.email
         FROM roster_entries e LEFT JOIN boards b ON b.id = e.board_id
        WHERE e.snapshot_id=$1 ORDER BY e.position`, [snap[0].id]);
    const key = (r: { first_name: string | null; last_name: string | null }) => `${r.first_name} ${r.last_name}`.toLowerCase();
    const boardsOf = new Map<string, Set<string>>();
    for (const r of rows) if (!r.vacant && r.last_name) boardsOf.set(key(r), (boardsOf.get(key(r)) ?? new Set()).add(r.board_name));
    const boards = new Map<string, BoardRoster>();
    for (const r of rows) {
      const b = boards.get(r.board_name) ?? { name: r.board_name, elected: r.elected, seats: [], board_slug: r.slug };
      b.seats.push({
        last_name: r.last_name, first_name: r.first_name, role: r.role, title: r.title, term_end: r.term_end,
        indefinite: r.indefinite, vacant: r.vacant, email: r.email && TOWN_EMAIL.test(r.email) ? r.email : null,
        also: r.vacant ? [] : [...(boardsOf.get(key(r)) ?? [])].filter((x) => x !== r.board_name),
      });
      boards.set(r.board_name, b);
    }
    return { ...snap[0], boards: [...boards.values()] };
  } catch { return null; /* table not migrated yet */ }
});

export const seatName = (s: Seat) => [s.first_name, s.last_name].filter(Boolean).join(" ");
