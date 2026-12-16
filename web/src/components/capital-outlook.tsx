/**
 * Capital and debt pieces shared by /capital and the Money page: the capital committee's FY28 list (P / PD), the
 * ten-year bond plan, the debt outlook by fund and the capital spend trend. Server components; data from
 * lib/capital.ts (the ledger) and lib/money-plan.ts (hand-kept, figure-checked). Money is ink, not green.
 */
import Link from "next/link";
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

/** The capital committee's FY28 general fund list, split by its two marks, with what changed since. */
export function Fy28List({ entries, plan, compact = false }: { entries: Entry[]; plan: MoneyPlan | null; compact?: boolean }) {
  const marked = entries.filter((e) => e.priority);
  if (!marked.length) return null;
  const f = plan?.capital.fy28;
  const groups = (["priority", "discussion"] as const).map((p) => {
    const es = marked.filter((e) => e.priority === p).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
    return { p, es, sum: es.reduce((s, e) => s + (e.amount ?? 0), 0) };
  });
  const cite21 = marked[0].rows.find((r) => r.priority);
  return (
    <div>
      <p className="mb-3 max-w-3xl text-sm text-stone-600">
        The Capital Improvement and Planning Committee marked each general fund request for {fy(marked[0].fy)}.
        {" "}<strong>Priority</strong> items are ones it backs. <strong>Priority with discussion</strong> items it wants talked through
        first; if the list has to shrink, these are the likely first candidates (our reading; the committee says the list is not ranked).
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map(({ p, es, sum }) => (
          <div key={p} className={`rounded-lg border bg-white p-4 ${p === "priority" ? "border-stone-300" : "border-dashed border-stone-300"}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <PriorityBadge p={p} />
              <span className="font-display text-2xl font-semibold tabular-nums text-stone-900">{full(sum)}</span>
            </div>
            <p className="mt-1 text-xs text-stone-500">{es.length} item{es.length === 1 ? "" : "s"}. {PRIORITY_LABEL[p].note}</p>
            {!compact && (
              <ul className="mt-3 divide-y divide-stone-100 text-sm">
                {es.map((e) => (
                  <li key={e.key} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="min-w-0 text-stone-800">{e.item} <span className="text-stone-500">· {e.department}</span></span>
                    <span className="shrink-0 tabular-nums text-stone-800">{e.amount != null ? full(e.amount) : "–"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {f && (
        <p className="mt-3 max-w-3xl text-sm text-stone-700">
          <Icon name="Banknote" size={14} className="mr-1 inline text-stone-500" />
          Together: {full(f.new_requests)} of new requests and {full(f.maintenance)} of capital maintenance, plus a {full(f.lease)} lease payment
          for police Tasers and body cameras, for <strong>{full(f.total)}</strong> from the general fund (taxes).
        </p>
      )}
      {f && f.later.length > 0 && (
        <div className="mt-3 max-w-3xl rounded-lg bg-stone-50 p-3 text-sm text-stone-700">
          <p className="mb-1 flex items-center gap-1.5 font-medium text-stone-900"><Icon name="History" size={14} />Said since, at the Select Board on December 15</p>
          <ul className="space-y-1.5">
            {f.later.map((x, i) => <li key={i}>{x.text} <Source to={citeTo(x.cite)} variant="chip" label="Meeting summary" /></li>)}
          </ul>
        </div>
      )}
      {cite21 && (
        <p className="mt-2 flex flex-wrap gap-2 text-xs">
          <Source to={{ doc: cite21.document_id, page: cite21.page }} variant="chip" label="Capital committee priorities, Select Board packet Dec 15" />
          {plan?.capital.caveat && <span className="pt-0.5 text-stone-500">{plan.capital.caveat.text}</span>}
        </p>
      )}
    </div>
  );
}

/** Requests the committee hasn't ruled on: borrowing it can't evaluate yet and water items held until rates are known. */
export function Fy28Pending({ entries }: { entries: Entry[] }) {
  const doc = entries.find((e) => e.priority)?.rows[0].document_id;
  const rest = entries.filter((e) => !e.priority && doc && e.rows.some((r) => r.document_id === doc));
  if (!rest.length) return null;
  const bond = rest.filter((e) => /borrow/i.test(e.rows.find((r) => r.funding)?.funding ?? ""));
  const water = rest.filter((e) => !bond.includes(e));
  const block = (title: string, sub: string, icon: "Landmark" | "Droplets", es: Entry[], itemNotes: boolean) => es.length > 0 && (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <p className="flex items-center gap-1.5 font-medium text-stone-900"><Icon name={icon} size={16} className="text-[var(--brand)]" />{title}</p>
      <p className="mt-0.5 text-xs text-stone-500">{sub}</p>
      <ul className="mt-2 divide-y divide-stone-100 text-sm">
        {[...es].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).map((e) => (
          <li key={e.key} className="py-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <Link href={citeHref(e.rows[0])} className="min-w-0 text-stone-800 hover:text-[var(--brand)]">{e.item} <span className="text-stone-500">· {e.department}</span></Link>
              <span className="shrink-0 tabular-nums">{e.amount != null ? full(e.amount) : "cost not set"}</span>
            </div>
            {itemNotes && e.rows[0].note && <p className="text-xs text-stone-500">{e.rows[0].note.replace(/\s*The Capital Committee has not reviewed it yet\./, "")}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {block("To be borrowed: not reviewed yet", "The capital committee hasn't reviewed these or made recommendations: it doesn't yet have the information it needs.", "Landmark", bond, true)}
      {block("Water fund: on hold", "The committee recommends no action on water fund items until their effect on water rates is known.", "Droplets", water, false)}
    </div>
  );
}

/** Proposed new borrowing by bond year, FY28 to FY37: one bar per year, projects beside it. */
export function BondPlan({ plan, research = true }: { plan: MoneyPlan; research?: boolean }) {
  const b = plan.capital.bond_plan;
  const max = Math.max(...b.years.map((y) => y.amount));
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <p className="font-medium text-stone-900">New borrowing proposed, {fy(b.years[0].fy)} to {fy(b.years.at(-1)!.fy)}: {m(b.total)}</p>
      <p className="text-xs text-stone-500">By the year each bond would be issued. Payments start the year after and run for years.</p>
      <ul className="mt-3 space-y-2.5 text-sm">
        {b.years.map((y) => (
          <li key={y.fy} className="grid grid-cols-[3.5rem_1fr] gap-x-3">
            <span className="pt-0.5 font-medium text-stone-700">{fy(y.fy)}</span>
            <div>
              <div className="flex items-center gap-2">
                <span className="h-3 rounded-sm bg-[#1f3a5f]" style={{ width: `${Math.max(1.5, (y.amount / max) * 70)}%` }} aria-hidden />
                <span className="tabular-nums text-stone-900">{m(y.amount)}</span>
              </div>
              {(research || y.amount >= 5e6) && (
                <p className="mt-0.5 text-xs text-stone-600">
                  {y.projects.map(splitProject).map((p, i) => (
                    <span key={i}>{i > 0 && "; "}{p.name}{p.amount && <span className="tabular-nums text-stone-500"> {p.amount}</span>}{p.extra && <span className="text-stone-500"> ({p.extra})</span>}</span>
                  ))}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {b.note && <p className="mt-3 text-xs text-stone-600">{b.note}</p>}
      <p className="mt-2 flex flex-wrap gap-2 text-xs">
        <Source to={citeTo(b.cite)} variant="chip" label="Proposed projects to be bonded" />
        {b.note_cite && <Source to={citeTo(b.note_cite)} variant="chip" label="Select Board, Dec 15" />}
      </p>
    </div>
  );
}

/** Debt payments already committed, by fund, for ten years: stacked bars, general fund first. */
export function DebtOutlook({ plan, research = false }: { plan: MoneyPlan; research?: boolean }) {
  const d = plan.capital.debt_outlook;
  const max = Math.max(...d.total);
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <p className="font-medium text-stone-900">Debt already approved: payments due each year</p>
      <p className="text-xs text-stone-500">Principal and interest on existing bonds and leases, by the account that pays. New borrowing above comes on top.</p>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-600">
        {d.funds.map((f, i) => <li key={f.id} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: RAMP[i % RAMP.length] }} aria-hidden />{f.label}</li>)}
      </ul>
      <ul className="mt-3 space-y-1.5 text-sm">
        {d.years.map((y, i) => (
          <li key={y} className="grid grid-cols-[3.5rem_1fr_4.5rem] items-center gap-x-3">
            <span className="text-stone-700">{fy(y)}</span>
            <span className="flex h-3.5 overflow-hidden rounded-sm" style={{ width: `${(d.total[i] / max) * 100}%` }}
              role="img" aria-label={`${fy(y)}: ${d.funds.map((f) => `${f.label} ${m(f.values[i])}`).join(", ")}`}>
              {d.funds.map((f, k) => <span key={f.id} style={{ width: `${(100 * f.values[i]) / d.total[i]}%`, background: RAMP[k % RAMP.length] }} title={`${f.label}: ${full(f.values[i])}`} />)}
            </span>
            <span className="text-right tabular-nums text-stone-900">{m(d.total[i])}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 rounded-lg bg-stone-50 p-3 text-sm text-stone-700">
        <p className="font-medium text-stone-900">{d.jump.headline}</p>
        <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
          {d.jump.parts.map((p) => <li key={p.label} className="flex justify-between gap-3"><span>{p.label}</span><span className="tabular-nums">{p.printed.replace("–", "−")}</span></li>)}
        </ul>
      </div>
      {research && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead><tr className="text-left text-stone-500"><th className="py-1 pr-2 font-normal">Account</th>{d.years.map((y) => <th key={y} className="py-1 pl-2 text-right font-normal">{fy(y)}</th>)}</tr></thead>
            <tbody>
              {d.funds.map((f) => <tr key={f.id} className="border-t border-stone-100"><td className="py-1 pr-2">{f.label}</td>{f.values.map((v, i) => <td key={i} className="py-1 pl-2 text-right">{v ? full(v) : "–"}</td>)}</tr>)}
              <tr className="border-t border-stone-300 font-semibold"><td className="py-1 pr-2">Total</td>{d.total.map((v, i) => <td key={i} className="py-1 pl-2 text-right">{full(v)}</td>)}</tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2"><Source to={citeTo(d.cite)} variant="chip" label="Approved debt and lease, 10-year outlook" /></p>
    </div>
  );
}

/** Capital and debt as a share of the operating budget, general fund and water fund, from the committee's trend table. */
export function SpendTrend({ plan }: { plan: MoneyPlan }) {
  const s = plan.capital.spend_trend;
  const rows = (["general_fund", "water_fund"] as const).map((k) => ({
    k, label: k === "general_fund" ? "General fund (taxes)" : "Water fund (water bills)",
    pts: s.years.map((y, i) => ({ y, cap: s[k].capital[i], debt: s[k].debt[i], budget: s[k].budget[i] })).reverse(),
  }));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rows.map((r) => {
        const max = Math.max(...r.pts.map((p) => (p.cap + p.debt) / p.budget));
        const now = r.pts.at(-1)!;
        return (
          <div key={r.k} className="rounded-lg border border-stone-200 bg-white p-4">
            <p className="font-medium text-stone-900">{r.label}: capital and debt as a share of its budget</p>
            <p className="text-xs text-stone-500">
              <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#1f3a5f]" aria-hidden />cash capital
              <span className="ml-3 mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#a3b9d1]" aria-hidden />debt and lease payments
            </p>
            <ul className="mt-3 space-y-1 text-sm">
              {r.pts.map((p) => {
                const share = (p.cap + p.debt) / p.budget;
                return (
                  <li key={p.y} className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-x-2">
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
            <p className="mt-2 text-xs text-stone-600">{fy(now.y)}: {m(now.cap)} cash capital + {m(now.debt)} debt of a {m(now.budget)} budget.</p>
          </div>
        );
      })}
      <p className="flex flex-wrap items-start gap-2 text-xs text-stone-500 md:col-span-2">
        <Source to={citeTo(s.cite)} variant="chip" label="Capital spend trend" />{s.note && <span className="pt-0.5">{s.note}</span>}
      </p>
    </div>
  );
}
