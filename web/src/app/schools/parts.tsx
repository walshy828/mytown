import { citeHref } from "@/lib/source";
import Link from "next/link";
import { More } from "@/components/more";
import { Rich } from "@/components/rich";
import { Icon } from "@/components/visual";
import type { Cite } from "@/lib/schools";
import type { IconName } from "@/lib/visual";

export const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
export const millions = (n: number, d = 1) => `$${(n / 1e6).toFixed(d)}M`;
export const shortDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** A small source link: "packet p. 53" or "School Committee, Nov 9". Never the only place a fact lives. */
export function Src({ c, children }: { c?: Cite; children?: React.ReactNode }) {
  if (!c?.url && !c?.doc && !c?.meeting) return null;
  const text = children ?? (c.doc ? `${c.date ? `${shortDate(c.date)} packet` : "Document"}${c.page ? `, p. ${c.page}` : ""}`
    : c.date && c.label ? c.label.replace(c.date, shortDate(c.date)) : c.label);
  // Cited pages open in the site's reader (the page jump works on phones); meetings on their own page.
  const href = c.doc ? citeHref({ doc: c.doc, page: c.page }) : c.meeting ? citeHref({ meeting: c.meeting })
    : c.url!.startsWith("http") ? citeHref({ url: c.url!, page: c.page }) : c.url!;
  return <Link href={href} className="sm:whitespace-nowrap text-xs text-stone-500 underline decoration-stone-300 hover:text-stone-700">{text}</Link>;
}

/** A horizontal bar with its number beside it. `value` over `max`; an optional second part (e.g. committed) is lighter. */
export function Bar({ value, max, part, label, note, tone = "brand" }: {
  value: number; max: number; part?: number; label: React.ReactNode; note?: React.ReactNode; tone?: "brand" | "muted";
}) {
  const w = Math.max(0.5, Math.min(100, (value / Math.max(max, 1)) * 100));
  const pw = part ? Math.min(100 - w, (part / Math.max(max, 1)) * 100) : 0;
  return (
    <div className="grid items-center gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      <div className="text-stone-700">{label}</div>
      <div className="flex items-center gap-2">
        <div className="relative h-3.5 flex-1 overflow-hidden rounded-sm bg-stone-100">
          <div className={`absolute inset-y-0 left-0 rounded-sm ${tone === "brand" ? "bg-[#2a78d6]" : "bg-stone-400"}`} style={{ width: `${w}%` }} />
          {pw > 0 && <div className="absolute inset-y-0 rounded-sm bg-[#2a78d6]/35" style={{ left: `${w}%`, width: `${pw}%` }} />}
        </div>
        <div className="w-28 shrink-0 text-right tabular-nums text-stone-800">{note ?? money(value)}</div>
      </div>
    </div>
  );
}

/** A key figure with an icon and a word (never an icon alone). */
export function Figure({ icon, label, value, note, href }: { icon: IconName; label: string; value: React.ReactNode; note?: React.ReactNode; href?: string }) {
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500"><Icon name={icon} size={14} className="text-[var(--brand)]" />{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">{value}</div>
      {note && <div className="mt-0.5 text-xs leading-snug text-stone-500">{note}</div>}
    </>
  );
  return href
    ? <Link href={href} className="block rounded-lg border border-stone-200 bg-white px-4 py-3 hover:border-stone-300">{body}</Link>
    : <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">{body}</div>;
}

/** The three time frames of the money story, as a small label above each block. */
export function Frame({ icon, kicker, title, children, id }: { icon: IconName; kicker: string; title: string; children: React.ReactNode; id?: string }) {
  return (
    <div id={id} className="scroll-mt-20 rounded-2xl border border-stone-200 bg-white p-5">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500"><Icon name={icon} size={14} />{kicker}</p>
      <h3 className="mt-1 text-xl font-semibold text-stone-900">{title}</h3>
      <div className="mt-4">{children}</div>
    </div>
  );
}

const LIST_TONE = {
  red: { bar: "border-t-red-700", title: "text-red-900", dot: "bg-red-700", icon: "TriangleAlert" as IconName },
  green: { bar: "border-t-emerald-700", title: "text-emerald-900", dot: "bg-emerald-700", icon: "Sprout" as IconName },
};

