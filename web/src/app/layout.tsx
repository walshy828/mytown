import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NavLinks, NavLinksView, ViewSwitch } from "@/components/nav";
import { HeaderSearch } from "@/components/search-box";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Southborough Town Dashboard", template: "%s · Southborough Town Dashboard" },
  description: "Unofficial, AI-assisted guide to what Southborough's town government is doing, why it matters and what it costs.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-screen text-stone-900 antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-1">Skip to content</a>
        <header className="z-20 bg-[var(--brand)] md:sticky md:top-0 text-white shadow-sm">
          <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
            <Link href="/" className="flex items-center gap-2.5">
              <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full border-2 border-[var(--accent)] font-display text-lg font-bold text-[var(--accent)]">S</span>
              <span className="leading-tight">
                <span className="block font-display text-lg font-semibold tracking-tight">Southborough</span>
                <span className="block text-[11px] uppercase tracking-[0.18em] text-white/60">Town Dashboard</span>
              </span>
            </Link>
            <Suspense fallback={<NavLinksView path={null} />}>
              <NavLinks />
            </Suspense>
            <div className="ml-auto flex items-center gap-3">
              <Suspense fallback={null}>
                <HeaderSearch />
              </Suspense>
              <ViewSwitch />
              <Link href="/admin" className="text-xs text-white/50 hover:text-white">Admin</Link>
            </div>
          </nav>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-8">{children}</main>
        <footer className="mt-12 border-t border-stone-200 bg-white/60">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm text-stone-600 md:grid-cols-3">
            <div>
              <p className="font-display text-base font-semibold text-stone-800">Southborough Town Dashboard</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                Unofficial, AI-assisted summaries of public records. Not affiliated with the Town of Southborough.
                Summaries can contain errors; every item links to the agenda, minutes, report or video it came from. Always check the official record.
              </p>
            </div>
            <div>
              <p className="font-semibold text-stone-800">Find your way</p>
              <ul className="mt-1 space-y-0.5">
                <li><Link href="/topics" className="hover:underline">Topics, ranked by priority</Link></li>
                <li><Link href="/decisions" className="hover:underline">Decisions coming up</Link></li>
                <li><Link href="/budget" className="hover:underline">Money: budget and taxes</Link></li>
                <li><Link href="/government" className="hover:underline">How your government works</Link></li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-stone-800">Two ways to read</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                <strong>Simple</strong> gives the main points in plain language. <strong>Research</strong> opens up scores, timelines,
                every source and how each ranking is worked out. Switch any time at the top of the page.
              </p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
