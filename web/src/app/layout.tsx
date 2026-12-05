import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NavLinks, NavLinksView } from "@/components/nav";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Southborough Town Dashboard", template: "%s · Southborough Town Dashboard" },
  description: "Unofficial, AI-assisted guide to what Southborough's town government is doing.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased">
        <header className="bg-[var(--brand)] text-white">
          <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
              <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full border-2 border-[var(--accent)] text-xs font-bold">S</span>
              Southborough Town Dashboard
            </Link>
            <Suspense fallback={<NavLinksView path={null} />}>
              <NavLinks />
            </Suspense>
            <Link href="/admin" className="ml-auto text-xs text-white/60 hover:text-white">Admin</Link>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
        <footer className="mx-auto max-w-6xl border-t border-stone-200 px-4 py-6 text-xs text-stone-500">
          Unofficial, AI-assisted summaries of public records. Not affiliated with the Town of Southborough.
          Summaries can contain errors; every item links to the agenda, minutes or video it came from. Always check the official record.
        </footer>
      </body>
    </html>
  );
}
