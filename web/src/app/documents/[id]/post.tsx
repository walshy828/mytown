import Link from "next/link";
import { FoldLine } from "@/components/fold";
import { SideWindow } from "@/components/original-link";
import { Icon, StatusPill } from "@/components/visual";
import type { DocumentRead } from "@/lib/data";
import { dayOf } from "@/lib/dates";
import { excerptFor, Mark, quoteSpans } from "@/lib/highlight";
import { originalOf } from "@/lib/original";
import { getPostItems, quoteHref, type PostItem } from "@/lib/school-news";
import { getSchoolsPlan } from "@/lib/schools";
import { getView } from "@/lib/view";
import { POST_KIND } from "@/lib/visual";

/**
 * A school newsletter in the reader. We summarize these posts and don't republish them, so the page is a short path
 * from our words to the school's: 1 what our summary says, 2 the passage behind it (students' names masked),
 * 3 the original, opened at those words. Without a quote it lists what we took from the post.
 */
export async function PostReader({ doc, quote, from }: { doc: DocumentRead; quote: string | null; from: { href: string; label: string } | null }) {
  const [items, view] = await Promise.all([getPostItems(doc.id), getView()]);
  const page = doc.pages[0], mask = doc.mask_names ?? [];
  const item = quote ? items.find((i) => i.quote.slice(0, 300).trim() === quote) : undefined;
  // Only passages our own summary lines quote: any other ?q= would let anyone page through a post we don't republish.
  const shown = item ? excerptFor(page.text, quote, mask) : null;
  const rest = items.filter((i) => i !== item && i.kind !== "reminder");
  const original = originalOf(doc, page, quote);
  const school = getSchoolsPlan()?.schools.find((s) => s.id === doc.school);
  const whose = school ? `${school.short} newsletter` : doc.school === "district" ? "Superintendent's letter" : "School newsletter";
  const site = school ? `${school.short}'s website` : doc.school === "district" ? "the district's website" : "the school's website";
  const back = from?.href.split("#")[0];

  return (
    <article className="space-y-6">
      <header>
        <Link href={from?.href ?? "/schools"} className="text-sm text-stone-500 hover:underline">← Back to {from?.label ?? "Schools"}</Link>
        <p className="mt-3 flex flex-wrap items-center gap-x-1.5 text-sm text-stone-600">
          <Icon name="Newspaper" size={16} className="text-[var(--brand)]" />
          <span className="font-medium text-stone-800">{whose}</span>{doc.posted_on && <span>· Posted {dayOf(doc.posted_on)}</span>}
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-[var(--brand-ink)] md:text-3xl">{doc.title ?? "Newsletter"}</h1>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
        <div className="space-y-6">
          {quote && item && <Step n={1} title="Our summary says"><SummaryLine item={item} /></Step>}
          {quote && (
            <Step n={item ? 2 : 1} title="The newsletter's own words">
              {shown != null ? <Passage text={shown} quote={quote} link={item?.link ?? null} />
                : <p className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-700">These words aren&apos;t in the copy we hold. The school may have changed the post since, so check the original.</p>}
            </Step>
          )}
          {!quote && <Others items={rest} from={back} open title="What we took from this newsletter" />}
        </div>

        <Step n={quote ? (item ? 3 : 2) : null} title="See it in the original">
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex gap-4">
              <PostMap text={page.text} quote={quote} href={original.href} />
              <div className="min-w-0 flex-1 text-sm text-stone-700">
                {original.lands === "words" ? (
                  <>
                    <p className="font-medium text-stone-900">{placeOf(page.text, quote!)}</p>
                    <p className="mt-1.5">The link goes to {site}, scrolls to the passage and marks it.</p>
                  </>
                ) : <p>The whole newsletter, with its pictures and links, is on {site}.</p>}
              </div>
            </div>
            <div className="mt-4 space-y-2">
              <a href={original.href} target="_blank" rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand)] px-4 py-2.5 text-center font-medium text-white hover:bg-[var(--brand-ink)]">
                <Icon name="ExternalLink" size={17} />{original.lands === "words" ? "Go to this passage" : "Open the newsletter"}
              </a>
              <SideWindow href={original.href}
                className="hidden w-full items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 lg:flex" />
            </div>
            <p className="mt-3 text-xs text-stone-500">
              {original.lands === "words" && <>If your browser opens it at the top instead, search the page for the marked words. </>}
              {doc.parentsquare_url && <a href={doc.parentsquare_url} target="_blank" rel="noreferrer" className="text-[var(--brand)] underline decoration-stone-300">Also on ParentSquare (parents sign in)</a>}
            </p>
          </div>
        </Step>
      </div>

      {quote && <Others items={rest} from={back} open={view === "research"} title="Also in this newsletter" />}
      <p className="text-xs text-stone-500">We show only the lines around a quoted passage, with students&apos; names left out.</p>
    </article>
  );
}

