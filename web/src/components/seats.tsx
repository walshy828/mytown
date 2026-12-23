/**
 * Who sits on a board, drawn the same way everywhere (docs/visual-language.md §4.2): one round monogram per seat, the
 * chair solid and first, open seats dashed and last. `names` writes the name beside each one where there is room.
 * Each opens the person's card: seat, term, town email, other boards. Data: `getRoster` (lib/roster.ts).
 * A page that only knows a board's slug or name uses `BoardSeats` (board-seats.tsx).
 */
import { PersonCard, PersonToken } from "./person";
import { SeatPeople } from "./seat-people";
import { fmtDate } from "./ui";
import { boardPageForRoster } from "@/lib/boards";
import { seatName, type Seat } from "@/lib/roster";
import { isChair, orderSeats, seatState, TERM_SOON_DAYS, type SeatView } from "@/lib/seats";

const longDate = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

export function seatView(s: Seat, today: string): SeatView {
  const state = seatState(s, today);
  const term = state === "open" ? "" : state === "ex_officio" ? "Ex officio, no set term" : !s.term_end ? "No term listed"
    : state === "past" ? `Term ended ${longDate(s.term_end)}, still listed` : `Term ends ${longDate(s.term_end)}`;
  return {
    state, term, chair: !s.vacant && isChair(s.role), role: s.role, title: s.title,
    name: s.vacant ? "Open seat" : seatName(s) || "Member", first: s.first_name ?? "", last: s.last_name ?? "",
    email: s.email, also: s.also.map((name) => ({ name, href: boardPageForRoster(name) })),
  };
}

/** Every seat on a board. `max`: past this many, the rest fold into a "+N" that lists them. */
export function SeatGrid({ seats, today, size = 24, names = false, max = 12 }: {
  seats: Seat[]; today: string; size?: number; names?: boolean; max?: number;
}) {
  return <SeatPeople people={orderSeats(seats).map((s) => seatView(s, today))} names={names && seats.length <= max} size={size} max={max} />;
}

/** The same card, laid out on the page: a board's full member list. */
export function MemberCards({ seats, today }: { seats: Seat[]; today: string }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {orderSeats(seats).map((s, i) => (
        <li key={i} className={`rounded-xl border bg-white px-4 py-3 ${s.vacant ? "border-dashed border-[var(--status-open)]" : "border-stone-200"}`}>
          <PersonCard p={seatView(s, today)} />
        </li>
      ))}
    </ul>
  );
}

/** The key for the monograms. */
export function SeatLegend({ className = "" }: { className?: string }) {
  const items: [React.ReactNode, string][] = [
    [<PersonToken key="c" name="A B" chair size={20} />, "Chair"],
    [<PersonToken key="m" name="A B" size={20} />, "Member"],
    [<PersonToken key="x" name="A B" state="ex_officio" size={20} />, "Ex officio (there by their job)"],
    [<PersonToken key="o" name="" state="open" size={20} />, "Open seat"],
    [<PersonToken key="s" name="A B" state="soon" size={20} />, `Term ends within ${Math.round(TERM_SOON_DAYS / 30)} months, or has passed`],
  ];
  return (
    <ul className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-stone-600 ${className}`} aria-label="Key">
      {items.map(([t, l]) => <li key={l} className="inline-flex items-center gap-1.5">{t}{l}</li>)}
    </ul>
  );
}
