"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Help } from "@/components/help";

// The logo goes home, so Home isn't repeated in the desktop bar; the phone menu lists it.
// The main questions get the top bar (docs/headlines-and-navigation-design.md): the big issues (Topics), what happened
// (Headlines), what's coming (Calendar) and Schools. Everything else sits in Reference.
const LINKS = [
  { href: "/topics", label: "Topics", note: "Everything the town is working on, ranked" },
  { href: "/headlines", label: "Headlines", note: "What happened at every board's meetings, newest first", also: ["/meetings/"] },
  { href: "/calendar", label: "Calendar", note: "Meetings, decisions and deadlines coming up", also: ["/decisions"] },
  { href: "/schools", label: "Schools", note: "Students, staff, the school budget and plans" },
];

const REFERENCE_GROUPS = [
  { heading: "Money and plans", items: [
    { href: "/budget", label: "Money", note: "The budget, your tax bill and what's driving costs" },
    { href: "/capital", label: "Capital plan", note: "What the town bought and put off, year by year" },
    { href: "/about", label: "Town by the numbers", note: "Spending, taxes, savings, schools and people, year by year" },
    { href: "/assets", label: "Town assets", note: "Vehicles, equipment, buildings and land, and what's missing" },
    { href: "/goals", label: "Select Board goals", note: "The FY27 plan and progress" },
  ] },
  { heading: "Government", items: [
    { href: "/government", label: "Boards and who's who", note: "How the town is run and who decides what" },
    { href: "/boards", label: "Boards and committees", note: "Every board: its charge, members, meetings and what it has done" },
    { href: "/who-serves", label: "Who serves", note: "Board members, term ends and open seats" },
    { href: "/involved", label: "Get involved", note: "Open seats, public comment and ways to help" },
    { href: "/learn", label: "Learn the terms", note: "Levy, free cash, 40B and more" },
  ] },
  { heading: "Records", items: [
    { href: "/meetings", label: "Meeting archive", note: "Every meeting with its agenda, packet, minutes and video" },
    { href: "/documents", label: "Documents", note: "Everything the town has posted" },
    { href: "/police", label: "Police activity", note: "Calls, stops and arrests from the daily logs, on a map" },
    { href: "/development", label: "Development projects", note: "Housing and building proposals before the land-use boards" },
    { href: "/search", label: "Search everything", note: "Meetings, documents and topics" },
  ] },
];
const REFERENCE_PATHS = REFERENCE_GROUPS.flatMap((g) => g.items.map((i) => i.href));

const isActive = (path: string | null, l: { href: string; also?: string[] }) =>
  path !== null && (l.href === "/" ? path === "/" : [l.href, ...(l.also ?? [])].some((h) => path.startsWith(h)));

export function NavLinks() {
  return <NavLinksView path={usePathname()} />;
}

