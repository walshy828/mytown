"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PersonCard, PersonToken } from "./person";
import { seatLine, type SeatView } from "@/lib/seats";

/**
 * A row of people with one contact card. A mouse opens the card on hover and can move into it (the email is a link);
 * a tap, click or Enter keeps it open until a tap outside or Esc. The card is in the top layer and kept inside the
 * window, so no clipped box or screen edge cuts it off. Use it through `SeatGrid` / `BoardSeats`; only
 * a client component that already has the `SeatView`s (seat-finder.tsx) uses it directly.
 */
export function SeatPeople({ people, names, size, max }: { people: SeatView[]; names: boolean; size: number; max: number }) {
  const [open, setOpen] = useState<{ i: number; pinned: boolean } | null>(null);
  const root = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shown = people.length > max ? people.slice(0, max - 1) : people;
  const rest = people.slice(shown.length);

  const place = useCallback(() => {
    const el = card.current, at = el?.parentElement?.querySelector("button")?.getBoundingClientRect();
    if (!el || !at) return;
    const gap = 6, edge = 8, w = el.offsetWidth, h = el.offsetHeight;
    const below = at.bottom + gap + h <= window.innerHeight - edge || at.top < h + gap + edge;
    el.style.left = `${Math.max(edge, Math.min(at.left, document.documentElement.clientWidth - w - edge))}px`;
    el.style.top = `${below ? at.bottom + gap : at.top - gap - h}px`;
  }, []);

  useLayoutEffect(() => {
    if (!open || !card.current) return;
    if (!card.current.matches(":popover-open")) card.current.showPopover();
    place();
  }, [open, place]);

  const isOpen = open !== null;
  useEffect(() => {
    if (!isOpen) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (card.current?.contains(document.activeElement)) card.current.parentElement?.querySelector("button")?.focus();
      setOpen(null);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", place, { passive: true, capture: true });
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
    };
  }, [isOpen, place]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const enter = (i: number) => (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen((o) => (o?.pinned || o?.i === i ? o : { i, pinned: false })), open ? 60 : 130);
  };
  const leave = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen((o) => (o?.pinned ? o : null)), 200);
  };
  const click = (i: number) => {
    clearTimeout(timer.current);
    setOpen((o) => (o?.i === i && o.pinned ? null : { i, pinned: true }));
  };

  const item = (i: number, label: string, face: React.ReactNode, body: React.ReactNode, chip: boolean) => (
    <span key={i} className="relative inline-flex" onPointerEnter={enter(i)} onPointerLeave={leave}>
      <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open?.i === i} onClick={() => click(i)}
        className={`relative inline-flex cursor-pointer items-center rounded-full before:absolute before:-inset-x-0.5 before:-inset-y-2 before:content-[''] ${
          chip ? "gap-1.5 border border-stone-200 bg-white py-0.5 pl-0.5 pr-2.5 text-sm text-stone-800 hover:border-[var(--brand)]/50" : "hover:brightness-95"} ${
          open?.i === i ? "ring-2 ring-[var(--brand)]/40" : ""}`}>
        {face}
      </button>
      {open?.i === i && (
        <span ref={card} popover="manual" role="dialog" aria-label={label}
          className="fixed inset-auto m-0 max-h-[60vh] w-80 max-w-[calc(100vw-1rem)] overflow-auto whitespace-normal rounded-xl border border-stone-200 bg-white p-3.5 normal-case tracking-normal shadow-lg">
          {body}
        </span>
      )}
    </span>
  );

  const openSeats = people.filter((p) => p.state === "open").length;
  return (
    <span ref={root} role="group" aria-label={`${people.length} ${people.length === 1 ? "seat" : "seats"}, ${openSeats} open`}
      className={`inline-flex flex-wrap items-center ${names ? "gap-1.5" : "gap-1"}`}>
      {shown.map((p, i) => {
        const chip = names && p.state !== "open";
        return item(i, seatLine(p), <>
          <PersonToken {...p} size={size} />
          {chip && <span><span className="hidden sm:inline">{p.first} </span>{p.last}{p.chair && <span className="text-stone-500">, {p.role?.toLowerCase()}</span>}</span>}
        </>, <PersonCard p={p} />, chip);
      })}
      {rest.length > 0 && item(shown.length, `${rest.length} more seats`,
        <span className="inline-flex items-center justify-center rounded-full border border-stone-300 bg-white px-1.5 text-[11px] font-semibold text-stone-600" style={{ height: size }}>+{rest.length}</span>,
        <span className="block space-y-1.5 text-left text-sm font-normal text-stone-700">
          {rest.filter((p) => p.state !== "open").map((p, i) => (
            <span key={i} className="flex items-center gap-2"><PersonToken {...p} size={22} /><span className="min-w-0">{p.name}{(p.role || p.title) && <span className="block text-xs text-stone-500">{[p.role, p.title].filter(Boolean).join(" · ")}</span>}</span></span>
          ))}
          {rest.some((p) => p.state === "open") && <span className="block text-xs text-stone-500">and {rest.filter((p) => p.state === "open").length} open seats</span>}
        </span>, false)}
    </span>
  );
}
