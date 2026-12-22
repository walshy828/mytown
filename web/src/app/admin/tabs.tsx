"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const TABS = [
  { href: "/admin", label: "Overview", note: "What's running, what needs you" },
  { href: "/admin/pipeline", label: "Pipeline", note: "Every stage, what is waiting, who moves it on" },
  { href: "/admin/collection", label: "Collection", note: "Run now, custom runs, sources" },
  { href: "/admin/youtube", label: "YouTube", note: "The transcript queue: what's next, pauses, what got stuck" },
  { href: "/admin/schedule", label: "Schedule", note: "When the timed jobs run, pause them, which instance runs them" },
  { href: "/admin/runs", label: "Run history", note: "Every run and what it found" },
  { href: "/admin/topics", label: "Topics", note: "Ranking, editor's priority, new topics, review queue" },
  { href: "/admin/transcripts", label: "Transcripts", note: "Flagged meetings, review speakers with the video, import enhanced transcripts" },
  { href: "/admin/documents", label: "Document catalog", note: "Listing, sorting and reading files" },
  { href: "/admin/budget", label: "Budget data", note: "Databank uploads and budget PDFs" },
  { href: "/admin/settings", label: "Settings", note: "Switches for what the public pages show" },
];

export function AdminTabs() {
  return <AdminTabsView path={usePathname()} />;
}

/** Also the Suspense fallback (no highlight) while the pathname streams in. */
export function AdminTabsView({ path }: { path: string | null }) {
  return (
    <nav aria-label="Admin sections" className="-mb-px flex flex-wrap gap-x-1 border-b border-stone-200">
      {TABS.map((t) => {
        const active = path !== null && (t.href === "/admin" ? path === "/admin" : path.startsWith(t.href));
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} title={t.note}
            className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${active
              ? "border-[var(--brand)] text-[var(--brand)]" : "border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-800"}`}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
