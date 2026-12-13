"use client";

import Form from "next/form";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const Glass = ({ className = "" }: { className?: string }) => (
  <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
    <circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" strokeLinecap="round" />
  </svg>
);

/**
 * The search field on /search (large) and on section pages. Submits to `action` (default /search) as ?q=…, with
 * `hidden` fields carried along (a section's filters, or the topic being searched within).
 */
export function SearchBox({ defaultValue = "", large = false, autoFocus = false, placeholder, action = "/search", hidden, label = "Search" }: {
  defaultValue?: string; large?: boolean; autoFocus?: boolean; placeholder?: string; action?: string;
  hidden?: Record<string, string | undefined>; label?: string;
}) {
  return (
    <Form action={action} role="search" className="relative">
      {Object.entries(hidden ?? {}).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
      <Glass className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 ${large ? "h-5 w-5" : "h-4 w-4"}`} />
      <input type="search" name="q" defaultValue={defaultValue} autoFocus={autoFocus} aria-label={label}
        placeholder={placeholder ?? "Search topics, meetings and documents"}
        className={`w-full rounded-lg border border-stone-300 bg-white text-stone-900 shadow-sm outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 ${large ? "py-2.5 pl-10 pr-24 text-lg" : "py-1.5 pl-9 pr-20"}`} />
      <button type="submit" className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md bg-[var(--brand)] text-sm font-medium text-white hover:opacity-90 ${large ? "px-3 py-1.5" : "px-2.5 py-0.5"}`}>
        Search
      </button>
    </Form>
  );
}

/**
 * The header's search: a field on wide screens, an icon link to /search on phones and tablets (the menu also has a
 * search box). "/" focuses the field. On /search itself the page's own box takes over, so this is hidden.
 */
export function HeaderSearch() {
  const path = usePathname();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (!ref.current || ref.current.offsetParent === null) return;
      e.preventDefault();
      ref.current.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  if (path?.startsWith("/search")) return null;
  return (
    <>
      <Form action="/search" role="search" className="relative hidden lg:block">
        <Glass className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
        <input ref={ref} type="search" name="q" aria-label="Search the site" placeholder="Search"
          className="w-28 rounded-md border border-white/20 bg-white/10 py-1 pl-8 pr-2 text-sm text-white placeholder:text-white/60 outline-none focus:border-white/50 focus:bg-white/15 xl:w-56 xl:pr-7" />
        <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 hidden xl:block -translate-y-1/2 rounded border border-white/25 px-1 text-[10px] text-white/50">/</kbd>
      </Form>
      <Link href="/search" aria-label="Search" className="rounded-md p-1.5 text-white/80 hover:bg-white/10 hover:text-white lg:hidden">
        <Glass className="h-5 w-5" />
      </Link>
    </>
  );
}
