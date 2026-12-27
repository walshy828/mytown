import { Icon } from "@/components/visual";
import type { IconName } from "@/lib/visual";
import type { DebtProjectRow, Driver } from "@/lib/money";
import { usd } from "@/lib/fmt";

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;

/** Room under the levy limit, year by year: green above zero, red below. */
export function BalanceBars({ years, balance, current }: { years: number[]; balance: number[]; current: number }) {
  const max = Math.max(...balance.map(Math.abs), 1);
  const pos = Math.max(0, ...balance) / max, neg = Math.max(0, ...balance.map((v) => -v)) / max;
  const H = 150, zero = (pos / (pos + neg || 1)) * H;
  return (
    <div role="img" aria-label={years.map((y, i) => `FY${y}: ${signed(balance[i])}`).join(", ")}>
      <div className="relative grid grid-cols-4 gap-4" style={{ height: H + 56 }}>
        <div className="absolute inset-x-0 h-px bg-stone-400" style={{ top: zero + 20 }} />
        {years.map((y, i) => {
          const v = balance[i], h = Math.max(3, (Math.abs(v) / max) * (H * Math.max(pos, neg) / (pos + neg || 1)));
          const top = v >= 0 ? zero + 20 - h : zero + 20;
          return (
            <div key={y} className="relative">
              <div className={`absolute inset-x-[15%] ${v >= 0 ? "rounded-t-md bg-emerald-600/85" : "rounded-b-md bg-[var(--heat-hot)]"}`} style={{ top, height: h }} />
              <p className={`absolute inset-x-0 text-center font-display text-lg font-semibold tabular-nums ${v >= 0 ? "text-emerald-800" : "text-[var(--heat-hot)]"}`}
                style={v >= 0 ? { top: top - 26 } : { top: top + h + 2 }}>{signed(v)}</p>
            </div>
          );
        })}
      </div>
      <div className="mt-2 grid grid-cols-4 gap-4 text-center text-sm text-stone-600">
        {years.map((y) => <p key={y}>FY{String(y).slice(-2)}<span className="block text-xs text-stone-400">{y > current ? "outlook" : y === current ? "this year" : "budget"}</span></p>)}
      </div>
    </div>
  );
}

