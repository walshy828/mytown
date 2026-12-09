import Link from "next/link";

const PAGES = [
  { id: "main", href: "/admin/topics", label: "Ranking and review queue" },
  { id: "grouping", href: "/admin/topics/grouping", label: "Grouping (areas)" },
] as const;

/** The two pages under the Topics tab. */
export function TopicsSubnav({ current, note }: { current: (typeof PAGES)[number]["id"]; note?: React.ReactNode }) {
  return (
    <nav aria-label="Topics pages" className="flex flex-wrap items-center gap-2 text-sm">
      {PAGES.map((p) => p.id === current
        ? <span key={p.id} className="rounded-md bg-stone-800 px-2.5 py-1 text-white">{p.label}</span>
        : <Link key={p.id} href={p.href} className="rounded-md border border-stone-300 bg-white px-2.5 py-1 hover:bg-stone-50">{p.label}</Link>)}
      {note}
    </nav>
  );
}
