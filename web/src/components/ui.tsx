import Link from "next/link";
import type { Decision } from "@/lib/data";
import { Help } from "@/components/help";

export const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) =>
  new Date(d.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", opts);

export const fmtLong = (d: string) => fmtDate(d, { weekday: "long", month: "long", day: "numeric" });

export const usd = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "")}M`
    : a >= 1e4 ? `$${Math.round(a / 1e3)}K` : `$${a.toLocaleString("en-US")}`;
  return n < 0 ? `−${s}` : s;
};

export const daysUntil = (d: string) => Math.round((new Date(d + "T12:00:00").getTime() - Date.now()) / 86_400_000);

export function PageHeader({ title, intro, children }: { title: string; intro?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {intro && <p className="mt-1 text-stone-600">{intro}</p>}
      </div>
      {children}
    </div>
  );
}

export function Section({ title, action, children, className = "" }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={className}>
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

export function Badge({ children, tone = "stone" }: { children: React.ReactNode; tone?: "stone" | "red" | "green" | "amber" | "sky" }) {
  const cls = {
    stone: "bg-stone-100 text-stone-700", red: "bg-red-50 text-red-800", green: "bg-emerald-50 text-emerald-800",
    amber: "bg-amber-50 text-amber-900", sky: "bg-sky-50 text-sky-800",
  }[tone];
  return <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${cls}`}>{children}</span>;
}

export const CATEGORY: Record<string, { label: string; tone: "red" | "green" | "amber" | "stone" }> = {
  must_know: { label: "Must know", tone: "red" },
  money: { label: "Money", tone: "green" },
  attention: { label: "Getting attention", tone: "amber" },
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