/** Risks / opportunities, the same look as on topic pages. */
export function Column({ title, tone, items, research = true }: { title: string; tone: keyof typeof LIST_TONE; items: { text: string; cite?: Cite }[];
  /** Simple shows the first two and no sources. */ research?: boolean }) {
  const c = LIST_TONE[tone];
  const rows = (list: typeof items) => list.map((x, i) => (
    <li key={i} className="flex gap-2"><span aria-hidden className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${c.dot}`} /><span><Rich>{x.text}</Rich> {research && <Src c={x.cite} />}</span></li>
  ));
  const first = research ? items : items.slice(0, 2);
  return (
    <div className={`rounded-2xl border border-t-4 border-stone-200 ${c.bar} bg-white p-5`}>
      <h3 className={`flex items-center gap-2 text-lg font-semibold ${c.title}`}><Icon name={c.icon} size={18} />{title}</h3>
      <ul className="mt-3 space-y-3 text-sm leading-relaxed text-stone-700">
        {rows(first)}
      </ul>
      <More count={items.length - first.length} noun="">
        <ul className="space-y-3 text-sm leading-relaxed text-stone-700">{rows(items.slice(first.length))}</ul>
      </More>
    </div>
  );
}

/** Stands in for Src in Simple, which shows no source links (docs/visual-language.md §9). */
export const NoSrc = (_: { c?: Cite; children?: React.ReactNode }) => null;

/**
 * One chapter of a long page: the question as its heading, the answer in a sentence or two, then a picture and folds
 * with the detail (docs/visual-language.md §13).
 */
export function Chapter({ id, title, answer, children }: { id: string; title: string; answer: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-label={title} className="scroll-mt-28">
      <h2 className="font-display text-xl font-semibold tracking-tight text-[var(--brand-ink)] md:text-2xl">{title}</h2>
      <p className="mb-4 mt-1 max-w-3xl leading-relaxed text-stone-700">{answer}</p>
      {children}
    </section>
  );
}

/** A white card with a small heading, the picture of a chapter. */
export function Panel({ icon, title, note, children, id }: { icon: IconName; title: React.ReactNode; note?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <div id={id} className="min-w-0 scroll-mt-28 rounded-2xl border border-stone-200 bg-white p-4 md:p-5">
      <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name={icon} size={16} className="shrink-0 text-[var(--brand)]" />{title}</h3>
      {note && <p className="mt-0.5 text-sm text-stone-500">{note}</p>}
      <div className="mt-3">{children}</div>
    </div>
  );
}

/** A headline number small enough that four or five share one row; two to a row on a phone. */
export function Stat({ icon, label, value, note, href }: { icon: IconName; label: string; value: React.ReactNode; note: React.ReactNode; href: string }) {
  return (
    <a href={href} className="block h-full min-w-0 bg-white px-3.5 py-2.5 hover:bg-stone-50">
      <span className="flex items-center gap-1.5 text-xs font-medium text-stone-500"><Icon name={icon} size={13} className="shrink-0 text-[var(--brand)]" /><span className="truncate">{label}</span></span>
      <span className="block font-display text-xl font-semibold leading-tight tabular-nums text-[var(--brand-ink)] md:text-2xl">{value}</span>
      <span className="block text-xs leading-snug text-stone-600">{note}</span>
    </a>
  );
}

/** Southborough beside the state on one measure: two bars on one scale, the number beside each. */
export function Versus({ icon, label, year, home, state, fmt, rank, name = "Southborough" }: { icon: IconName; label: string; year: string; home: number; state?: number; fmt: (n: number) => string; rank?: string;
  /** Whose number `home` is. */ name?: string }) {
  const max = Math.max(home, state ?? 0, 0.01);
  const row = (name: string, v: number, strong: boolean) => (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)_4.25rem] items-center gap-2 text-sm">
      <span className={strong ? "font-medium text-stone-900" : "text-stone-600"}>{name}</span>
      <span aria-hidden className="h-3 overflow-hidden rounded-sm bg-stone-100"><span className={`block h-full rounded-sm ${strong ? "bg-[var(--brand)]" : "bg-[var(--brand)]/35"}`} style={{ width: `${(v / max) * 100}%` }} /></span>
      <span className={`text-right tabular-nums ${strong ? "font-semibold text-stone-900" : "text-stone-600"}`}>{fmt(v)}</span>
    </div>
  );
  return (
    <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4">
      <p className="flex items-center gap-2 font-medium text-stone-900"><Icon name={icon} size={16} className="shrink-0 text-[var(--brand)]" />{label}<span className="ml-auto text-xs font-normal text-stone-500">{year}</span></p>
      <div className="mt-2.5 space-y-1.5">{row(name, home, true)}{state !== undefined && row("State", state, false)}</div>
      {rank && <p className="mt-2 text-xs text-stone-500">{rank}</p>}
    </div>
  );
}

/** Which class-size target covers a grade ("K-2" covers K, 1 and 2). */
export function targetFor(targets: { grades: string; range: string }[], grade: string) {
  const order = ["K", "1", "2", "3", "4", "5", "6", "7", "8"], i = order.indexOf(grade);
  for (const t of targets) {
    const [a, b] = t.grades.split("-").map((g) => order.indexOf(g.trim()));
    if (i >= a && i <= b) {
      const [lo, hi] = t.range.split("-").map(Number);
      return { lo, hi, range: t.range };
    }
  }
  return null;
}
