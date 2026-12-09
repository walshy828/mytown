"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Help } from "@/components/help";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/topics", label: "Topics" },
  { href: "/decisions", label: "Decisions" },
  { href: "/budget", label: "Money" },
  { href: "/government", label: "Your government", also: ["/goals", "/about", "/involved", "/learn"] },
];

const LIBRARY = [
  { href: "/meetings", label: "Meetings", note: "Every agenda, summary and video" },
  { href: "/documents", label: "Documents", note: "Everything the town has posted" },
  { href: "/goals", label: "Select Board goals", note: "The FY27 plan and progress" },
  { href: "/about", label: "Town at a glance", note: "People, homes, schools, spending" },
  { href: "/learn", label: "Learn the terms", note: "Levy, free cash, 40B and more" },
];

export function NavLinks() {
  return <NavLinksView path={usePathname()} />;
}

/** Also used as the Suspense fallback (no active highlight) while the pathname streams in. */
export function NavLinksView({ path }: { path: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[15px]">
      {LINKS.map((l) => {
        const active = path !== null && (l.href === "/" ? path === "/" : [l.href, ...(l.also ?? [])].some((h) => path.startsWith(h)));
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}
            className={`relative rounded-md px-3 py-1.5 transition-colors ${active ? "bg-white/15 text-white" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
            {l.label}
            {active && <span aria-hidden className="absolute inset-x-3 -bottom-[5px] h-0.5 rounded bg-[var(--accent)]" />}
          </Link>
        );
      })}
      <Library path={path} />
    </div>
  );
}

function Library({ path }: { path: string | null }) {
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
  const active = path !== null && ["/meetings", "/documents"].some((h) => path.startsWith(h));
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className={`rounded-md px-3 py-1.5 ${active ? "bg-white/15 text-white" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
        Library <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-2 w-72 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 text-stone-800 shadow-xl">
          {LIBRARY.map((l) => (
            <Link key={l.href} href={l.href} className="block px-4 py-2 hover:bg-stone-50">
              <span className="block font-medium">{l.label}</span>
              <span className="block text-xs text-stone-500">{l.note}</span>
            </Link>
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
export function ViewSwitch({ tone = "dark" }: { tone?: "dark" | "light" }) {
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
      className={`inline-flex items-center rounded-full p-0.5 text-sm ${dark ? "bg-white/10 ring-1 ring-white/20" : "bg-stone-100 ring-1 ring-stone-200"} ${pending ? "opacity-60" : ""}`}>
      {(["simple", "research"] as const).map((v) => {
        const on = view === v;
        return (
          <button key={v} type="button" onClick={() => set(v)} aria-pressed={on}
            title={v === "simple" ? "The main points in plain language" : "Scores, timelines, sources and every detail"}
            className={`rounded-full px-3 py-1 transition-colors ${on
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
