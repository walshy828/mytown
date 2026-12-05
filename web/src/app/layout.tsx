import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Southborough Town Dashboard",
  description: "Unofficial, AI-assisted guide to what your town government is doing.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased">
        <header className="bg-[var(--brand)] text-white">
          <nav className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3">
            <Link href="/" className="text-lg font-semibold tracking-tight">Southborough Town Dashboard</Link>
            <div className="ml-auto flex gap-4 text-sm text-white/85">
              <Link href="/" className="hover:text-white">Overview</Link>
              <Link href="/admin" className="hover:text-white">Admin</Link>
            </div>
          </nav>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        <footer className="mx-auto max-w-5xl px-4 pb-10 text-xs text-stone-500">
          Unofficial, AI-assisted summaries of public records. Not affiliated with the Town of Southborough.
          Always check the official record.
        </footer>
      </body>
    </html>
  );
}