function Step({ n, title, children }: { n: number | null; title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 font-semibold text-stone-900">
        {n != null && <span aria-hidden className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] text-xs text-white">{n}</span>}
        {title}
      </h2>
      {children}
    </section>
  );
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function When({ item }: { item: PostItem }) {
  const d = item.due_date ?? item.event_date;
  if (!d) return null;
  const days = Math.round((Date.parse(d) - Date.parse(today())) / 86_400_000);
  const kind = days < 0 ? "quiet" : item.due_date && days <= 14 ? "attention" : "active";
  return <StatusPill kind={kind} icon="CalendarDays">{item.due_date ? (days < 0 ? "Was due " : "Due ") : ""}{dayOf(d)}</StatusPill>;
}

function SummaryLine({ item }: { item: PostItem }) {
  const k = POST_KIND[item.kind] ?? POST_KIND.reminder;
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-600">
        <span className="inline-flex items-center gap-1.5"><Icon name={k.icon} size={16} className="text-[var(--brand)]" />{k.label}</span>
        <When item={item} />
      </p>
      <p className="mt-1.5 text-stone-900">{item.text}</p>
    </div>
  );
}

const HEADING = (l: string) => l.length < 60 && (/:$/.test(l) || (!/[.!?,;\d]/.test(l) && l.split(" ").length <= 8));

/** The passage as paragraphs: the ones holding the quoted words in full ink with the words marked, their neighbors quieter. */
function Passage({ text, quote, link }: { text: string; quote: string; link: string | null }) {
  const spans = quoteSpans(text, quote);
  const lines: { at: number; s: string }[] = [];
  let at = 0;
  for (const s of text.split("\n")) { lines.push({ at, s }); at += s.length + 1; }
  let host: string | null = null;
  try { host = link && /^https?:/.test(link) ? new URL(link).hostname.replace(/^www\./, "") : null; } catch { /* not a link */ }
  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
      <blockquote className="space-y-3 px-3 py-5 text-[17px] leading-7 md:px-5">
        {lines.map(({ at, s }) => {
          const t = s.replace(/\u200b/g, "").trim();
          if (!t) return null;
          if (t === "…") return <p key={at} aria-label="Part of the newsletter left out" className="px-4 text-stone-400">⋯</p>;
          if (t === "[picture]") return <p key={at} className="flex items-center gap-1.5 px-4 text-sm text-stone-500"><Icon name="Image" size={15} />Picture in the newsletter</p>;
          const hits = spans.filter(([a, b]) => a < at + s.length && b > at);
          if (!hits.length) return <p key={at} className={`border-l-4 border-transparent px-4 ${HEADING(t) ? "font-semibold text-stone-700" : "text-stone-500"}`}>{t}</p>;
          const out: React.ReactNode[] = [];
          let last = 0;
          for (const [a, b] of hits) {
            const x = Math.max(last, a - at), y = Math.min(s.length, b - at);
            if (y <= x) continue;
            out.push(s.slice(last, x), <Mark key={x}>{s.slice(x, y)}</Mark>);
            last = y;
          }
          return <p key={at} className="border-l-4 border-amber-400 px-4 text-stone-900">{out}{s.slice(last)}</p>;
        })}
      </blockquote>
      {host && (
        <p className="border-t border-stone-100 px-4 py-2.5 text-sm md:px-6">
          <a href={link!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[var(--brand)] hover:underline">
            <Icon name="ExternalLink" size={15} />Link given in the newsletter ({host})
          </a>
        </p>
      )}
    </div>
  );
}

