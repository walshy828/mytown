"use client";

import Form from "next/form";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type InputHTMLAttributes, type Ref, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/visual";
import { PAGE_KIND, type Suggestion } from "@/lib/page-kinds";

const Glass = ({ className = "" }: { className?: string }) => (
  <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
    <circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" strokeLinecap="round" />
  </svg>
);

/**
 * A whole-site search input with suggestions: pages, boards and topics whose name matches what's typed so far. Arrow
 * keys pick one and Enter opens it; Enter with nothing picked searches as usual. Without JavaScript it is a plain field.
 */
function SuggestInput({ ref, listClass, defaultValue = "", ...input }: Omit<InputHTMLAttributes<HTMLInputElement>, "defaultValue"> & {
  ref?: Ref<HTMLInputElement>; listClass: string; defaultValue?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState(defaultValue);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);   // only typing opens the list, so a results page doesn't start with it open
  const [at, setAt] = useState(-1);
  useEffect(() => {
    if (!open || text.trim().length < 2) { setItems([]); return; }
    const stop = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search/suggest?q=${encodeURIComponent(text)}`, { signal: stop.signal })
        .then((r) => (r.ok ? r.json() : [])).then((r: Suggestion[]) => { setItems(r); setAt(-1); }).catch(() => {});
    }, 150);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [text, open]);
  const shown = open && items.length > 0;
  const close = () => { setOpen(false); setAt(-1); };
  // The header stays on screen when a suggestion opens its page: leave it empty and unfocused for the next search.
  const picked = () => { close(); setText(""); (document.activeElement as HTMLElement | null)?.blur(); };
  return (
    <>
      <input {...input} ref={ref} type="search" name="q" value={text} autoComplete="off" role="combobox" aria-autocomplete="list"
        aria-expanded={shown} aria-controls={`${id}-list`} aria-activedescendant={shown && at >= 0 ? `${id}-${at}` : undefined}
        onChange={(e) => { setText(e.target.value); setOpen(true); setAt(-1); }} onBlur={close}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            if (shown && at >= 0) { e.preventDefault(); router.push(items[at].href); picked(); } else close();
          } else if (shown && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            const n = items.length + 1;   // one stop is the field itself
            setAt(((at + 1 + (e.key === "ArrowDown" ? 1 : -1) + n) % n) - 1);
          } else if (shown && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
        }} />
      {/* preventDefault on mouse down keeps the field focused, so its blur doesn't close the list before the click lands */}
      <ul id={`${id}-list`} role="listbox" aria-label="Suggestions" hidden={!shown} onMouseDown={(e) => e.preventDefault()}
        className={`absolute top-full z-50 mt-1 overflow-hidden rounded-lg border border-stone-200 bg-white py-1 text-left text-sm text-stone-800 shadow-xl ${listClass}`}>
        {items.map((s, i) => (
          <li key={s.href} id={`${id}-${i}`} role="option" aria-selected={i === at}>
            <Link href={s.href} tabIndex={-1} onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) picked(); }} onMouseEnter={() => setAt(i)}
              className={`flex items-center gap-2.5 px-3 py-2 ${i === at ? "bg-stone-100" : ""}`}>
              <Icon name={s.icon} size={16} className="text-[var(--brand)]" />
              <span className="min-w-0 flex-1 truncate">{s.title}</span>
              <span className="shrink-0 text-xs text-stone-500">{PAGE_KIND[s.kind]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The search field on /search (large) and on section pages. Submits to `action` (default /search) as ?q=…, with
 * `hidden` fields carried along (a section's filters, or the topic being searched within). A whole-site search also
 * suggests pages, boards and topics; a section's own search doesn't. `compact` fits a filter row: the magnifier is the button.
 */
export function SearchBox({ defaultValue = "", large = false, compact = false, autoFocus = false, placeholder, action = "/search", hidden, label = "Search" }: {
  defaultValue?: string; large?: boolean; compact?: boolean; autoFocus?: boolean; placeholder?: string; action?: string;
  hidden?: Record<string, string | undefined>; label?: string;
}) {
  const site = action === "/search" && !Object.values(hidden ?? {}).some(Boolean);
  const field = {
    autoFocus, "aria-label": label, placeholder: placeholder ?? "Search pages, topics, meetings and documents",
    className: `w-full rounded-lg border border-stone-300 bg-white text-stone-900 shadow-sm outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 ${large ? "py-2.5 pl-10 pr-24 text-lg" : compact ? "py-1.5 pl-9 pr-2 max-sm:min-h-10 sm:text-sm" : "py-1.5 pl-9 pr-20"}`,
  };
  return (
    <Form action={action} role="search" className="relative">
      {Object.entries(hidden ?? {}).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
      {!compact && <Glass className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 ${large ? "h-5 w-5" : "h-4 w-4"}`} />}
      {site
        ? <SuggestInput key={defaultValue} defaultValue={defaultValue} {...field} listClass="inset-x-0" />
        : <input type="search" name="q" defaultValue={defaultValue} {...field} />}
      {compact ? (
        <button type="submit" aria-label="Search" className="absolute inset-y-0 left-0 flex w-9 items-center justify-center text-stone-500 hover:text-[var(--brand)]">
          <Glass className="h-4 w-4" />
        </button>
      ) : (
        <button type="submit" className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md bg-[var(--brand)] text-sm font-medium text-white hover:opacity-90 ${large ? "px-3 py-1.5" : "px-2.5 py-0.5"}`}>
          Search
        </button>
      )}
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
        <SuggestInput ref={ref} aria-label="Search the site" placeholder="Search" listClass="right-0 w-96"
          className="w-28 rounded-md border border-white/20 bg-white/10 py-1 pl-8 pr-2 text-sm text-white placeholder:text-white/60 outline-none focus:border-white/50 focus:bg-white/15 xl:w-56 xl:pr-7" />
        <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 hidden xl:block -translate-y-1/2 rounded border border-white/25 px-1 text-[10px] text-white/50">/</kbd>
      </Form>
      <Link href="/search" aria-label="Search" className="rounded-md p-1.5 text-white/80 hover:bg-white/10 hover:text-white lg:hidden">
        <Glass className="h-5 w-5" />
      </Link>
    </>
  );
}
