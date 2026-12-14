import Link from "next/link";

const PAGES = [
  { id: "main", href: "/admin/topics", label: "Review and ranking", tone: "amber", hint: "items to review" },
  { id: "grouping", href: "/admin/topics/grouping", label: "Grouping (areas)", tone: "sky", hint: "to file or confirm" },
  { id: "radar", href: "/admin/topics/radar", label: "Under the radar", tone: "sky", hint: "cards" },
] as const;

const BADGE = { amber: "bg-amber-500 text-white", sky: "bg-sky-600 text-white" };
const ON = { amber: "border-amber-500 bg-amber-50 text-amber-950", sky: "border-sky-500 bg-sky-50 text-sky-950" };

/** The pages under the Topics tab, each with the number of things waiting on you. */
export function TopicsSubnav({ current, badges = {} }: { current: (typeof PAGES)[number]["id"]; badges?: Partial<Record<(typeof PAGES)[number]["id"], number>> }) {
  return (
    <nav aria-label="Topics pages" className="flex flex-wrap items-center gap-2 text-sm">
      {PAGES.map((p) => {
        const n = badges[p.id] ?? 0;
        const badge = n > 0 && <span title={`${n} ${p.hint}`} className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${BADGE[p.tone]}`}>{n}</span>;
        return p.id === current
          ? <span key={p.id} aria-current="page" className={`rounded-lg border-2 px-3 py-1.5 font-semibold ${ON[p.tone]}`}>{p.label}{badge}</span>
          : <Link key={p.id} href={p.href} className="rounded-lg border-2 border-transparent bg-white px-3 py-1.5 text-stone-700 ring-1 ring-stone-300 hover:bg-stone-50">{p.label}{badge}</Link>;
      })}
    </nav>
  );
}
