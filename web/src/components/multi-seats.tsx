import Link from "next/link";
import { More } from "@/components/more";
import { fmtDate } from "@/components/ui";
import { BodyIcon, StatusPill } from "@/components/visual";
import { boardPageForRoster } from "@/lib/boards";
import type { Person } from "@/lib/roster-stats";
import { seatState } from "@/lib/seats";

const SHOWN = 8;

/** People who hold a seat on more than one board, most seats first, each with every seat and when it ends. */
export function MultiSeats({ people, today }: { people: Person[]; today: string }) {
  const list = (some: Person[]) => <ul className="grid gap-x-10 md:grid-cols-2">{some.map((p) => <OnePerson key={p.name} p={p} today={today} />)}</ul>;
  return <>{list(people.slice(0, SHOWN))}<More count={people.length - SHOWN} noun="people">{list(people.slice(SHOWN))}</More></>;
}

function OnePerson({ p, today }: { p: Person; today: string }) {
  return (
    <li className="min-w-0 border-b border-stone-100 py-2">
      <p className="text-sm font-semibold text-stone-900">{p.name}</p>
      <ul className="mt-0.5 space-y-0.5 text-sm text-stone-700">
        {p.posts.map((x, i) => {
          const href = boardPageForRoster(x.board), state = seatState({ ...x, vacant: false }, today);
          return (
            <li key={i} className="flex flex-wrap items-center gap-x-2">
              <BodyIcon slug={x.board_slug} name={x.board} size={14} />
              {href ? <Link href={`${href}#members`} className="hover:text-[var(--brand)] hover:underline">{x.board}</Link> : x.board}
              {(x.role || x.title || x.elected) && <span className="text-xs text-stone-500">{[x.role, x.title, x.elected && "elected"].filter(Boolean).join(", ")}</span>}
              {!x.indefinite && x.term_end && (state === "soon" || state === "past"
                ? <StatusPill kind="attention">{state === "past" ? "Term ended" : "Term ends"} {fmtDate(x.term_end, { month: "short", day: "numeric", year: "numeric" })}</StatusPill>
                : <span className="text-xs text-stone-500">to {fmtDate(x.term_end, { month: "short", year: "numeric" })}</span>)}
            </li>
          );
        })}
      </ul>
    </li>
  );
}
