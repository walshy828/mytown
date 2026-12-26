import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BrandMark } from "@/components/brand";
import { BoardsPanel, DepartmentsPanel, SchoolsPanel } from "@/components/menu-panels";
import { MobileMenu, NavLinks, NavLinksView, ViewSwitch } from "@/components/nav";
import { HeaderSearch, SearchBox } from "@/components/search-box";
import { Tour } from "@/components/tour";
import { getSchoolsPlan } from "@/lib/schools";
import { SITE } from "@/lib/site";
import { TOUR_HREF } from "@/lib/tour";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: SITE.name, template: `%s · ${SITE.name}` },
  description: SITE.description,
  applicationName: SITE.name,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const panels = { boards: <BoardsPanel />, departments: <DepartmentsPanel />, schools: <SchoolsPanel /> };
  const schools = (getSchoolsPlan()?.schools ?? []).map((s) => ({ id: s.id, short: s.short }));
  return (
    <html lang="en">
      <body className="min-h-screen text-stone-900 antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-1">Skip to content</a>
        <header className="sticky top-0 z-30 bg-[var(--brand)] text-white shadow-sm">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-1.5 px-3 sm:gap-3 sm:px-4 xl:gap-4">
            <Link href="/" aria-label={`${SITE.name}, home. ${SITE.tag}`} className="flex shrink-0 items-center gap-2 sm:gap-2.5">
              <BrandMark className="h-8 w-8 shrink-0 sm:h-9 sm:w-9 rounded-[22%] ring-1 ring-white/25" />
              <span className="leading-tight">
                <span className="block font-display text-[14.5px] font-semibold tracking-tight sm:text-[17px]">{SITE.name}</span>
                <span className="block text-[10px] text-white/75 sm:text-[11px]">{SITE.tag}</span>
              </span>
            </Link>
            <nav aria-label="Main" className="hidden lg:block">
              <Suspense fallback={<NavLinksView path={null} {...panels} />}>
                <NavLinks {...panels} />
              </Suspense>
            </nav>
            <div data-tour="search" className="ml-auto flex items-center gap-1 sm:gap-2">
              <Suspense fallback={null}>
                <HeaderSearch />
              </Suspense>
              <div className="hidden lg:block"><ViewSwitch compact /></div>
              <div className="lg:hidden">
                <Suspense fallback={null}>
                  <MobileMenu schools={schools} search={<SearchBox label="Search the site" placeholder="Search pages, topics, meetings" />} />
                </Suspense>
              </div>
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-4 md:py-6">{children}</main>
        <footer className="mt-12 border-t border-stone-200 bg-white/60">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm text-stone-600 md:grid-cols-3">
            <div>
              <p className="font-display text-base font-semibold text-stone-800">{SITE.name}</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                {SITE.notTheTown} Written with AI from public records. Summaries can contain errors, so follow the links to the agenda,
                minutes, report or video and check the official record.
              </p>
              <Link href={SITE.how} className="mt-2 inline-block text-xs text-[var(--brand)] underline">How this site works</Link>
            </div>
            <div>
              <p className="font-semibold text-stone-800">Find your way</p>
              <ul className="mt-1 space-y-0.5">
                <li><Link href="/topics" className="hover:underline">Topics, ranked by priority</Link></li>
                <li><Link href="/headlines" className="hover:underline">Headlines: what happened at meetings</Link></li>
                <li><Link href="/calendar" className="hover:underline">Calendar: meetings and decisions coming up</Link></li>
                <li><Link href="/budget" className="hover:underline">Money: budget and taxes</Link></li>
                <li><Link href="/boards" className="hover:underline">Boards: who decides, and what they are working on</Link></li>
                <li><Link href="/search" className="hover:underline">Search everything</Link></li>
                <li><Link href={TOUR_HREF} className="hover:underline">Take the tour: what&apos;s on this site</Link></li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-stone-800">Two ways to read</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                <strong>Simple</strong> gives the main points in plain language. <strong>Research</strong> opens up scores, timelines,
                every source and how each ranking is worked out. Switch any time at the top of the page.
              </p>
              <Link href="/admin" className="mt-3 inline-block text-xs text-stone-400 hover:text-stone-600">Admin</Link>
            </div>
          </div>
        </footer>
        <Suspense fallback={null}><Tour /></Suspense>
      </body>
    </html>
  );
}
