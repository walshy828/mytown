import { citeHref } from "@/lib/source";
import Link from "next/link";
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
  return <Link href={href} className="whitespace-nowrap text-xs text-stone-500 underline decoration-stone-300 hover:text-stone-700">{text}</Link>;
}

/** A horizontal bar with its number beside it. `value` over `max`; an optional second part (e.g. committed) is lighter. */
export function Bar({ value, max, part, label, note, tone = "brand" }: {
  value: number; max: number; part?: number; label: React.ReactNode; note?: React.ReactNode; tone?: "brand" | "muted";
}) {
  const w = Math.max(0.5, Math.min(100, (value / Math.max(max, 1)) * 100));
  const pw = part ? Math.min(100 - w, (part / Math.max(max, 1)) * 100) : 0;
  return (
    <div className="grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-3 text-sm sm:grid-cols-[minmax(0,15rem)_1fr]">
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
export function Column({ title, tone, items }: { title: string; tone: keyof typeof LIST_TONE; items: { text: string; cite?: Cite }[] }) {
  const c = LIST_TONE[tone];
  return (
    <div className={`rounded-2xl border border-t-4 border-stone-200 ${c.bar} bg-white p-5`}>
      <h3 className={`flex items-center gap-2 text-lg font-semibold ${c.title}`}><Icon name={c.icon} size={18} />{title}</h3>
      <ul className="mt-3 space-y-3 text-sm leading-relaxed text-stone-700">
        {items.map((x, i) => (
          <li key={i} className="flex gap-2"><span aria-hidden className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${c.dot}`} /><span><Rich>{x.text}</Rich> <Src c={x.cite} /></span></li>
        ))}
      </ul>
    </div>
  );
}
