/**
 * Home's "Latest headlines": the newest meetings worth reading, one line of board and date over each headline
 * (docs/headlines-and-navigation-design.md). Small and routine meetings (one-line rows on /headlines) stay out.
 * Research adds the one fact each story turns on. Server component; data from lib/headlines.ts.
 */
import Link from "next/link";
import { Empty, fmtDate, MoreLink, usd } from "./ui";
import { BodyIcon } from "./visual";
import { shortBoardName } from "@/lib/board-order";
import { tidy } from "@/lib/dates";
import { getStories, type StoryFacts, type StoryRow, storyFacts } from "@/lib/headlines";

/** The one fact a story carries: the main vote, else the money, else the next decision date. */
function oneFact(f: StoryFacts): string | null {
  if (f.vote) return `Voted: ${tidy(f.vote.title)}${f.vote.count ? ` (${f.vote.count})` : ""}`;
  if (f.money) return `${f.money.estimate ? "~" : ""}${usd(f.money.amount)}: ${tidy(f.money.label)}`;
  if (f.next) return `Next: ${fmtDate(f.next.date, { month: "short", day: "numeric" })}, ${tidy(f.next.what)}`;
  return null;
}

export async function LatestHeadlines({ research, today, className = "" }: { research: boolean; today: string; className?: string }) {
  const rows = await getStories({ days: 30, limit: 40, offset: 0 });
  // Newest first, small and routine meetings left out; in each day the lead stories (high importance) come first.
  const stories = rows.map((r) => ({ r, f: storyFacts(r, today) }))
    .filter((x): x is { r: StoryRow; f: StoryFacts } => !!x.f && x.f.size !== "line")
    .sort((a, b) => b.r.meeting_date.localeCompare(a.r.meeting_date) || Number(b.f.size === "lead") - Number(a.f.size === "lead"))
    .slice(0, 4);
  return (
    <section id="headlines" aria-labelledby="headlines-h" className={`scroll-mt-20 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="headlines-h" className="font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]">Latest headlines</h2>
        <MoreLink href="/headlines">All headlines</MoreLink>
      </div>
      {stories.length ? (
        <ul className="mt-1 divide-y divide-stone-100">
          {stories.map(({ r, f }, i) => {
            const fact = research ? oneFact(f) : null;
            return (
              <li key={r.id} className={`relative flex gap-2.5 py-2 last:pb-0 ${i > 2 ? "short:hidden" : ""}`}>
                <BodyIcon slug={r.board_slug} size={18} className="mt-0.5 text-[var(--brand)]" />
                <div className="min-w-0">
                  <h3 className="text-[15px] font-medium leading-snug text-stone-900">
                    <Link href={`/meetings/${r.id}`} className="after:absolute after:inset-0 hover:underline">{f.title}</Link>
                  </h3>
                  <p className="text-xs text-stone-500">{shortBoardName(r.board)} · {r.meeting_date === today ? "Today" : fmtDate(r.meeting_date)}</p>
                  {fact && <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-stone-600">{fact}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <div className="mt-2"><Empty>No meeting summaries in the last month.</Empty></div>}
    </section>
  );
}
