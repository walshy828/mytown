/** Numbers about who serves, worked out from the roster (pure: no database, so it is easy to test). */
import type { BoardRoster, Seat } from "./roster";

export type Post = { board: string; board_slug: string | null; elected: boolean; role: string | null; title: string | null;
                     term_end: string | null; indefinite: boolean };
export type Person = { name: string; posts: Post[] };

export type RosterStats = {
  people: number;
  filledSeats: number; openSeats: number;
  electedSeats: number; appointedSeats: number;
  /** Seats whose term ends within `soonDays` (not yet past), split by how they got the seat. */
  endingSoon: { elected: number; appointed: number };
  /** Terms already past but still listed. */
  pastTerm: number;
  all: Person[];                // everyone, by surname
  multi: Person[];              // people with 2+ seats, most first
  mostPosts: { n: number; names: string[] };
  /** How many people hold 1, 2, 3... seats. */
  spread: { seats: number; people: number }[];
};

const nameOf = (s: Seat) => [s.first_name, s.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
const surname = (n: string) => n.replace(/,?\s+(II|III|IV|Jr\.?|Sr\.?)$/i, "").split(" ").at(-1) ?? n;
const keyOf = (n: string) => n.toLowerCase().replace(/[^a-z]+/g, " ").trim();

export function rosterStats(boards: BoardRoster[], today: string, soonDays = 183): RosterStats {
  const byPerson = new Map<string, Person>();
  let filled = 0, open = 0, elected = 0, appointed = 0, past = 0;
  const soon = { elected: 0, appointed: 0 };
  const limit = new Date(new Date(today).getTime() + soonDays * 86_400_000).toISOString().slice(0, 10);
  for (const b of boards) {
    for (const s of b.seats) {
      if (s.vacant) { open++; continue; }
      filled++;
      b.elected ? elected++ : appointed++;
      if (!s.indefinite && s.term_end) {
        if (s.term_end < today) past++;
        else if (s.term_end <= limit) soon[b.elected ? "elected" : "appointed"]++;
      }
      const name = nameOf(s);
      if (!name) continue;
      const p = byPerson.get(keyOf(name)) ?? { name, posts: [] };
      p.posts.push({ board: b.name, board_slug: b.board_slug, elected: b.elected, role: s.role, title: s.title,
                     term_end: s.term_end, indefinite: s.indefinite });
      byPerson.set(keyOf(name), p);
    }
  }
  const all = [...byPerson.values()];
  const multi = all.filter((p) => p.posts.length > 1)
    .sort((a, b) => b.posts.length - a.posts.length || a.name.localeCompare(b.name));
  const top = multi[0]?.posts.length ?? 1;
  const counts = new Map<number, number>();
  for (const p of all) counts.set(p.posts.length, (counts.get(p.posts.length) ?? 0) + 1);
  return {
    people: all.length, filledSeats: filled, openSeats: open, electedSeats: elected, appointedSeats: appointed,
    endingSoon: soon, pastTerm: past, multi,
    all: [...all].sort((a, b) => surname(a.name).localeCompare(surname(b.name)) || a.name.localeCompare(b.name)),
    mostPosts: { n: top, names: multi.filter((p) => p.posts.length === top).map((p) => p.name) },
    spread: [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([seats, people]) => ({ seats, people })),
  };
}
