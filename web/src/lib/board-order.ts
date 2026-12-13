/**
 * The order boards are listed in on /meetings: the main deciding bodies first in a fixed order a resident would
 * expect, then the other boards and committees by how often they met in the last year.
 */

/** The bodies most residents look for, in this order. Slugs from the town yaml's `boards:`. */
export const MAIN_BOARDS = [
  "select-board",
  "school-committee",
  "advisory",
  "regional-school-committee",
  "town-meeting",
  "cipc",
  "combined-school-committees",
  "planning-board",
] as const;

export type OrderedBoard = { slug: string; name: string; priority: number; meetings: number; recent: number; last_meeting: string | null };

export type BoardGroup<B> = { key: "main" | "regular" | "other"; title: string; boards: B[] };

/** Boards split into Main / Boards and committees / Other committees, each in display order. */
export function groupBoards<B extends OrderedBoard>(boards: B[]): BoardGroup<B>[] {
  const main = MAIN_BOARDS.map((s) => boards.find((b) => b.slug === s)).filter((b): b is B => !!b);
  const rest = boards.filter((b) => !(MAIN_BOARDS as readonly string[]).includes(b.slug));
  const byActivity = (a: B, b: B) => b.recent - a.recent || (b.last_meeting ?? "").localeCompare(a.last_meeting ?? "") || a.name.localeCompare(b.name);
  return [
    { key: "main" as const, title: "Main boards", boards: main },
    { key: "regular" as const, title: "Boards and committees", boards: rest.filter((b) => b.priority <= 2).sort(byActivity) },
    { key: "other" as const, title: "Other committees", boards: rest.filter((b) => b.priority > 2).sort(byActivity) },
  ].filter((g) => g.boards.length > 0);
}

/** Board order as one list (for the by-board view). */
export function orderBoards<B extends OrderedBoard>(boards: B[]): B[] {
  return groupBoards(boards).flatMap((g) => g.boards);
}

/** A shorter name for tight lists: "Southborough School Committee" reads as "School Committee" in a Southborough site. */
export function shortBoardName(name: string): string {
  return name.replace(/^Southborough\s+/, "").replace(/^Northborough-Southborough\s+/, "Regional ").replace(/^Regional Regional/, "Regional");
}
