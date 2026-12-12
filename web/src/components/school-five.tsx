import Link from "next/link";
import { Help } from "@/components/help";
import { Icon } from "@/components/visual";
import { quoteHref, type FiveItem, type SchoolFive, type SchoolPost, type YourFiveItem } from "@/lib/school-news";
import { FIVE_SLOT, POST_KIND } from "@/lib/visual";

/**
 * A school's weekly Five (docs/school-updates-design.md §4): five lines in fixed slots, picked by rules from the
 * newsletters and the school committees' open decisions. Simple shows the lines; Research adds why each is there and
 * the words it rests on. Every line links to the marked passage in our reader and to the original post.
 */

const day = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};
const monthDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function when(it: FiveItem): string {
  if (it.slot === "do") return it.why.startsWith("Due") ? `Due ${day(it.date)}` : "";
  if (it.slot === "coming" || it.slot === "decided") return day(it.date);
  return `Posted ${monthDay(it.date)}`;
}

const linkCls = "text-xs text-[var(--brand)] underline decoration-stone-300 hover:decoration-[var(--brand)]";

function FiveRow({ it, research, from, badges }: { it: FiveItem; research: boolean; from: string; badges?: string[] }) {
  const k = POST_KIND[it.kind] ?? POST_KIND.reminder;
  const s = it.source;
  const w = when(it);
  return (
    <li className="flex gap-3 py-3">
      <Icon name={k.icon} size={18} className="mt-0.5 shrink-0 text-[var(--brand)]" label={k.label} />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
          <span>{FIVE_SLOT[it.slot]}{w ? ` · ${w}` : ""}</span>
          {badges?.map((b) => (
            <span key={b} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium normal-case tracking-normal text-stone-700">
              <Icon name="School" size={11} />{b}
            </span>
          ))}
        </p>
        <p className="text-[15px] leading-snug text-stone-900">{it.text}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {"topic_id" in s ? (
            <Link href={`/topics/${s.topic_id}`} className={linkCls}>Topic page: {s.title}</Link>
          ) : (
            <>
              <Link href={quoteHref(s.document_id, s.quote, from)} className={linkCls}>Read it in the newsletter</Link>
              {s.link && <a href={s.link} target="_blank" rel="noreferrer" className={linkCls}>Link in the post</a>}
              <a href={s.url} target="_blank" rel="noreferrer" className="text-xs text-stone-500 underline decoration-stone-300 hover:text-stone-700">
                Original post{s.school === "district" ? " (district letter)" : ""}
              </a>
            </>
          )}
        </p>
        {research && (
          <p className="mt-1 text-xs text-stone-500">
            <span className="font-medium">Why it&apos;s here:</span> {it.why}.
            {"quote" in s && <> The newsletter says: “{s.quote}”</>}
          </p>
        )}
      </div>
    </li>
  );
}

export function FiveHelp() {
  return (
    <Help label="How the Five is picked">
      Five lines a week, picked by fixed rules, not by an AI: up to two things families are asked to do (nearest due date
      first), the next event, the decision a school committee is about to make for this school (when there is one), one
      thing that went well, and one change being worked on. Only items from the last two weeks count, and routine
      reminders never do. The lines come from the school&apos;s public newsletter and the Superintendent&apos;s weekly
      letter; the decision comes from the topic pages, which follow the committees&apos; meetings.
    </Help>
  );
}

export function SchoolFiveCard({ five, name, research, from, feed }: { five: SchoolFive | null; name: string; research: boolean; from: string;
  /** the school id, for its RSS feed link */ feed?: string }) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
          <Icon name="Newspaper" size={18} className="text-[var(--brand)]" />The {name} Five<FiveHelp />
        </h3>
        <p className="flex items-center gap-3 text-xs text-stone-500">
          {five && <span>Week of {monthDay(five.week_start)}</span>}
          {feed && (
            <a href={`/schools/feed/${feed}`} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline">
              <Icon name="Rss" size={12} />RSS feed
            </a>
          )}
        </p>
      </div>
      {five?.items.length ? (
        <ol className="divide-y divide-stone-100">
          {five.items.map((it, i) => <FiveRow key={i} it={it} research={research} from={from} />)}
        </ol>
      ) : (
        <p className="py-3 text-sm text-stone-600">Nothing new from {name} in the last two weeks.</p>
      )}
      {five?.notes.map((n) => (
        <p key={n} className="mt-1 flex items-center gap-1.5 text-xs text-stone-500"><Icon name="CircleDashed" size={13} />{n}</p>
      ))}
    </div>
  );
}

