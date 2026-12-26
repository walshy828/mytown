/**
 * Capital and debt pieces shared by /capital and the Money page: the capital committee's list for next year (P / PD),
 * the ten-year bond plan, the debt outlook by fund and the capital spend trend. They draw what goes inside a card; the page
 * brings the card and its heading. Sources show in Research only. Server components; data from lib/capital.ts (the
 * ledger) and lib/money-plan.ts (hand-kept, figure-checked). Money is ink, not green.
 */
import Link from "next/link";
import { More } from "@/components/more";
import { PickOne } from "@/components/pick-one";
import { Source } from "@/components/source";
import { Icon } from "@/components/visual";
import { type Entry, PRIORITY_LABEL, citeHref } from "@/lib/capital";
import { type Cite, type MoneyPlan, splitProject } from "@/lib/money-plan";
import type { CiteTo } from "@/lib/source";

const fy = (y: number) => `FY${String(y).slice(2)}`;
const full = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const m = (n: number) => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M` : `$${Math.round(n / 1e3)}K`);
export const citeTo = (c: Cite): CiteTo => (c.doc ? { doc: c.doc, page: c.page } : { meeting: c.meeting!, item: c.item ?? null });

/** One neutral ramp (not status colors), darkest = biggest. */
const RAMP = ["#1f3a5f", "#5b7ea6", "#a3b9d1", "#c99a5b", "#7c6f64"];

export function PriorityBadge({ p }: { p: "priority" | "discussion" }) {
  const l = PRIORITY_LABEL[p];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium ${p === "priority" ? "border-[var(--brand)] text-[var(--brand)]" : "border-dashed border-stone-400 text-stone-600"}`}>
      <Icon name={p === "priority" ? "Check" : "MessagesSquare"} size={12} strokeWidth={2.25} />{l.short} · {l.label}
    </span>
  );
}

const tiersOf = (entries: Entry[]) => (["priority", "discussion"] as const).map((p) => {
  const es = entries.filter((e) => e.priority === p).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  return { p, es, sum: es.reduce((s, e) => s + (e.amount ?? 0), 0) };
}).filter((t) => t.es.length);

const BAR = { priority: "bg-[var(--brand)]", discussion: "border border-dashed border-[var(--brand)] bg-white" };

/** Next year's requests in two bars: what the capital committee backs, and what it wants talked through first. */
export function TierSplit({ entries, plan }: { entries: Entry[]; plan: MoneyPlan | null }) {
  const tiers = tiersOf(entries), max = Math.max(...tiers.map((t) => t.sum), 1), f = plan?.capital.fy28;
  return (
    <div>
      <ul className="space-y-4">
        {tiers.map(({ p, es, sum }) => (
          <li key={p}>
            <p className="flex flex-wrap items-center justify-between gap-2"><PriorityBadge p={p} /><span className="font-display text-xl font-semibold tabular-nums text-stone-900">{full(sum)}</span></p>
            <span aria-hidden className="mt-1.5 block h-4 rounded-sm bg-stone-100"><span className={`block h-full rounded-sm ${BAR[p]}`} style={{ width: `${(100 * sum) / max}%` }} /></span>
            <p className="mt-1 text-sm text-stone-600">{es.length} item{es.length === 1 ? "" : "s"}. {p === "priority" ? "The capital committee backs these." : "It wants these talked through first."}</p>
          </li>
        ))}
      </ul>
      {f && <p className="mt-4 text-sm text-stone-700">With {full(f.lease)} for a police equipment lease, that is <strong>{full(f.total)}</strong> from the general fund (taxes).</p>}
    </div>
  );
}

