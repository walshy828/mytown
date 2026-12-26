"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { PersonCard } from "@/components/person";
import { SeatPeople } from "@/components/seat-people";
import { BodyIcon, Icon } from "@/components/visual";
import type { SeatView } from "@/lib/seats";

export type FinderBoard = {
  name: string; anchor: string; href: string | null; slug: string | null;
  /** A key board: its own full-width row with the members' names written out. */ key: boolean;
  /** Its other names ("ZBA", "ConCom"), for the search box. */ names: string[];
  /** Everyone on it, in seat order (`seatView`). */ people: SeatView[];
};
export type FinderGroup = { title: string; note: string; boards: FinderBoard[] };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\p{M}'’]/gu, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
/** Every word typed starts a word of the text, so "smith planning" finds a Smith on the Planning Board. */
const has = (text: string, words: string[]) => { const t = ` ${norm(text)}`; return words.every((w) => t.includes(` ${w}`)); };
const ending = (p: SeatView) => p.state === "soon" || p.state === "past";

/**
 * /who-serves: every board's seats, narrowed as you type. A person's name leaves the boards they sit on, with their card
 * (seat, term, email) written out; a board's name leaves that board with everyone on it. The search stays in the address
 * (?q=, ?show=ending).
 */
export function SeatFinder({ groups, children }: { groups: FinderGroup[]; /** The key to the circles, over the full list. */ children?: React.ReactNode }) {
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");   // ahead of the address, so typing never waits for it
  const soon = sp.get("show") === "ending";
  const go = (text: string, on: boolean) => {
    const n = new URLSearchParams([...(text ? [["q", text]] : []), ...(on ? [["show", "ending"]] : [])]);
    setQ(text);
    window.history.replaceState(null, "", n.size ? `/who-serves?${n}` : "/who-serves");
  };
  const words = norm(q).split(" ").filter(Boolean), chosen = words.length > 0 || soon;
  const nEnding = groups.flatMap((g) => g.boards).flatMap((b) => b.people).filter(ending).length;

  // While searching, each board carries the people to write out: null = the board itself was named, so show its whole row.
  const shown = groups.map((g) => ({
    ...g,
    boards: g.boards.flatMap((b): { b: FinderBoard; cards: SeatView[] | null }[] => {
      if (!chosen) return [{ b, cards: null }];
      const called = [b.name, ...b.names];
      const named = words.length > 0 && called.some((n) => has(n, words));
      if (named && !soon) return [{ b, cards: null }];
      const cards = b.people.filter((p) => p.state !== "open" && (!soon || ending(p)) && (named || has([p.name, ...called].join(" "), words)));
      return cards.length ? [{ b, cards }] : [];
    }),
  })).filter((g) => g.boards.length);
  const rows = shown.flatMap((g) => g.boards);
  // A person's other boards, less the ones their card is already under.
  const under = new Set(rows.flatMap((r) => (r.cards ?? []).map((p) => `${r.b.name}|${p.name}`)));
  const card = (p: SeatView) => ({ ...p, also: p.also.filter((a) => !under.has(`${a.name}|${p.name}`)) });
  const people = new Set(rows.flatMap((r) => r.cards ?? []).map((p) => norm(p.name))).size;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2" role="search">
        <div className="relative w-full sm:w-80">
          <Icon name="Search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input type="search" value={q} onChange={(e) => go(e.target.value, soon)} aria-label="Find a person or a board" placeholder="Find a person or a board" autoComplete="off"
            className="w-full rounded-lg border border-stone-300 bg-white py-1.5 pl-9 pr-2 text-stone-900 shadow-sm outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 max-sm:min-h-10 sm:text-sm" />
        </div>
        <button type="button" aria-pressed={soon} onClick={() => go(q, !soon)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm max-sm:min-h-10 ${soon ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`}>
          Term ending or past<span className={`tabular-nums ${soon ? "text-white/75" : "text-stone-500"}`}>{nEnding}</span>
        </button>
        <p role="status" className="text-sm text-stone-600">
          {!chosen ? "" : !rows.length ? "No person or board on the Town Clerk's list matches."
            : `${people ? `${count(people, "person", "people")} on ` : ""}${count(rows.length, "board", "boards")}`}
        </p>
        {chosen && <button type="button" onClick={() => go("", false)} className="py-1 text-sm text-[var(--brand)] hover:underline">Show every board</button>}
      </div>
      {!chosen && children && <div className="mt-3">{children}</div>}
      <div className="mt-4 space-y-6">
        {shown.map((g) => (
          <div key={g.title}>
            <h3 className="flex flex-wrap items-baseline gap-x-2 border-b border-stone-200 pb-1 text-sm font-semibold text-stone-900">{g.title}<span className="font-normal tabular-nums text-stone-500">{g.boards.length}</span><span className="font-normal text-stone-500">{g.note}</span></h3>
            <ul className="grid gap-x-10 md:grid-cols-2 [&>*]:min-w-0">
              {g.boards.map(({ b, cards }) => {
                const wide = b.key || chosen;
                return (
                  <li key={b.name} id={b.anchor} className={`grid scroll-mt-28 gap-x-3 gap-y-1.5 border-b border-stone-100 py-2 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] ${wide ? "md:col-span-2" : ""} ${cards ? "" : "items-center"}`}>
                    <BoardName b={b} whole={wide} />
                    {cards ? (
                      <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                        {cards.map((p, i) => <li key={i} className="min-w-0"><PersonCard p={card(p)} /></li>)}
                      </ul>
                    ) : <SeatPeople people={b.people} names={wide} size={24} max={wide && b.people.length <= 12 ? 12 : 10} />}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function BoardName({ b, whole }: { b: FinderBoard; /** Room for a second line: don't cut the name. */ whole: boolean }) {
  const name = <><BodyIcon slug={b.slug} name={b.name} size={15} /><span className={whole ? "leading-snug" : "truncate"} title={b.name}>{b.name}</span></>;
  return b.href ? <Link href={b.href} className="flex min-w-0 items-center gap-2 self-start py-0.5 text-sm font-medium text-stone-800 hover:text-[var(--brand)] hover:underline">{name}</Link>
    : <span className="flex min-w-0 items-center gap-2 self-start py-0.5 text-sm text-stone-800">{name}</span>;
}