/** How much each part of spending (or revenue) changed between two years, as horizontal bars. */
export function DriverBars({ rows, kind, max }: { rows: Driver[]; kind: "spending" | "revenue"; max: number }) {
  return (
    <ul className="space-y-3">
      {rows.map((d) => {
        const w = Math.max(1.5, (Math.abs(d.change) / max) * 100);
        const up = d.change >= 0;
        // Spending going up and revenue going down both squeeze the budget.
        const squeeze = kind === "spending" ? up : !up;
        return (
          <li key={d.label}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-medium text-stone-900">{d.label}</p>
              <p className={`whitespace-nowrap font-display text-lg font-semibold tabular-nums ${squeeze ? "text-[var(--heat-hot)]" : "text-emerald-800"}`}>{signed(d.change)}</p>
            </div>
            <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
              <div className="h-full rounded-full" style={{ width: `${w}%`, background: squeeze ? "var(--heat-hot)" : "#059669", opacity: 0.85 }} />
            </div>
            <p className="mt-1 text-xs text-stone-500">{d.note} · {usd(d.from)} → {usd(d.to)}</p>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A project's payments from this year to its last, as a bar whose height is that year's payment (relative to this
 * year's). A project paid off in one bond is a flat bar; one borrowed in several steps down as each bond ends.
 */
function Steps({ r, from, span }: { r: DebtProjectRow; from: number; span: number }) {
  const top = r.steps[0]?.payment || 1;
  const fill = r.excluded ? "var(--accent)" : "var(--brand)";
  return (
    <div className="relative h-8">
      <div className="absolute inset-x-0 bottom-1 h-px bg-stone-200" />
      <svg viewBox={`0 0 ${span} 1`} preserveAspectRatio="none" className="absolute inset-x-0 bottom-1 h-6 w-full" aria-hidden
        style={{ opacity: r.payoff ? 0.9 : 0.35 }}>
        {/* One outline for the whole bar, so the years don't show seams between them. */}
        <path fill={fill} d={[
          "M0 1",
          ...r.steps.flatMap((s) => {
            const y = 1 - Math.max(0.12, s.payment / top), x = s.fy - from;
            return [`L${x} ${y}`, `L${x + 1} ${y}`];
          }),
          `L${r.steps.length} 1`, "Z",
        ].join(" ")} />
      </svg>
    </div>
  );
}

/** Each project as a stepped bar from this year to its (estimated) last payment. */
export function DebtTimeline({ rows, from, research, groups }: { rows: DebtProjectRow[]; from: number; research: boolean;
  /** The same rows by what they are for, each under its own heading. */ groups?: { id: string; label: string; icon: IconName; color: string; rows: DebtProjectRow[] }[] }) {
  const end = Math.max(from + 5, ...rows.map((r) => r.payoff ?? from));
  const span = end - from + 1;
  const ticks = Array.from({ length: Math.floor(span / 5) + 1 }, (_, i) => from + i * 5).filter((t) => t <= end);
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="mb-2 hidden grid-cols-[minmax(0,15rem)_1fr_6rem] gap-4 text-xs text-stone-500 md:grid">
        <span>Project</span>
        <span className="relative h-4">
          {ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2" style={{ left: `${((t - from) / span) * 100}%` }}>FY{String(t).slice(-2)}</span>
          ))}
        </span>
        <span className="text-right">This year</span>
      </div>
      {(groups ?? [{ id: "all", label: "", icon: "Landmark" as const, color: "", rows }]).map((g) => (
      <div key={g.id}>
      {g.label && <h4 className="mt-2 flex items-center gap-2 border-b border-stone-300 pb-1 text-sm font-semibold text-stone-900"><span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: g.color }} /><Icon name={g.icon} size={15} className="text-[var(--brand)]" />{g.label}<span className="ml-auto tabular-nums">{usd(g.rows.reduce((t, r) => t + r.payment, 0))}</span></h4>}
      <ul className="divide-y divide-stone-100">
        {g.rows.map((r) => {
          const multi = r.bonds.length > 1;
          const until = (y: number | null) => (y ? (y === from ? "last payment this year" : `until ~FY${String(y).slice(-2)}`) : "end date not shown");
          return (
            <li key={r.name} className="grid gap-x-4 gap-y-1 py-3 md:grid-cols-[minmax(0,15rem)_1fr_6rem] md:items-center">
              <div>
                <p className="font-medium leading-snug text-stone-900">{r.name}</p>
                {r.what && <p className="text-xs leading-snug text-stone-500">{r.what}</p>}
                {multi && <p className="text-xs leading-snug text-stone-500">Borrowed in {r.bonds.length} bonds; the payment steps down as each is paid off.</p>}
                {r.excluded && (
                  <span className="mt-1 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                    Debt exclusion: on top of the levy limit
                  </span>
                )}
              </div>
              <Steps r={r} from={from} span={span} />
              <div className="text-sm md:text-right">
                <span className="font-display text-lg font-semibold tabular-nums">{usd(r.payment)}</span>
                <p className="text-xs text-stone-500">{until(r.payoff)}</p>
                {research && r.balance ? <p className="text-xs text-stone-500">~{usd(r.balance)} left</p> : null}
              </div>
              {multi && (research ? (
                <ul className="mt-1 space-y-0.5 text-xs text-stone-600 md:col-span-3 md:pl-[calc(15rem+1rem)]">
                  {r.bonds.map((b) => (
                    <li key={b.name} className="flex flex-wrap justify-between gap-x-4 border-l-2 border-stone-200 pl-2">
                      <span>{b.bond.charAt(0).toUpperCase() + b.bond.slice(1)}</span>
                      <span className="tabular-nums">{usd(b.payment)} this year · {until(b.payoff)}{b.balance ? ` · ~${usd(b.balance)} left` : ""}{b.rate ? ` · ~${(b.rate * 100).toFixed(1)}%` : ""}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-stone-500 md:col-span-3 md:pl-[calc(15rem+1rem)]">
                  {r.bonds.map((b) => `${b.bond.charAt(0).toUpperCase() + b.bond.slice(1)}: ${usd(b.payment)}, ${until(b.payoff)}`).join(" · ")}
                </p>
              ))}
            </li>
          );
        })}
      </ul>
      </div>
      ))}
    </div>
  );
}

/** Principal and interest still owed, per year (grouped years spread evenly). */
export function FutureBars({ rows }: { rows: { years: string; from: number; to: number; principal: number; interest: number }[] }) {
  const per = rows.map((r) => ({ ...r, n: r.to - r.from + 1 }));
  const max = Math.max(...per.map((r) => (r.principal + r.interest) / r.n));
  return (
    <div className="flex items-end gap-1.5" role="img" aria-label="Debt payments due by year">
      {per.map((r) => {
        const p = r.principal / r.n, i = r.interest / r.n;
        return (
          <div key={r.years} className="flex flex-col items-center" style={{ flex: r.n }}>
            <div className="flex h-36 w-full flex-col justify-end" title={`${r.years}: ${usd(p)} principal + ${usd(i)} interest a year`}>
              <div className="w-full rounded-t bg-[var(--accent)]/80" style={{ height: `${(i / max) * 100}%` }} />
              <div className="w-full bg-[var(--brand)]" style={{ height: `${(p / max) * 100}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-stone-500">{r.from === r.to ? `FY${String(r.from).slice(-2)}` : `FY${String(r.from).slice(-2)}–${String(r.to).slice(-2)}`}</p>
          </div>
        );
      })}
    </div>
  );
}
