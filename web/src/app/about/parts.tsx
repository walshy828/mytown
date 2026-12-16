import Link from "next/link";
import { Icon, StatusPill } from "@/components/visual";
import { Card } from "@/components/ui";
import { Term } from "@/components/help";
import { tidyVoteText, VOTE_KIND, voteDate, type Prop25Vote } from "@/lib/databank";
import type { MovingTopic, ThenNow } from "@/lib/town-numbers";

/** One format for every dollar figure in these tables: "$34.0M", "$757K", so columns compare at a glance. */
const usd = (n: number) => { const a = Math.abs(n); return a >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`; };

/** One neutral ramp (not status colors): the biggest slice darkest. Every slice also carries its name and percent in the legend. */
const RAMP = ["#1f3a5f", "#3d5a80", "#5b7ea6", "#7f9dbf", "#a3b9d1", "#c4d2e1", "#dde5ee"];

/** One year's split as a single 100% bar with a legend of name, dollars and share. */
export function ShareBar({ title, subtitle, items }: { title: string; subtitle?: string; items: { label: string; value: number }[] }) {
  const sorted = [...items].filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const total = sorted.reduce((s, i) => s + i.value, 0);
  if (!total) return null;
  return (
    <Card>
      <p className="font-medium text-stone-900">{title}</p>
      {subtitle && <p className="text-xs text-stone-500">{subtitle}</p>}
      <div className="mt-3 flex h-6 w-full overflow-hidden rounded" role="img" aria-label={`${title}: ${sorted.map((i) => `${i.label} ${Math.round((100 * i.value) / total)}%`).join(", ")}`}>
        {sorted.map((i, k) => (
          <div key={i.label} style={{ width: `${(100 * i.value) / total}%`, background: RAMP[k % RAMP.length] }} title={`${i.label}: ${usd(i.value)} (${Math.round((100 * i.value) / total)}%)`} />
        ))}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {sorted.map((i, k) => (
          <li key={i.label} className="flex items-center gap-2">
            <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: RAMP[k % RAMP.length] }} />
            <span className="flex-1 text-stone-700">{i.label}</span>
            <span className="tabular-nums text-stone-500">{usd(i.value)}</span>
            <span className="w-10 text-right tabular-nums font-medium text-stone-900">{Math.round((100 * i.value) / total)}%</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Group | FYa | FYb | Change | % , biggest group first, total last. Plain ink: a bigger bill is not "bad" and a smaller one is not "good". */
export function ThenNowTable({ t }: { t: ThenNow }) {
  const sign = (n: number) => (n < 0 ? "−" : "+");
  const row = (r: ThenNow["total"], bold = false) => (
    <tr key={r.id} className={`border-t border-stone-100 ${bold ? "border-stone-300 font-semibold" : ""}`}>
      <td className="py-1.5 pr-2">{r.label}</td>
      <td className="py-1.5 pl-3 text-right tabular-nums text-stone-600">{usd(r.then)}</td>
      <td className="py-1.5 pl-3 text-right tabular-nums">{usd(r.now)}</td>
      <td className="py-1.5 pl-3 text-right tabular-nums">{sign(r.change)}{usd(Math.abs(r.change))}</td>
      <td className="py-1.5 pl-3 text-right tabular-nums">{r.pct === null ? "—" : `${sign(r.pct)}${Math.abs(Math.round(r.pct))}%`}</td>
    </tr>
  );
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-stone-500">
            <th className="font-normal">Group</th><th className="pl-3 text-right font-normal">FY{t.then}</th><th className="pl-3 text-right font-normal">FY{t.now}</th>
            <th className="pl-3 text-right font-normal">Change</th><th className="pl-3 text-right font-normal">%</th>
          </tr>
        </thead>
        <tbody>{t.rows.map((r) => row(r))}{row(t.total, true)}</tbody>
      </table>
    </Card>
  );
}

/** "What's moving this now": the live topics behind a section's numbers. Nothing when there are none. */
export function MovingNow({ topics, more }: { topics: MovingTopic[]; more?: { href: string; label: string } }) {
  if (!topics.length && !more) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
      {topics.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-stone-700"><Icon name="TrendingUp" size={14} className="text-[var(--brand)]" />What&apos;s moving this now:</span>
          {topics.map((t, i) => (
            <span key={t.id}><Link href={`/topics/${t.id}`} className="text-[var(--brand)] hover:underline">{t.title}</Link>{i < topics.length - 1 ? "," : ""}</span>
          ))}
        </p>
      )}
      {more && <Link href={more.href} className="ml-auto text-[var(--brand)] hover:underline">{more.label} →</Link>}
    </div>
  );
}

/** A section's one plain finding. */
export function Finding({ children }: { children: React.ReactNode }) {
  return <p className="mb-4 max-w-3xl text-base leading-relaxed text-stone-800">{children}</p>;
}

/** Research only: where the numbers come from, and what they can't show. */
export function Notes({ source, cant }: { source?: string; cant?: string }) {
  if (!source && !cant) return null;
  return (
    <div className="mt-3 space-y-1 text-xs text-stone-500">
      {source && <p>Source: {source}</p>}
      {cant && <p><span className="font-medium text-stone-600">What this can&apos;t show:</span> {cant}</p>}
    </div>
  );
}

/** Votes to go past the Proposition 2½ limit, newest first: date, kind, what for, amount (ink + $), yes-no, result (word + glyph). */
export function VotesTable({ votes, scroll }: { votes: Prop25Vote[]; scroll?: boolean }) {
  return (
    <Card className={`overflow-x-auto ${scroll ? "max-h-[34rem] overflow-y-auto" : ""}`}>
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
            <th className="py-1.5 pr-3 font-medium">Date</th><th className="pr-3 font-medium">Kind</th><th className="pr-3 font-medium">What for</th>
            <th className="pr-3 text-right font-medium">Amount</th><th className="pr-3 text-right font-medium">Yes–no</th><th className="font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {votes.map((v) => (
            <tr key={v.id} className="border-b border-stone-100 align-top">
              <td className="whitespace-nowrap py-1.5 pr-3">{voteDate(v.vote_date)}</td>
              <td className="whitespace-nowrap pr-3">{VOTE_KIND[v.kind].label}</td>
              <td className="pr-3">{tidyVoteText(v.description) || "—"}</td>
              <td className="whitespace-nowrap pr-3 text-right">
                {v.amount === null ? <span className="text-stone-400">—</span> : <><span aria-hidden className="mr-0.5 text-stone-400">$</span>{Math.round(v.amount).toLocaleString("en-US")}</>}
              </td>
              <td className="whitespace-nowrap pr-3 text-right">{v.yes === null || v.no === null ? "—" : `${v.yes.toLocaleString("en-US")}–${v.no.toLocaleString("en-US")}`}</td>
              <td>{v.won ? <StatusPill kind="done" icon="Check">Passed</StatusPill> : <StatusPill kind="quiet" icon="X">Failed</StatusPill>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-stone-500">
        <Term k="override">Override</Term>: a permanent raise of the limit. <Term k="debt-exclusion">Debt exclusion</Term>: extra taxes only while a loan is repaid.{" "}
        <Term k="capital-exclusion">Capital exclusion</Term>: extra taxes for one year, for a one-time purchase.
        Debt exclusions are listed without an amount. Votes before 2000 are dated to the month in the state&apos;s records.
      </p>
    </Card>
  );
}

/** Latest-year lines of the state's cherry sheet: receipts or charges, biggest first, total last. */
export function CherryTable({ title, lines }: { title: string; lines: { label: string; value: number; total?: boolean }[] }) {
  if (!lines.length) return null;
  return (
    <Card className="overflow-x-auto">
      <p className="flex items-center gap-1.5 font-medium text-stone-900"><Icon name="Banknote" size={16} className="text-[var(--brand)]" />{title}</p>
      <table className="mt-2 w-full text-sm tabular-nums">
        <tbody>
          {lines.map((l) => (
            <tr key={l.label} className={`border-b border-stone-100 ${l.total ? "font-semibold" : ""}`}>
              <td className="py-1.5 pr-3">{l.label}</td>
              <td className="text-right"><span aria-hidden className="mr-0.5 text-stone-400">$</span>{Math.round(l.value).toLocaleString("en-US")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
