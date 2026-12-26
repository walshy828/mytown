import Link from "next/link";
import { FoldLine } from "@/components/fold";
import { Help } from "@/components/help";
import { PickOne } from "@/components/pick-one";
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

/** A Five at a glance: slot, date and the line itself. Research links each line to the words it rests on. */
function FiveLines({ items, research, from, names, full = false }: { items: (FiveItem & { schools?: string[] })[]; research: boolean; from: string; names?: Record<string, string>;
  /** On the school's own page: whole lines, each with its link. */ full?: boolean }) {
  const all = Object.keys(names ?? {}).length;
  return (
    <ul className="divide-y divide-stone-100">
      {items.map((it, i) => {
        const k = POST_KIND[it.kind] ?? POST_KIND.reminder, w = when(it), s = it.source;
        const who = names && all > 1 && it.schools ? (it.schools.length === all ? "All your schools" : it.schools.map((x) => names[x] ?? x).join(", ")) : null;
        return (
          <li key={i} className="flex gap-2.5 py-2">
            <Icon name={k.icon} size={16} className="mt-0.5 shrink-0 text-[var(--brand)]" label={k.label} />
            <div className="min-w-0 text-sm leading-snug">
              <p className="text-xs text-stone-500"><span className="font-semibold text-stone-700">{FIVE_SLOT[it.slot]}</span>{w ? ` · ${w}` : ""}{who ? ` · ${who}` : ""}</p>
              <p className={`text-stone-800 ${research || full ? "" : "line-clamp-2"}`}>{it.text}{" "}
                {(research || full) && ("topic_id" in s ? <Link href={`/topics/${s.topic_id}`} className={linkCls}>Topic page</Link>
                  : <Link href={quoteHref(s.document_id, s.quote, from)} className={linkCls}>Read it</Link>)}
                {full && "link" in s && s.link && <> <a href={s.link} target="_blank" rel="noreferrer" className={linkCls}>Link in the post</a></>}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * /schools, first screen: this week at one school at a time (PickOne), so five schools take the room of one. A family
 * that picked its schools opens on "Yours", their Fives merged.
 */
export function SchoolWeek({ schools, fives, mine, yours, names, research, picker, className = "" }: {
  schools: { id: string; short: string; regional?: boolean }[]; fives: Map<string, SchoolFive>; mine: string[]; yours: YourFiveItem[];
  names: Record<string, string>; research: boolean; picker: React.ReactNode; className?: string;
}) {
  const none = (name: string) => <p className="py-3 text-sm text-stone-600">Nothing new from {name} in the last two weeks.</p>;
  const choices = schools.map((s) => {
    const f = fives.get(s.id);
    return {
      id: s.id, tab: s.short,
      panel: (
        <div className="pt-1">
          {f?.items.length ? <FiveLines items={f.items} research={research} from="/schools" /> : none(s.short)}
          {f?.notes.map((n) => <p key={n} className="mb-1 flex items-center gap-1.5 text-xs text-stone-500"><Icon name="CircleDashed" size={13} className="shrink-0" />{n}</p>)}
          <Link href={`/schools/${s.id}`} className="inline-block py-1 text-sm text-[var(--brand)] hover:underline">All about {s.short} →</Link>
        </div>
      ),
    };
  });
  if (mine.length) choices.unshift({ id: "yours", tab: "Yours", panel: (
    <div className="pt-1">{yours.length ? <FiveLines items={yours} research={research} from="/schools" names={names} /> : none("your schools")}</div>
  ) });
  return (
    <section id="this-week" data-tour="schools" aria-labelledby="week-title" className={`flex scroll-mt-28 flex-col rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5 md:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5">
          <h2 id="week-title" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]"><Icon name="Newspaper" size={18} className="text-[var(--brand)]" />This week at school</h2>
          <p className="text-xs text-stone-500">From the newsletters</p>
        </div>
        <FiveHelp />
      </div>
      <div className="flex-1 px-4 pt-2 md:px-5">
        <PickOne key={mine.join()} label="School" look="names" start={mine.length ? "yours" : schools[0]?.id ?? ""} choices={choices} />
      </div>
      <div className="border-t border-stone-100 px-4 py-2 md:px-5">
        <FoldLine line={<span className="text-sm font-medium text-[var(--brand)]">{mine.length ? "Change your schools" : "Pick your family's schools to see one merged list"}</span>}>{picker}</FoldLine>
      </div>
    </section>
  );
}

/** A school's own page, first screen: its Five for the week, every line whole. The same card as on /schools, without the choice. */
export function OneSchoolWeek({ id, short, five, className = "" }: { id: string; short: string; five: SchoolFive | null; className?: string }) {
  return (
    <section id="this-week" aria-labelledby="week-title" className={`flex scroll-mt-28 flex-col rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5 md:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5">
          <h2 id="week-title" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]"><Icon name="Newspaper" size={18} className="text-[var(--brand)]" />This week at {short}</h2>
          <p className="text-xs text-stone-500">From the newsletters</p>
        </div>
        <FiveHelp />
      </div>
      <div className="flex-1 px-4 pt-1 md:px-5">
        {five?.items.length ? <FiveLines items={five.items} research={false} full from={`/schools/${id}`} />
          : <p className="py-3 text-sm text-stone-600">Nothing new from {short} in the last two weeks.</p>}
        {five?.notes.map((n) => <p key={n} className="mb-1 flex items-center gap-1.5 text-xs text-stone-500"><Icon name="CircleDashed" size={13} className="shrink-0" />{n}</p>)}
      </div>
      <p className="flex items-center justify-between gap-3 border-t border-stone-100 px-4 py-2 text-xs text-stone-500 md:px-5">
        <span>{five ? `Week of ${monthDay(five.week_start)}` : ""}</span>
        <a href={`/schools/feed/${id}`} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="Rss" size={12} />RSS feed</a>
      </p>
    </section>
  );
}

/** Research: why each of this week's lines was picked, with the words it rests on. */
export function FiveWhy({ five }: { five: SchoolFive }) {
  return (
    <ul className="space-y-2 text-sm text-stone-700">
      {five.items.map((it, i) => (
        <li key={i}><span className="font-medium text-stone-900">{FIVE_SLOT[it.slot]}:</span> {it.text} <span className="text-stone-500">{it.why}.
          {"quote" in it.source && <> The newsletter says: “{it.source.quote}” <a href={it.source.url} target="_blank" rel="noreferrer" className={linkCls}>Original post</a></>}</span></li>
      ))}
    </ul>
  );
}
