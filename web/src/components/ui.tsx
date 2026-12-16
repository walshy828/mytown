import Link from "next/link";
import type { Decision } from "@/lib/data";
import { Help } from "@/components/help";

export const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) =>
  new Date(d.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", opts);

export const fmtLong = (d: string) => fmtDate(d, { weekday: "long", month: "long", day: "numeric" });

export { usd } from "@/lib/fmt";

export const daysUntil = (d: string) => Math.round((new Date(d + "T12:00:00").getTime() - Date.now()) / 86_400_000);

/**
 * Every section page's top: title and a short intro on the left, the section's search (and any actions) on the right on
 * wide screens, stacked under the intro on phones. Kept short so the page's content starts above the fold.
 */
export function PageHeader({ title, intro, search, children }: {
  title: React.ReactNode; intro?: React.ReactNode; search?: React.ReactNode; children?: React.ReactNode;
}) {
  const side = search || children;
  return (
    <div className={`mb-5 grid gap-x-8 gap-y-3 ${side ? "lg:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] lg:items-end" : ""}`}>
      <div className="min-w-0 max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {intro && <p className="mt-1 text-sm leading-relaxed text-stone-600">{intro}</p>}
      </div>
      {side && <div className="flex flex-wrap items-center gap-3 lg:justify-end [&>form]:min-w-0 [&>form]:flex-1">{search}{children}</div>}
    </div>
  );
}

export function Section({ title, action, children, className = "", id }: { id?: string; title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={`${className} scroll-mt-28`}>
      <div className="mb-3 flex items-baseline justify-between gap-3 border-b border-stone-200 pb-1">
        <h2 className="text-lg font-semibold text-[var(--brand)]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-lg border border-stone-200 bg-white p-4 ${className}`}>{children}</div>;
}

/**
 * A small label. Tones mean the same thing everywhere (docs/visual-language.md §3c, STATUS in lib/visual.ts):
 * red = urgent/trouble, amber = needs attention/soon, green = done/good, sky = under way/upcoming, stone = quiet/neutral,
 * brand = emphasis that isn't a status (the Five, must-read). Money uses MoneyTag, a Select Board goal GoalTag.
 */
export function Badge({ children, tone = "stone" }: { children: React.ReactNode; tone?: BadgeTone }) {
  const cls = {
    stone: "bg-stone-100 text-stone-700", red: "bg-red-50 text-red-800", green: "bg-emerald-50 text-emerald-800",
    amber: "bg-amber-50 text-amber-900", sky: "bg-sky-50 text-sky-800", brand: "bg-[var(--brand)]/10 text-[var(--brand-ink)] font-medium",
  }[tone];
  return <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${cls}`}>{children}</span>;
}
export type BadgeTone = "stone" | "red" | "green" | "amber" | "sky" | "brand";

// Must know is emphasis, not trouble; money is not "done", so neither borrows red or green.
export const CATEGORY: Record<string, { label: string; tone: BadgeTone }> = {
  must_know: { label: "Must know", tone: "brand" },
  money: { label: "Money", tone: "stone" },
  attention: { label: "Being discussed", tone: "stone" },
  nice: { label: "Good to know", tone: "stone" },
};

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-stone-300 px-4 py-3 text-sm text-stone-500">{children}</p>;
}

export function Loading() {
  return <p className="text-sm text-stone-400">Loading…</p>;
}

export function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="text-sm text-[var(--brand)] hover:underline">{children} →</Link>;
}

export function DecisionNext({ d }: { d: Decision }) {
  if (!d.next_step && !d.decide_by) return null;
  return (
    <span>
      {d.next_step}
      {d.decided_by_body ? ` — ${d.decided_by_body}` : ""}
      {d.decide_by ? `, by ${fmtDate(d.decide_by, { month: "short", day: "numeric", year: "numeric" })}` : ""}
    </span>
  );
}

export function Stat({ label, value, note, href, help, helpAlign }: {
  label: string; value: React.ReactNode; note?: React.ReactNode; href?: string; help?: React.ReactNode; helpAlign?: "left" | "right";
}) {
  const inner = (
    <>
      <p className="text-sm text-stone-500">{label}{help && <Help label={`About ${label}`} align={helpAlign}>{help}</Help>}</p>
      <p className="mt-1 text-2xl font-semibold text-stone-900">{value}</p>
      {note && <p className="mt-0.5 text-xs text-stone-500">{note}</p>}
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-lg border border-stone-200 bg-white p-4 hover:border-stone-300">{inner}</Link>
  ) : (
    <div className="rounded-lg border border-stone-200 bg-white p-4">{inner}</div>
  );
}
