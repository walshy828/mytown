/**
 * The whole Town Meeting record in one picture: a column per meeting, a square per article, colored by how it came out.
 * With a filter on, the articles that match stay solid and the rest fade. A column opens its meeting.
 */
import Link from "next/link";
import { type RecordRow, type Result, resultOf } from "@/lib/town-record-shared";
import { STATUS } from "@/lib/visual";
import { countResults, RESULT_KIND } from "./article-story";
import { fmtDate } from "./ui";
import { Legend } from "./visual";

const STACK: Record<Result, number> = { failed: 0, postponed: 1, unknown: 2, passed: 3 };   // top to bottom

export function RecordChart({ rows, match, current, href }: { rows: RecordRow[]; /** null = no filter. */ match: Set<RecordRow> | null; current: string | null; href: (tmKey: string) => string }) {
  const meetings = [...Map.groupBy(rows, (r) => r.tm_key).values()].reverse();   // oldest on the left
  const years = [...Map.groupBy(meetings, (m) => m[0].meeting_date.slice(0, 4))];
  return (
    <section aria-label="Every article since 2013" data-tour="votes" className="rounded-2xl border border-stone-200 bg-white px-4 pb-3 pt-4 shadow-sm">
      <div dir="rtl" className="overflow-x-auto pb-1 [scrollbar-width:thin]">{/* rtl: a phone opens on the newest year */}
        <ol dir="ltr" className="flex w-max min-w-full items-end justify-between gap-1 pt-1">
          {years.map(([year, list]) => (
            <li key={year} className="flex shrink-0 flex-col items-center">
              <ol className="flex items-end">
                {list.map((m) => {
                  const c = countResults(m), on = current === m[0].tm_key, wide = m.length > 20 ? 4 : m.length > 9 ? 3 : 2;
                  const say = `${m[0].meeting_title}, ${fmtDate(m[0].meeting_date, { month: "long", day: "numeric", year: "numeric" })}: ${m.length} article${m.length === 1 ? "" : "s"}, ${c.passed} passed, ${c.failed} failed, ${c.postponed} set aside`;
                  return (
                    <li key={m[0].tm_key}>
                      <Link href={href(m[0].tm_key)} scroll={false} prefetch={false} aria-label={say} title={say} aria-current={on ? "true" : undefined}
                        className={`flex min-h-10 flex-col items-center justify-end gap-1 rounded-md p-1 ${on ? "bg-[var(--brand)]/10 ring-1 ring-[var(--brand)]" : "hover:bg-stone-100"}`}>
                        <span aria-hidden className="grid justify-items-center gap-0.5" style={{ gridTemplateColumns: `repeat(${wide}, 0.5rem)` }}>
                          {/* a short row goes on top, so the stack stands on a full one */}
                          {Array.from({ length: (wide - (m.length % wide)) % wide }, (_, i) => <span key={`b${i}`} />)}
                          {[...m].sort((a, b) => STACK[resultOf(a)] - STACK[resultOf(b)]).map((r) => (
                            <span key={r.num} className="h-2 w-2 rounded-[2px]" style={{ background: STATUS[RESULT_KIND[resultOf(r)]].color, opacity: match && !match.has(r) ? 0.15 : 1 }} />
                          ))}
                        </span>
                        <span aria-hidden className={`text-[11px] leading-none ${on ? "font-semibold text-[var(--brand)]" : "text-stone-500"}`}>{fmtDate(m[0].meeting_date, { month: "short" })}</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
              <span className="mt-1 border-t border-stone-200 px-1.5 pt-1 text-xs font-semibold tabular-nums text-stone-700">{year}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <Legend items={[{ kind: "done", label: "Passed" }, { kind: "urgent", label: "Failed", icon: "X" }, { kind: "quiet", label: "Set aside" }]} />
        <p className="text-xs text-stone-500">One square per article. Pick a meeting to open it.</p>
      </div>
    </section>
  );
}