/** Every marked request for next year, biggest first, each with its bar: solid when the committee backs it, dashed when it wants to talk it through. */
export function RequestList({ entries, first = 4 }: { entries: Entry[]; first?: number }) {
  const tiers = tiersOf(entries), max = Math.max(...tiers.flatMap((t) => t.es.map((e) => e.amount ?? 0)), 1);
  const row = (e: Entry, p: "priority" | "discussion") => (
    <li key={e.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-1 sm:grid-cols-[minmax(0,1fr)_7rem_5rem]">
      <span className="min-w-0 leading-snug text-stone-800">{e.item} <span className="text-stone-500">· {e.department}</span></span>
      <span aria-hidden className="h-2.5 rounded-sm bg-stone-100 max-sm:order-3 max-sm:col-span-2"><span className={`block h-full rounded-sm ${BAR[p]}`} style={{ width: `${Math.max(3, (100 * (e.amount ?? 0)) / max)}%` }} /></span>
      <span className="text-right tabular-nums text-stone-900">{e.amount != null ? full(e.amount) : "–"}</span>
    </li>
  );
  return (
    <div className="space-y-4 text-sm">
      {tiers.map(({ p, es, sum }) => (
        <div key={p}>
          <p className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-1.5"><PriorityBadge p={p} />
            <span className="font-semibold tabular-nums text-stone-900">{full(sum)} <span className="font-normal text-stone-500">· {es.length} item{es.length === 1 ? "" : "s"}</span></span></p>
          <ul className="mt-1">{es.slice(0, first).map((e) => row(e, p))}</ul>
          <More count={es.length - first} noun="items" className="!mt-1"><ul>{es.slice(first).map((e) => row(e, p))}</ul></More>
        </div>
      ))}
    </div>
  );
}

/** Requests the committee hasn't ruled on: borrowing it can't evaluate yet and water items held until rates are known. */
export function Fy28Pending({ entries, research = false }: { entries: Entry[]; research?: boolean }) {
  const doc = entries.find((e) => e.priority)?.rows[0].document_id;
  const rest = entries.filter((e) => !e.priority && doc && e.rows.some((r) => r.document_id === doc));
  if (!rest.length) return null;
  const bond = rest.filter((e) => /borrow/i.test(e.rows.find((r) => r.funding)?.funding ?? ""));
  const water = rest.filter((e) => !bond.includes(e));
  const block = (title: string, sub: string, icon: "Landmark" | "Droplets", es: Entry[], itemNotes: boolean) => es.length > 0 && (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 md:p-5">
      <p className="flex items-center gap-1.5 font-semibold text-stone-900"><Icon name={icon} size={16} className="text-[var(--brand)]" />{title}</p>
      <p className="mt-0.5 text-xs text-stone-500">{sub}</p>
      <ul className="mt-2 divide-y divide-stone-100 text-sm">
        {[...es].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).map((e) => (
          <li key={e.key} className="py-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-stone-800">{research ? <Link href={citeHref(e.rows[0])} className="hover:text-[var(--brand)] hover:underline">{e.item}</Link> : e.item} <span className="text-stone-500">· {e.department}</span></span>
              <span className="shrink-0 tabular-nums">{e.amount != null ? full(e.amount) : "cost not set"}</span>
            </div>
            {itemNotes && e.rows[0].note && <p className="text-xs text-stone-500">{e.rows[0].note.replace(/\s*The Capital Committee has not reviewed it yet\./, "")}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      {block("To be borrowed: not reviewed yet", "The capital committee hasn't reviewed these or made recommendations: it doesn't yet have the information it needs.", "Landmark", bond, true)}
      {block("Water fund: on hold", "The committee recommends no action on water fund items until their effect on water rates is known.", "Droplets", water, false)}
    </div>
  );
}

/** Proposed new borrowing by bond year: pick a year to see its projects. */
export function BondPlan({ plan, research }: { plan: MoneyPlan; research: boolean }) {
  const b = plan.capital.bond_plan;
  const max = Math.max(...b.years.map((y) => y.amount)), top = b.years.reduce((a, y) => (y.amount > a.amount ? y : a));
  const worth = (p: string) => Number(splitProject(p).amount?.match(/[\d.]+/)?.[0] ?? 0);
  const tall = (n: number) => `${Math.max(3, (n / max) * 100)}%`;
  return (
    <div>
      <PickOne label="Year the bond would be issued" look="tiles" start={String(top.fy)} choices={b.years.map((y) => ({
        id: String(y.fy),
        tab: (
          <span className="block text-center">
            <span aria-hidden className="mx-auto flex h-20 w-3/5 max-w-8 items-end"><span className="block w-full rounded-t-sm bg-current opacity-70" style={{ height: tall(y.amount) }} /></span>
            <span className="mt-1 block text-xs font-semibold sm:text-sm"><span className="max-sm:hidden">FY</span>{String(y.fy).slice(2)}</span>
            <span className="block text-[11px] tabular-nums max-sm:hidden">{m(y.amount)}</span>
          </span>
        ),
        panel: (
          <div className="pt-3">
            <p className="flex items-baseline justify-between gap-3 border-b border-stone-100 pb-1.5"><span className="font-semibold text-stone-900">{fy(y.fy)}: {y.projects.length} project{y.projects.length === 1 ? "" : "s"}</span>
              <span className="font-display text-xl font-semibold tabular-nums text-[var(--brand-ink)]">{m(y.amount)}</span></p>
            <ul className="divide-y divide-stone-100 text-sm">
              {[...y.projects].sort((p, q) => worth(q) - worth(p)).map(splitProject).map((p, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 py-1.5"><span className="min-w-0 text-stone-800">{p.name}{p.extra && <span className="text-stone-500"> ({p.extra})</span>}</span>
                  {p.amount && <span className="shrink-0 tabular-nums text-stone-900">{p.amount}</span>}</li>
              ))}
            </ul>
          </div>
        ),
      }))} />
      {b.note && <p className="mt-3 text-sm text-stone-600">{b.note}</p>}
      {research && (
        <p className="mt-2 flex flex-wrap gap-2 text-xs">
          <Source to={citeTo(b.cite)} variant="chip" label="Proposed projects to be bonded" />
          {b.note_cite && <Source to={citeTo(b.note_cite)} variant="chip" label="Select Board, Dec 15" />}
        </p>
      )}
    </div>
  );
}

/** Debt payments already committed, by the account that pays, for ten years. `short` leaves out why it jumps and the table. */
export function DebtOutlook({ plan, research = false, short = false }: { plan: MoneyPlan; research?: boolean; short?: boolean }) {
  const d = plan.capital.debt_outlook;
  const max = Math.max(...d.total);
  return (
    <div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-600">
        {d.funds.map((f, i) => <li key={f.id} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: RAMP[i % RAMP.length] }} aria-hidden />{f.label}</li>)}
      </ul>
      <ul className="mt-3 space-y-1.5 text-sm">
        {d.years.map((y, i) => (
          <li key={y} className="grid grid-cols-[2.75rem_minmax(0,1fr)_4rem] items-center gap-x-3">
            <span className="text-stone-700">{fy(y)}</span>
            <span className="flex h-3.5 overflow-hidden rounded-sm" style={{ width: `${(d.total[i] / max) * 100}%` }}
              role="img" aria-label={`${fy(y)}: ${d.funds.map((f) => `${f.label} ${m(f.values[i])}`).join(", ")}`}>
              {d.funds.map((f, k) => <span key={f.id} style={{ width: `${(100 * f.values[i]) / d.total[i]}%`, background: RAMP[k % RAMP.length] }} title={`${f.label}: ${full(f.values[i])}`} />)}
            </span>
            <span className="text-right tabular-nums text-stone-900">{m(d.total[i])}</span>
          </li>
        ))}
      </ul>
      {!short && (
        <div className="mt-4 rounded-xl bg-stone-50 p-3 text-sm text-stone-700">
          <p className="font-medium text-stone-900">{d.jump.headline}</p>
          <p className="mt-1">Most of it is the first {d.jump.parts[0].short.toLowerCase()} loan ({d.jump.parts[0].printed}) and the {d.jump.parts[1].short} ({d.jump.parts[1].printed}). <Link href="/borrowing#debt-rise" className="font-medium text-[var(--brand)] hover:underline">See each step and what it pays for →</Link></p>
        </div>
      )}
      {research && <p className="mt-3"><Source to={citeTo(d.cite)} variant="chip" label="Approved debt and lease, 10-year outlook" /></p>}
    </div>
  );
}

/** The same payments as a table, to the dollar. */
export function DebtTable({ plan }: { plan: MoneyPlan }) {
  const d = plan.capital.debt_outlook;
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white px-3 py-2">
      <table className="w-full min-w-[52rem] text-xs tabular-nums">
        <thead><tr className="text-left text-stone-500"><th className="py-1 pr-2 font-normal">Account</th>{d.years.map((y) => <th key={y} className="py-1 pl-2 text-right font-normal">{fy(y)}</th>)}</tr></thead>
        <tbody>
          {d.funds.map((f) => <tr key={f.id} className="border-t border-stone-100"><td className="py-1 pr-2">{f.label}</td>{f.values.map((v, i) => <td key={i} className="py-1 pl-2 text-right">{v ? full(v) : "–"}</td>)}</tr>)}
          <tr className="border-t border-stone-300 font-semibold"><td className="py-1 pr-2">Total</td>{d.total.map((v, i) => <td key={i} className="py-1 pl-2 text-right">{full(v)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

/** Capital and debt as a share of the operating budget, general fund and water fund, from the committee's trend table. */
export function SpendTrend({ plan, research }: { plan: MoneyPlan; research: boolean }) {
  const s = plan.capital.spend_trend;
  const rows = (["general_fund", "water_fund"] as const).map((k) => ({
    k, label: k === "general_fund" ? "General fund (taxes)" : "Water fund (water bills)",
    pts: s.years.map((y, i) => ({ y, cap: s[k].capital[i], debt: s[k].debt[i], budget: s[k].budget[i] })).reverse(),
  }));
  return (
    <div>
      <p className="mb-3 flex flex-wrap gap-x-4 text-xs text-stone-600">
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#1f3a5f]" aria-hidden />paid in cash</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#a3b9d1]" aria-hidden />debt and lease payments</span>
      </p>
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-2 [&>*]:min-w-0">
        {rows.map((r) => {
          const max = Math.max(...r.pts.map((p) => (p.cap + p.debt) / p.budget));
          const now = r.pts.at(-1)!;
          return (
            <div key={r.k}>
              <p className="font-medium text-stone-900">{r.label}</p>
              <ul className="mt-2 space-y-1 text-sm">
                {r.pts.map((p) => {
                  const share = (p.cap + p.debt) / p.budget;
                  return (
                    <li key={p.y} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] items-center gap-x-2">
                      <span className="text-stone-700">{fy(p.y)}{s.proposed.includes(p.y) ? " (plan)" : ""}</span>
                      <span className="flex h-3 overflow-hidden rounded-sm" style={{ width: `${(share / max) * 100}%` }} title={`Capital ${full(p.cap)}, debt ${full(p.debt)}, budget ${full(p.budget)}`}>
                        <span className="bg-[#1f3a5f]" style={{ width: `${(100 * p.cap) / (p.cap + p.debt)}%` }} />
                        <span className="flex-1 bg-[#a3b9d1]" />
                      </span>
                      <span className="text-right tabular-nums">{(share * 100).toFixed(1)}%</span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-xs text-stone-600">{fy(now.y)}: {m(now.cap)} in cash + {m(now.debt)} of debt, of a {m(now.budget)} budget.</p>
            </div>
          );
        })}
      </div>
      {research && (
        <p className="mt-3 flex flex-wrap items-start gap-2 text-xs text-stone-500">
          <Source to={citeTo(s.cite)} variant="chip" label="Capital spend trend" />{s.note && <span className="pt-0.5">{s.note}</span>}
        </p>
      )}
    </div>
  );
}
