"use client";

import Link from "next/link";
import { useState } from "react";

export type PickerBoard = { slug: string; name: string; full: string; count: number; href: string; icon: React.ReactNode };
export type PickerGroup = { key: string; title: string; boards: PickerBoard[] };

/**
 * The board list beside /meetings: a "Find a board" field that filters as you type, the main boards first, and the
 * long tail of small committees folded away until asked for (or until the field or the chosen board needs it).
 * On phones the whole list folds behind a "Board: …" button so the meetings come first.
 */
export function BoardPicker({ groups, current, allHref }: { groups: PickerGroup[]; current?: string; allHref: string }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [showOther, setShowOther] = useState(false);
  const needle = text.trim().toLowerCase();
  const match = (b: PickerBoard) => !needle || b.full.toLowerCase().includes(needle) || b.slug.includes(needle);
  const currentName = groups.flatMap((g) => g.boards).find((b) => b.slug === current)?.name;
  const shown = groups.map((g) => ({ ...g, boards: g.boards.filter(match) })).filter((g) => g.boards.length > 0);

  const row = (b: PickerBoard) => (
    <li key={b.slug}>
      <Link href={b.href} title={b.full} aria-current={current === b.slug ? "page" : undefined}
        className={`flex items-start justify-between gap-2 rounded px-2 py-1 ${current === b.slug ? "bg-stone-200 font-medium" : "hover:bg-stone-100"}`}>
        <span className="flex items-start gap-1.5">{b.icon}<span>{b.name}</span></span>
        <span className="text-xs leading-5 text-stone-400">{b.count}</span>
      </Link>
    </li>
  );

  return (
    <nav aria-label="Filter by board" className="text-sm">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="flex w-full items-center justify-between rounded-lg border border-stone-300 bg-white px-3 py-1.5 lg:hidden">
        <span><span className="text-stone-500">Board:</span> <span className="font-medium">{currentName ?? "All boards"}</span></span>
        <span aria-hidden className={`text-stone-400 transition ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      <div className={`${open ? "mt-2 block" : "hidden"} rounded-lg border border-stone-200 bg-white p-2 lg:block lg:border-0 lg:bg-transparent lg:p-0`}>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Find a board"
          aria-label="Find a board"
          className="mb-2 w-full rounded-md border border-stone-300 bg-white px-2.5 py-1 outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20" />
        <ul className="space-y-0.5">
          <li>
            <Link href={allHref} aria-current={!current ? "page" : undefined}
              className={`block rounded px-2 py-1 ${!current ? "bg-stone-200 font-medium" : "hover:bg-stone-100"}`}>All boards</Link>
          </li>
        </ul>
        {shown.length === 0 && <p className="px-2 py-1 text-stone-500">No board matches “{text}”.</p>}
        {shown.map((g) => {
          const fold = g.key === "other" && !needle && !showOther && !g.boards.some((b) => b.slug === current);
          return (
            <section key={g.key} className="mt-3">
              <h2 className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-stone-500">{g.title}</h2>
              {fold ? (
                <button type="button" onClick={() => setShowOther(true)} className="px-2 py-1 text-[var(--brand)] hover:underline">
                  Show {g.boards.length} more committees
                </button>
              ) : <ul className="space-y-0.5">{g.boards.map(row)}</ul>}
            </section>
          );
        })}
      </div>
    </nav>
  );
}
