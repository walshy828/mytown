/**
 * "Written Dec 3 · 2 meetings since, not in it yet": the date of an AI-written block and how much of the live record
 * came after it (docs/freshness-and-connections-design.md §1). Written text is refreshed on a schedule; the lists on
 * the page are live, so the reader always sees what is newer than the text and where to find it.
 */
import { fmtDate } from "./ui";
import { Icon } from "./visual";

const day = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

export function WrittenNote({ what, date, since, noun = "meeting", href, className = "" }: {
  /** "This summary", "These stages", "This profile". */
  what: string;
  /** YYYY-MM-DD (or a timestamp) the block was written; nothing is shown without one. */
  date: string | null | undefined;
  /** Items in the live record newer than the block. */
  since: number;
  noun?: string;
  /** Where the newer items are listed on this page. */
  href?: string;
  className?: string;
}) {
  if (!date) return null;
  const many = `${since} ${noun}${since === 1 ? "" : "s"} since`;
  return (
    <p className={`flex flex-wrap items-center gap-x-1.5 text-xs text-stone-500 ${className}`}>
      <Icon name="PencilLine" size={12} className="shrink-0" />
      <span>{what} {/^These\b/.test(what) ? "were" : "was"} written {day(date)}.</span>
      {since > 0 ? (
        <span className="inline-flex items-center gap-1 font-medium text-[var(--status-active)]">
          <Icon name="Sparkles" size={12} />
          {href ? <a href={href} className="hover:underline">{many}</a> : many}, not in it yet.
        </span>
      ) : <span>Nothing newer since.</span>}
    </p>
  );
}

/** Marks a row that came after the written text above it. */
export function NewTag() {
  return <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-active)]"><Icon name="Sparkles" size={12} />New</span>;
}

/** Distinct meetings in `rows` held after `date` (YYYY-MM-DD prefix compare). */
export function meetingsAfter(rows: { meeting_id: number | null; meeting_date?: string; date?: string }[], date: string | null | undefined): number {
  if (!date) return 0;
  const d = date.slice(0, 10);
  return new Set(rows.filter((r) => (r.meeting_date ?? r.date ?? "") > d && r.meeting_id != null).map((r) => r.meeting_id)).size;
}
