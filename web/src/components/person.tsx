/** One person on a board: the round monogram, and what we know about them (components/seats.tsx draws whole boards). */
import Link from "next/link";
import { Icon, StatusPill } from "./visual";
import { initials } from "@/lib/visual";
import type { SeatView } from "@/lib/seats";

type Look = Pick<SeatView, "state" | "chair">;

/** Solid = chair, pale = member, grey = there by their job, dashed = open, amber dot = term ending soon or past. */
export function PersonToken({ name, state = "held", chair = false, size = 24 }: { name: string; size?: number } & Partial<Look>) {
  const look = state === "open" ? "border-dashed border-[var(--status-open)] bg-white"
    : chair ? "border-[var(--brand)] bg-[var(--brand)] text-white"
    : state === "ex_officio" ? "border-stone-400 bg-stone-200 text-stone-700"
    : "border-[var(--brand)]/50 bg-[#dfe6ee] text-[var(--brand-ink)]";
  return (
    <span aria-hidden className={`relative inline-flex shrink-0 select-none items-center justify-center rounded-full border font-semibold leading-none ${look}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)) }}>
      {state === "open" ? null : initials(name)}
      {(state === "soon" || state === "past") && (
        <span className="absolute -right-0.5 -top-0.5 rounded-full bg-[var(--status-attention)] ring-[1.5px] ring-white"
          style={{ width: Math.max(7, size * 0.28), height: Math.max(7, size * 0.28) }} />
      )}
    </span>
  );
}

/** Name, seat, term, email and other boards. Spans only: it also sits inside paragraphs. */
export function PersonCard({ p }: { p: SeatView }) {
  const open = p.state === "open";
  const seat = [p.role, p.title].filter(Boolean).join(" · ");
  return (
    <span className="flex items-start gap-3 text-left text-sm font-normal leading-snug text-stone-700">
      <PersonToken {...p} size={38} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-stone-900">{p.name}</span>
        {(seat || !open) && <span className="block text-stone-600">{seat || "Member"}</span>}
        {p.term && (
          <span className="mt-0.5 block text-xs text-stone-500">
            {p.state === "soon" || p.state === "past" ? <StatusPill kind="attention">{p.term}</StatusPill> : p.term}
          </span>
        )}
        {open ? <Link href="/involved" className="mt-1 block text-[var(--brand)] hover:underline">How to apply →</Link>
          : p.email ? (
            <a href={`mailto:${p.email}`} className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--brand)] hover:underline">
              <Icon name="Mail" size={14} /><span className="min-w-0 [overflow-wrap:anywhere]">{p.email}</span>
            </a>
          ) : <span className="mt-1 block text-xs text-stone-500">No town email listed</span>}
        {p.also.length > 0 && (
          <span className="mt-1.5 block text-xs text-stone-500">
            Also on{" "}
            {p.also.map((b, i) => (
              <span key={b.name}>{i > 0 && ", "}{b.href ? <Link href={b.href} className="text-stone-700 underline decoration-stone-300 underline-offset-2 hover:text-[var(--brand)]">{b.name}</Link> : b.name}</span>
            ))}
          </span>
        )}
      </span>
    </span>
  );
}