const COLS = 80, PICTURE_ROWS = 7;

/** The post as rows of text, to draw it small and say where the quote sits. Each row: how full it is and if it's marked. */
function rowsOf(text: string, quote: string | null) {
  const spans = quote ? quoteSpans(text, quote) : [];
  const rows: { w: number; hit: boolean; picture?: boolean }[] = [];
  let at = 0;
  for (const s of text.split("\n")) {
    if (s.trim() === "[picture]") rows.push({ w: 1, hit: false, picture: true }, ...Array.from({ length: PICTURE_ROWS - 1 }, () => ({ w: 0, hit: false })));
    else if (s.trim()) {
      for (let c = 0; c < s.length; c += COLS) {
        const a = at + c, b = Math.min(at + s.length, a + COLS);
        rows.push({ w: (b - a) / COLS, hit: spans.some(([x, y]) => x < b && y > a) });
      }
      rows.push({ w: 0, hit: false });
    }
    at += s.length + 1;
  }
  return rows;
}

function placeOf(text: string, quote: string): string {
  const rows = rowsOf(text, quote);
  const f = rows.findIndex((r) => r.hit) / Math.max(1, rows.length);
  // Coarse on purpose: pictures take more room on the school's page than we can know.
  return f < 0.2 ? "Near the top of the newsletter" : f < 0.8 ? "Partway down the newsletter" : "Near the end of the newsletter";
}

/** The whole post as grey lines with the passage in amber: shows where it sits without republishing a word. */
function PostMap({ text, quote, href }: { text: string; quote: string | null; href: string }) {
  const rows = rowsOf(text, quote);
  const H = Math.max(rows.length * 2 + 8, 60);
  return (
    <a href={href} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden className="shrink-0">
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="w-24 rounded border border-stone-300 bg-white shadow-sm hover:border-[var(--brand)]"
        style={{ height: Math.min(240, Math.max(110, H * 0.96)) }}>
        {rows.map((r, i) => r.picture
          ? <rect key={i} x={24} y={4 + i * 2} width={52} height={PICTURE_ROWS * 2 - 3} className="fill-stone-200" />
          : r.w > 0 && !r.hit && <rect key={i} x={9} y={4 + i * 2} width={82 * r.w} height={1} className="fill-stone-300" />)}
        {rows.map((r, i) => r.hit && <rect key={i} x={4} y={2.5 + i * 2} width={92} height={4} className="fill-amber-400" />)}
      </svg>
    </a>
  );
}

function Others({ items, from, open, title }: { items: PostItem[]; from?: string; open: boolean; title: string }) {
  if (!items.length) return null;
  return (
    <FoldLine open={open} line={<span className="font-semibold text-[var(--brand)]">{title} ({items.length})</span>}>
      <ul className="mt-2 divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
        {items.map((i) => {
          const k = POST_KIND[i.kind] ?? POST_KIND.reminder;
          return (
            <li key={i.id}>
              <Link href={quoteHref(i.document_id, i.quote, from).replace(/#hl$/, "")} className="flex items-start gap-3 px-4 py-3 text-sm hover:bg-stone-50">
                <Icon name={k.icon} size={16} className="mt-0.5 text-[var(--brand)]" label={k.label} />
                <span className="min-w-0 flex-1 text-stone-800">{i.text}</span>
                <Icon name="ChevronRight" size={16} className="mt-0.5 text-stone-400" />
              </Link>
            </li>
          );
        })}
      </ul>
    </FoldLine>
  );
}
