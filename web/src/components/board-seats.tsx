import { SeatGrid } from "./seats";
import { BodyName, Icon } from "./visual";
import { getRoster } from "@/lib/roster";

const norm = (s: string) => s.toLowerCase().replace(/\b(the|town of southborough|southborough)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The seat grid for a board, wherever the board is named (docs/ui-review-2026-12.md §4). Looks the board up in the
 * Town Clerk's roster by slug, then by name; shows nothing for a board the roster doesn't list (or one with a long
 * list of members, where squares stop helping). The words ("5 seats, 1 open") sit beside the squares.
 */
export async function BoardSeats({ slug, name, size = 14, words = true, align, className = "" }: {
  slug?: string | null; name?: string | null; size?: number; words?: boolean; align?: "left" | "right" | "center"; className?: string;
}) {
  const roster = await getRoster();
  if (!roster) return null;
  const n = name ? norm(name) : "";
  const board = roster.boards.find((b) => !!slug && b.board_slug === slug) ?? (n ? roster.boards.find((b) => norm(b.name) === n) : undefined);
  if (!board || board.seats.length < 2 || board.seats.length > 24) return null;
  const open = board.seats.filter((s) => s.vacant).length;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return (
    <span className={`inline-flex items-center gap-2 align-middle ${className}`}>
      <SeatGrid seats={board.seats} today={today} size={size} align={align} />
      {words && <span className="text-xs text-stone-500">{board.seats.length} seats{open ? `, ${open} open` : ""}</span>}
    </span>
  );
}

/** "Who decides": the chain of bodies with each one's seat grid under its name (bodies the roster doesn't list show the name only). */
export function DeciderSeats({ names, size = 12, className = "" }: { names: string[]; size?: number; className?: string }) {
  return (
    <ol className={`space-y-1.5 ${className}`}>
      {names.map((n, i) => (
        <li key={n + i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {i > 0 && <Icon name="ArrowRight" size={12} className="text-stone-400" />}
          <BodyName name={n} />
          <BoardSeats name={n} size={size} words={false} align="right" />
        </li>
      ))}
    </ol>
  );
}
