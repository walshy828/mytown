/**
 * Home's "Latest headlines" band: the newest meetings worth reading as stories (docs/headlines-and-navigation-design.md).
 * The lead story gets the start of its summary; the rest are a headline and one fact each. Small and routine meetings
 * (one-line rows on /headlines) stay out. Server component; data from lib/headlines.ts.
 */
import Link from "next/link";
import { fmtDate, usd } from "./ui";
import { BodyIcon, Icon } from "./visual";
import { shortBoardName } from "@/lib/board-order";
import { tidy } from "@/lib/dates";
import { getStories, lede, namesBoard, type StoryFacts, type StoryRow, storyFacts } from "@/lib/headlines";

/** The one fact a compact story carries: the main vote, else the money, else the next decision date. */
function OneFact({ f }: { f: StoryFacts }) {
  if (f.vote) return (
    <span className="inline-flex items-start gap-1.5"><Icon name="Gavel" size={13} className="mt-[3px] shrink-0 text-stone-400" />
      <span>Voted: {tidy(f.vote.title)}{f.vote.count ? ` (${f.vote.count})` : ""}</span></span>);
  if (f.money) return (
    <span className="inline-flex items-start gap-1.5"><Icon name="Banknote" size={13} className="mt-[3px] shrink-0 text-stone-400" />
      <span><strong className="font-semibold text-stone-800">{f.money.estimate ? "~" : ""}{usd(f.money.amount)}</strong> {tidy(f.money.label)}</span></span>);
  if (f.next) return (
    <span className="inline-flex items-start gap-1.5"><Icon name="CalendarClock" size={13} className="mt-[3px] shrink-0 text-stone-400" />
      <span>Next: {fmtDate(f.next.date, { month: "short", day: "numeric" })}, {tidy(f.next.what)}</span></span>);
  return null;
}

/** Board and date above a headline; when the headline already names the board, only the date (the icon moves beside it). */
function Kicker({ r, f }: { r: StoryRow; f: StoryFacts }) {
  const named = namesBoard(r.board, f.title);
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs font-medium uppercase tracking-wide text-stone-500">
      {!named && <span className="inline-flex items-center gap-1.5"><BodyIcon name={r.board} size={13} className="text-[var(--brand)]" />{shortBoardName(r.board)}<span aria-hidden>·</span></span>}
      <span className="whitespace-nowrap">{fmtDate(r.meeting_date, { weekday: "short", month: "short", day: "numeric" })}</span>
    </p>
  );
}

function Title({ r, f, big }: { r: StoryRow; f: StoryFacts; big?: boolean }) {
  return (
    <h3 className={`mt-1 flex items-start gap-2 font-display font-semibold leading-snug text-[var(--brand-ink)] ${big ? "text-xl" : "text-base"}`}>
      {namesBoard(r.board, f.title) && <BodyIcon name={r.board} size={big ? 19 : 16} className="mt-1 shrink-0 text-[var(--brand)]" />}
      <Link href={`/meetings/${r.id}`} className="hover:underline">{f.title}</Link>
    </h3>
  );
}

export async function LatestHeadlines({ research }: { research: boolean }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const rows = await getStories({ days: 30, limit: 40, offset: 0 });
  // Newest first, small and routine meetings left out; in each day the lead stories (high importance) come first.
  const stories = rows.map((r) => ({ r, f: storyFacts(r, today) }))
    .filter((x): x is { r: StoryRow; f: StoryFacts } => !!x.f && x.f.size !== "line")
    .sort((a, b) => b.r.meeting_date.localeCompare(a.r.meeting_date) || Number(b.f.size === "lead") - Number(a.f.size === "lead"))
    .slice(0, research ? 7 : 5);
  if (!stories.length) return null;
  const [lead, ...rest] = stories;
  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <article className="rounded-xl border border-stone-300 bg-white p-4 lg:col-span-2">
        <Kicker r={lead.r} f={lead.f} />
        <Title r={lead.r} f={lead.f} big />
        {lead.f.dek && <p className="mt-2 text-[15px] leading-relaxed text-stone-700">{lede(lead.f.dek, 260)}</p>}
        <p className="mt-2.5 text-sm text-stone-600"><OneFact f={lead.f} /></p>
        <Link href={`/meetings/${lead.r.id}`} className="mt-2 inline-block text-sm text-[var(--brand)] hover:underline">Read the summary →</Link>
      </article>
      <ul className="grid gap-3 sm:grid-cols-2 lg:col-span-3">
        {rest.map(({ r, f }) => (
          <li key={r.id} className="rounded-xl border border-stone-200 bg-white p-3.5">
            <Kicker r={r} f={f} />
            <Title r={r} f={f} />
            <p className="mt-1.5 text-[13px] leading-snug text-stone-600"><OneFact f={f} /></p>
          </li>
        ))}
      </ul>
    </div>
  );
}