/** Also used as the Suspense fallback (no active highlight) while the pathname streams in. */
export function NavLinksView({ path }: { path: string | null }) {
  return (
    <div className="flex items-center gap-0.5 text-[14px] xl:text-[15px]">
      {LINKS.map((l) => {
        const active = isActive(path, l);
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}
            className={`relative whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors xl:px-3 ${active ? "bg-white/15 text-white" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
            {l.label}
            {active && <span aria-hidden className="absolute inset-x-2.5 -bottom-[5px] xl:inset-x-3 h-0.5 rounded bg-[var(--accent)]" />}
          </Link>
        );
      })}
      <Reference path={path} />
    </div>
  );
}

function Reference({ path }: { path: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  // A top-bar section wins: a meeting page (/meetings/123) lights Headlines, not the archive in here.
  const active = path !== null && !LINKS.some((l) => isActive(path, l)) && REFERENCE_PATHS.some((h) => path.startsWith(h));
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className={`whitespace-nowrap rounded-md px-2.5 py-1.5 xl:px-3 ${active ? "bg-white/15 text-white" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
        Reference <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div className="fixed left-1/2 top-14 z-30 grid w-[min(46rem,calc(100vw-2rem))] -translate-x-1/2 grid-cols-3 divide-x divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 text-stone-800 shadow-xl">
          {REFERENCE_GROUPS.map((g) => (
            <div key={g.heading} className="py-1">
              <p className="px-4 pb-0.5 pt-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{g.heading}</p>
              {g.items.map((l) => (
                <Link key={l.href} href={l.href} className="block px-4 py-2 hover:bg-stone-50">
                  <span className="block font-medium">{l.label}</span>
                  <span className="block text-xs text-stone-500">{l.note}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const readView = () => (typeof document !== "undefined" && /(?:^|; )view=(research|deep)/.test(document.cookie) ? "research" : "simple");

/**
 * Simple / Research. Lives in the header so it is on every page; stored in a cookie so the server renders the
 * chosen depth. Simple: plain language, the so-what, what happens next. Research: scores, timelines, every source.
 */
export function ViewSwitch({ tone = "dark", compact = false }: { tone?: "dark" | "light"; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [view, setView] = useState<"simple" | "research" | null>(null);
  useEffect(() => setView(readView()), []);
  const set = (v: "simple" | "research") => {
    document.cookie = `view=${v}; path=/; max-age=31536000; samesite=lax`;
    setView(v);
    start(() => router.refresh());
  };
  const dark = tone === "dark";
  return (
    <div role="group" aria-label="How much detail"
      className={`inline-flex items-center rounded-full p-0.5 ${compact ? "text-xs" : "text-sm"} ${dark ? "bg-white/10 ring-1 ring-white/20" : "bg-stone-100 ring-1 ring-stone-200"} ${pending ? "opacity-60" : ""}`}>
      {(["simple", "research"] as const).map((v) => {
        const on = view === v;
        return (
          <button key={v} type="button" onClick={() => set(v)} aria-pressed={on}
            title={v === "simple" ? "The main points in plain language" : "Scores, timelines, sources and every detail"}
            className={`rounded-full ${compact ? "px-2.5 py-1" : "px-3 py-1"} transition-colors ${on
              ? dark ? "bg-[var(--accent)] font-medium text-[var(--brand)]" : "bg-[var(--brand)] font-medium text-white"
              : dark ? "text-white/80 hover:text-white" : "text-stone-600 hover:text-stone-900"}`}>
            {v === "simple" ? "Simple" : "Research"}
          </button>
        );
      })}
    </div>
  );
}

/** As reported / adjusted for inflation. Also a cookie, so it follows the reader. */
export function DollarsToggle({ dollars }: { dollars: "nominal" | "real" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (v: "nominal" | "real") => {
    document.cookie = `dollars=${v}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  return (
    <div className="inline-flex items-center gap-1">
      <div role="group" aria-label="Dollar amounts" className={`inline-flex rounded-md border border-stone-300 bg-white p-0.5 text-sm ${pending ? "opacity-60" : ""}`}>
        {(["nominal", "real"] as const).map((v) => (
          <button key={v} type="button" onClick={() => set(v)} aria-pressed={dollars === v}
            className={`rounded px-3 py-1 ${dollars === v ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>
            {v === "nominal" ? "As reported" : "Inflation-adjusted"}
          </button>
        ))}
      </div>
      <Help align="right" label="What does inflation-adjusted mean?">
        <strong className="block text-stone-900">Inflation-adjusted dollars</strong>
        Prices rise over time, so a dollar in 2010 bought more than a dollar today. This option restates every past amount in today&apos;s dollars,
        so a line that still climbs is growing faster than prices; a flat or falling line is getting cheaper in real terms. The dashed gray line shows the amount as originally reported.
      </Help>
    </div>
  );
}

/**
 * Phones and tablets: a Menu button that opens a card under the header with search, the sections (with a line
 * on what each is for), the reference pages and the Simple / Research switch. Closes on navigation, Escape or a tap outside.
 */
export function MobileMenu({ search }: { search: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();   // the panel, not the search field: focusing a field would open the phone keyboard
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [open]);
  const home = { href: "/", label: "Home", note: "This week's Southborough Five" };
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-white/90 ring-1 ring-white/25 hover:bg-white/10">
        <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          {open ? <path d="M5 5l10 10M15 5 5 15" /> : <path d="M3 6h14M3 10h14M3 14h14" />}
        </svg>
        {open ? "Close" : "Menu"}
      </button>
      {open && (
        <div className="fixed inset-x-0 bottom-0 top-14 z-40">
          <button type="button" aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)}
            className="absolute inset-0 bg-stone-900/40" />
          <div id="site-menu" ref={panel} role="dialog" aria-modal="true" aria-label="Site menu" tabIndex={-1}
            className="relative outline-none mx-auto max-h-full max-w-xl overflow-y-auto rounded-b-2xl bg-[var(--paper,#faf8f5)] px-4 pb-6 pt-4 text-stone-800 shadow-2xl">
            {search}
            <nav aria-label="Sections" className="mt-4">
              <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
                {[home, ...LINKS].map((l) => {
                  const on = isActive(path, l);
                  return (
                    <li key={l.href}>
                      <Link href={l.href} aria-current={on ? "page" : undefined}
                        className={`flex items-center justify-between gap-3 px-4 py-3 ${on ? "bg-[var(--brand)]/5" : "active:bg-stone-50"}`}>
                        <span>
                          <span className={`block font-medium ${on ? "text-[var(--brand)]" : ""}`}>{l.label}</span>
                          <span className="block text-xs text-stone-500">{l.note}</span>
                        </span>
                        <span aria-hidden className="text-stone-300">›</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            {REFERENCE_GROUPS.map((g) => (
              <div key={g.heading}>
                <p className="mb-1.5 mt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">{g.heading}</p>
                <ul className="grid grid-cols-2 gap-2">
                  {g.items.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} aria-current={isActive(path, l) ? "page" : undefined}
                        className="block h-full rounded-lg border border-stone-200 bg-white px-3 py-2 active:bg-stone-50">
                        <span className="block text-sm font-medium">{l.label}</span>
                        <span className="block text-xs leading-snug text-stone-500">{l.note}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-4 py-3">
              <span className="text-sm">
                <span className="block font-medium">How much detail</span>
                <span className="block text-xs text-stone-500">Simple: the main points. Research: scores and every source.</span>
              </span>
              <ViewSwitch tone="light" />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