/** Research: every summarized item of the school's recent posts, newest post first. */
export function SchoolPostsList({ posts, from }: { posts: SchoolPost[]; from: string }) {
  if (!posts.length) return <p className="text-sm text-stone-600">No newsletters collected yet.</p>;
  return (
    <div className="space-y-5">
      {posts.map((p) => (
        <article key={p.document_id} className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs text-stone-500">{day(p.posted_on)}{p.school === "district" ? " · Superintendent's weekly letter" : ""}</p>
          <h4 className="font-semibold text-stone-900">{p.title}</h4>
          {p.headline && <p className="text-sm text-stone-700">{p.headline}</p>}
          {p.items.length ? (
            <ul className="mt-2 space-y-1.5">
              {p.items.filter((i) => i.kind !== "reminder").map((i) => {
                const k = POST_KIND[i.kind] ?? POST_KIND.reminder;
                const d = i.due_date ? `due ${day(i.due_date)}` : i.event_date ? day(i.event_date) : null;
                return (
                  <li key={i.id} className="flex gap-2 text-sm text-stone-800">
                    <Icon name={k.icon} size={15} className="mt-0.5 shrink-0 text-stone-500" label={k.label} />
                    <span>
                      <span className="text-xs font-medium text-stone-500">{k.label}{d ? `, ${d}` : ""}:</span> {i.text}{" "}
                      <Link href={quoteHref(i.document_id, i.quote, from)} className={linkCls}>Read it</Link>
                      {i.link && <> · <a href={i.link} target="_blank" rel="noreferrer" className={linkCls}>link</a></>}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-stone-500">Not summarized yet.</p>
          )}
          <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-stone-500">
            <a href={p.url} target="_blank" rel="noreferrer" className="underline decoration-stone-300 hover:text-stone-700">Original post</a>
            {p.parentsquare_url && <a href={p.parentsquare_url} target="_blank" rel="noreferrer" className="underline decoration-stone-300 hover:text-stone-700">On ParentSquare (parents sign in)</a>}
            {p.items.some((i) => i.kind === "reminder") && <span>{p.items.filter((i) => i.kind === "reminder").length} routine reminders not shown</span>}
            {p.pictures > 0 && <span>{p.pictures} picture{p.pictures === 1 ? "" : "s"} in the post (not shown here)</span>}
          </p>
        </article>
      ))}
    </div>
  );
}

/** /schools: each school's Five in short, linking to the school page. Simple shows the top two lines, Research all five. */
export function FiveTeasers({ schools, fives, research }: { schools: { id: string; short: string; regional?: boolean }[];
  fives: Map<string, SchoolFive>; research: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {schools.map((s) => {
        const f = fives.get(s.id);
        const lines = (f?.items ?? []).slice(0, research ? 5 : 2);
        return (
          <div key={s.id} className="rounded-2xl border border-stone-200 bg-white p-4">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900">
              <Icon name={s.regional ? "GraduationCap" : "School"} size={16} className="text-[var(--brand)]" />
              <Link href={`/schools/${s.id}#this-week`} className="hover:underline">The {s.short} Five</Link>
            </h3>
            {lines.length ? (
              <ul className="mt-2 space-y-1.5">
                {lines.map((it, i) => {
                  const k = POST_KIND[it.kind] ?? POST_KIND.reminder;
                  return (
                    <li key={i} className="flex gap-2 text-sm text-stone-800">
                      <Icon name={k.icon} size={15} className="mt-0.5 shrink-0 text-stone-500" label={k.label} />
                      <span><span className="text-xs font-medium text-stone-500">{FIVE_SLOT[it.slot]}:</span> {it.text}</span>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="mt-2 text-sm text-stone-500">Nothing new in the last two weeks.</p>}
            {f?.notes.map((n) => <p key={n} className="mt-1 flex items-center gap-1.5 text-xs text-stone-500"><Icon name="CircleDashed" size={13} />{n}</p>)}
            <Link href={`/schools/${s.id}#this-week`} className="mt-2 inline-block text-xs text-[var(--brand)] hover:underline">
              {research ? "Sources and every newsletter item" : `All five, with sources`} →
            </Link>
          </div>
        );
      })}
    </div>
  );
}

/** /schools for a family that picked its schools: their Fives merged into one list, each line marked with its schools. */
export function YourFiveCard({ items, names, notes, research }: { items: YourFiveItem[]; names: Record<string, string>;
  notes: string[]; research: boolean }) {
  const all = Object.keys(names).length;
  return (
    <div className="rounded-2xl border border-stone-200 bg-white px-5 py-4">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
        <Icon name="Newspaper" size={18} className="text-[var(--brand)]" />Your Five<FiveHelp />
      </h3>
      <p className="text-xs text-stone-500">This week at {Object.values(names).join(", ").replace(/, ([^,]*)$/, " and $1")}{all > 1 ? ", merged: a line that applies to several of your schools shows once" : ""}.</p>
      {items.length ? (
        <ol className="divide-y divide-stone-100">
          {items.map((it, i) => (
            <FiveRow key={i} it={it} research={research} from="/schools"
              badges={all > 1 ? (it.schools.length === all ? ["All your schools"] : it.schools.map((s) => names[s] ?? s)) : undefined} />
          ))}
        </ol>
      ) : (
        <p className="py-3 text-sm text-stone-600">Nothing new from your schools in the last two weeks.</p>
      )}
      {notes.map((n) => (
        <p key={n} className="mt-1 flex items-center gap-1.5 text-xs text-stone-500"><Icon name="CircleDashed" size={13} />{n}</p>
      ))}
    </div>
  );
}
