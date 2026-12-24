"use client";
import Link from "next/link";
import { useState } from "react";
import { fmtDate } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";

type Post = { board: string; slug: string | null; href: string | null; elected: boolean; role: string; term_end: string | null };
export type FinderPerson = { name: string; posts: Post[] };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, " ").trim();
const SHOWN = 8;

/** Everyone on the Town Clerk's list, by name as you type, or by what stands out: several seats, a term ending. */
export function PeopleFinder({ people, today, soonDays }: { people: FinderPerson[]; today: string; soonDays: number }) {
  const [q, setQ] = useState(""), [show, setShow] = useState<"many" | "ending">("many"), [all, setAll] = useState(false);
  const limit = new Date(Date.parse(today) + soonDays * 86_400_000).toISOString().slice(0, 10);
  const ends = (x: Post) => !!x.term_end && x.term_end <= limit;
  const words = norm(q).split(" ").filter(Boolean);
  const many = people.filter((p) => p.posts.length > 1).sort((a, b) => b.posts.length - a.posts.length);
  const ending = people.filter((p) => p.posts.some(ends));
  // Any typed word may be part of a name or a board, so "smith planning" works too.
  const list = words.length ? people.filter((p) => { const t = ` ${norm([p.name, ...p.posts.map((x) => x.board)].join(" "))}`; return words.every((w) => t.includes(` ${w}`)); })
    : show === "many" ? many : ending;
  const cut = all ? list : list.slice(0, SHOWN);
  const chip = (key: "many" | "ending", label: string, n: number) => {
    const on = !words.length && show === key;
    return (
      <button type="button" aria-pressed={on} onClick={() => { setShow(key); setQ(""); setAll(false); }}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm max-sm:min-h-10 ${on ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`}>
        {label}<span className={`tabular-nums ${on ? "text-white/75" : "text-stone-500"}`}>{n}</span>
      </button>
    );
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2" role="search">
        <div className="relative w-full sm:w-72">
          <Icon name="Search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setAll(false); }} aria-label="Find a person by name" placeholder="Name of a member" autoComplete="off"
            className="w-full rounded-lg border border-stone-300 bg-white py-1.5 pl-9 pr-2 text-stone-900 shadow-sm outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 max-sm:min-h-10 sm:text-sm" />
        </div>
        {chip("many", "On 2 or more boards", many.length)}
        {chip("ending", "Term ending or past", ending.length)}
      </div>
      <p role="status" className="sr-only">{words.length ? `${list.length} people found` : ""}</p>
      {list.length === 0 ? <p className="mt-3 text-sm text-stone-600">No one by that name is on the Town Clerk&apos;s list.</p> : (
        <ul className="mt-2 grid gap-x-10 md:grid-cols-2">
          {cut.map((p) => (
            <li key={p.name} className="min-w-0 border-b border-stone-100 py-2">
              <p className="text-sm font-semibold text-stone-900">{p.name}</p>
              <ul className="mt-0.5 space-y-0.5 text-sm text-stone-700">
                {p.posts.map((x, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-x-2">
                    <BodyIcon slug={x.slug} name={x.board} size={14} />
                    {x.href ? <Link href={`${x.href}#members`} className="hover:text-[var(--brand)] hover:underline">{x.board}</Link> : x.board}
                    {(x.role || x.elected) && <span className="text-xs text-stone-500">{[x.role, x.elected && "elected"].filter(Boolean).join(", ")}</span>}
                    {x.term_end && (ends(x) ? <StatusPill kind="attention">{x.term_end < today ? "Term ended" : "Term ends"} {fmtDate(x.term_end, { month: "short", day: "numeric", year: "numeric" })}</StatusPill>
                      : <span className="text-xs text-stone-500">to {fmtDate(x.term_end, { month: "short", year: "numeric" })}</span>)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {list.length > SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 py-1 text-sm font-medium text-[var(--brand)] hover:underline">{all ? "Show fewer" : `Show ${list.length - SHOWN} more`}</button>
      )}
    </div>
  );
}
