"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Help } from "@/components/help";
import { PanelColumn, PanelLink } from "@/components/panel-parts";
import { Icon } from "@/components/visual";
import { FAMILIES, type FamilyId, LINKS, MORE_GROUPS, type SitePage } from "@/lib/site-pages";

const isActive = (path: string | null, l: { href: string; also?: string[] }) =>
  path !== null && (l.href === "/" ? path === "/" : [l.href, ...(l.also ?? [])].some((h) => path.startsWith(h)));
const inFamily = (path: string | null, id: FamilyId) => FAMILIES[id].pages.some((p) => isActive(path, p));
/** A top-bar section wins: a meeting page (/meetings/123) lights Headlines, not the archive in More. */
const inMore = (path: string | null) => !LINKS.some((l) => isActive(path, l))
  && MORE_GROUPS.some((g) => g.items.some((i) => (typeof i === "string" ? inFamily(path, i) : isActive(path, i))));

/** What the Boards, Departments and Schools panels hold, made on the server (components/menu-panels.tsx). */
export type Panels = { boards: React.ReactNode; departments: React.ReactNode; schools: React.ReactNode };

export function NavLinks(panels: Panels) {
  return <NavLinksView path={usePathname()} {...panels} />;
}

const barItem = (on: boolean) => `relative whitespace-nowrap rounded-md px-1.5 py-1.5 transition-colors xl:px-2 ${on ? "bg-white/15 text-white" : "text-white/80 hover:bg-white/10 hover:text-white"}`;
const underline = <span aria-hidden className="absolute inset-x-1.5 -bottom-[5px] h-0.5 rounded bg-[var(--accent)] xl:inset-x-2" />;

/** Also used as the Suspense fallback (no active highlight) while the pathname streams in. */
export function NavLinksView({ path, boards, departments, schools }: { path: string | null } & Panels) {
  return (
    <div data-tour="menu" className="flex items-center gap-0.5 text-[14px] xl:text-[15px]">
      {LINKS.map((l) => {
        const active = isActive(path, l);
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined} className={barItem(active)}>
            {l.label}{active && underline}
          </Link>
        );
      })}
      <Panel label={FAMILIES.boards.label} active={inFamily(path, "boards")} path={path}>{boards}</Panel>
      <Panel label={FAMILIES.departments.label} active={inFamily(path, "departments")} path={path}>{departments}</Panel>
      <Panel label={FAMILIES.schools.label} active={inFamily(path, "schools")} path={path}>{schools}</Panel>
      <Panel label="More" active={inMore(path)} path={path}><MorePanel /></Panel>
    </div>
  );
}

/** A top-bar button with a panel under it. Closes on a pick, a new page, Escape or a click elsewhere. */
function Panel({ label, active, path, children }: { label: string; active: boolean; path: string | null; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button ref={button} type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={barItem(active || open)}>
        {label} <span aria-hidden className="text-xs">▾</span>{active && underline}
      </button>
      {open && (
        // A link to the page (or a part of the page) the reader is on changes no path, so a pick closes it too.
        <div onClick={(e) => { if ((e.target as Element).closest("a")) setOpen(false); }}
          className="fixed left-1/2 top-14 z-30 grid max-h-[calc(100vh-4rem)] w-[min(50rem,calc(100vw-2rem))] -translate-x-1/2 grid-cols-3 divide-x divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white py-1 text-[15px] text-stone-800 shadow-xl">
          {children}
        </div>
      )}
    </div>
  );
}

const pageName = (p: SitePage) => p.tab ?? p.label;

function MorePanel() {
  return MORE_GROUPS.map((g) => (
    <PanelColumn key={g.heading} heading={g.heading}>
      {g.items.map((i) => {
        if (typeof i !== "string") return <PanelLink key={i.href} href={i.href} icon={i.icon} label={i.label} note={i.note} />;
        const f = FAMILIES[i];
        return (
          <div key={i}>
            <PanelLink href={f.pages[0].href} icon={f.icon} label={f.label} note={f.note} />
            <ul className="mb-1.5 ml-[2.6rem] mr-3 border-l border-stone-200">
              {f.pages.map((p) => (
                <li key={p.href}><Link href={p.href} className="block rounded-r px-3 py-1 text-sm text-[var(--brand)] hover:bg-stone-50">{pageName(p)}</Link></li>
              ))}
            </ul>
          </div>
        );
      })}
    </PanelColumn>
  ));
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

type PhoneRow = Pick<SitePage, "href" | "label" | "note" | "also"> & { icon: SitePage["icon"]; sub?: { href: string; label: string }[]; on?: boolean };

/**
 * Phones and tablets: a Menu button that opens a card under the header with search, one list of every section (a
 * family shows its pages as links under its name) and the Simple / Research switch. Closes on a pick, Escape or a tap outside.
 */
export function MobileMenu({ search, schools }: { search: React.ReactNode; schools: { id: string; short: string }[] }) {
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
  const family = (id: FamilyId): PhoneRow => {
    const f = FAMILIES[id];
    return { href: f.pages[0].href, label: f.label, note: f.note, icon: f.icon, on: inFamily(path, id),
      sub: id === "schools" ? schools.map((x) => ({ href: `/schools/${x.id}`, label: x.short })) : f.pages.map((p) => ({ href: p.href, label: p.short ?? pageName(p) })) };
  };
  const groups: { heading: string; rows: PhoneRow[] }[] = [
    { heading: "", rows: [{ href: "/", label: "Home", note: "This week's Southborough Five", icon: "House" }, ...LINKS, family("boards"), family("departments"), family("schools")] },
    { heading: "More", rows: MORE_GROUPS.flatMap((g) => g.items).map((i) => (typeof i === "string" ? family(i) : i)) },
  ];
  return (
    <>
      <button type="button" data-tour="menu" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen(!open)}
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
            <nav aria-label="Sections" onClick={(e) => { if ((e.target as Element).closest("a")) setOpen(false); }}>
              {groups.map((g) => (
                <div key={g.heading} className="mt-4">
                  {g.heading && <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{g.heading}</p>}
                  <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
                    {g.rows.map((l) => {
                      const on = l.on ?? (isActive(path, l) && !(l.href === "/meetings" && !inMore(path)));
                      return (
                        <li key={l.href} className={on ? "bg-[var(--brand)]/5" : ""}>
                          <Link href={l.href} aria-current={on ? "page" : undefined} className="flex items-start gap-3 px-4 py-2.5 active:bg-stone-50">
                            <Icon name={l.icon} size={18} className="mt-0.5 shrink-0 text-[var(--brand)]" />
                            <span className="min-w-0">
                              <span className={`block font-medium ${on ? "text-[var(--brand)]" : ""}`}>{l.label}</span>
                              {!l.sub && <span className="block text-xs text-stone-500">{l.note}</span>}
                            </span>
                          </Link>
                          {l.sub && (
                            <ul className="-mt-1 flex flex-wrap gap-x-1 pb-2 pl-[2.4rem] pr-3">
                              {l.sub.map((x) => (
                                <li key={x.href}><Link href={x.href} aria-current={path === x.href ? "page" : undefined}
                                  className={`inline-flex min-h-9 items-center rounded px-2 text-sm text-[var(--brand)] active:bg-stone-100 ${path === x.href ? "font-semibold underline" : ""}`}>{x.label}</Link></li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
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
