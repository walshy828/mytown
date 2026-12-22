import { BodyIcon } from "./visual";

/**
 * Small pictures for a topic page (docs/visual-language.md: amounts as shapes with the number beside them, identity in
 * the brand color, never a status color). Everything drawn here is also written out in the lists below it, so the
 * pictures help you scan but never carry anything you'd otherwise miss.
 */

/** Which boards take this up, and how often: icon, name, a bar for the count, the count. */
export function BodyBars({ bodies, max = 3 }: { bodies: { name: string; n: number }[]; max?: number }) {
  if (!bodies.length) return null;
  const top = [...bodies].sort((a, b) => b.n - a.n);
  const most = top[0].n || 1;
  const rest = top.slice(max);
  return (
    <div className="space-y-1">
      <ul className="space-y-1">
        {top.slice(0, max).map((b) => (
          <li key={b.name} className="grid grid-cols-[16px_minmax(0,1fr)_2.5rem_1.5rem] items-center gap-1.5 text-xs text-stone-700">
            <BodyIcon name={b.name} size={14} />
            <span className="truncate" title={b.name}>{b.name}</span>
            <span className="h-1.5 rounded-full bg-stone-100" aria-hidden>
              <span className="block h-full rounded-full bg-[var(--brand)]/70" style={{ width: `${Math.max(8, (100 * b.n) / most)}%` }} />
            </span>
            <span className="text-right tabular-nums text-stone-500">{b.n}</span>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <p className="text-xs text-stone-500" title={rest.map((b) => `${b.name} (${b.n})`).join(", ")}>
          +{rest.length} more: {rest.slice(0, 3).map((b) => b.name).join(", ")}{rest.length > 3 ? "…" : ""}
        </p>
      )}
    </div>
  );
}

type LaneEvent = { date: string; body: string | null; entry: string; anchor: string };

const monthLabel = (d: Date) => d.toLocaleDateString("en-US", { month: "short", ...(d.getMonth() === 0 ? { year: "2-digit" } : {}) });

/**
 * The timeline as lanes: one row per board (the busiest five, the rest in "Other"), a dot per entry at its date.
 * A dot jumps to the entry in the list below. Wide screens only; on phones the list's rail carries each board's icon.
 */
export function TimelineLanes({ events, lanes = 5 }: { events: LaneEvent[]; lanes?: number }) {
  const dated = events.filter((e) => /^\d{4}-\d{2}-\d{2}/.test(e.date));
  const counts = new Map<string, number>();
  for (const e of dated) counts.set(e.body ?? "Other", (counts.get(e.body ?? "Other") ?? 0) + 1);
  const named = [...counts.entries()].filter(([b]) => b !== "Other").sort((a, b) => b[1] - a[1]);
  if (dated.length < 4 || named.length < 2) return null;
  const keep = new Set(named.slice(0, lanes).map(([b]) => b));
  const laneOf = (e: LaneEvent) => (e.body && keep.has(e.body) ? e.body : "Other");
  const rows = [...named.slice(0, lanes).map(([b]) => b), ...(dated.some((e) => laneOf(e) === "Other") ? ["Other"] : [])];

  const t = (d: string) => new Date(d.slice(0, 10) + "T12:00:00").getTime();
  const min = Math.min(...dated.map((e) => t(e.date))), max = Math.max(...dated.map((e) => t(e.date)));
  const span = Math.max(max - min, 1);
  const x = (d: string) => 1 + (98 * (t(d) - min)) / span; // percent, kept off the very edges
  // Month ticks: every month for a short span, every quarter for a long one.
  const months: Date[] = [];
  const start = new Date(min); start.setDate(1);
  const step = span > 400 * 864e5 ? 3 : span > 150 * 864e5 ? 2 : 1;
  for (const d = new Date(start); d.getTime() <= max; d.setMonth(d.getMonth() + 1)) {
    if (d.getTime() >= min && d.getMonth() % step === 0) months.push(new Date(d));
  }

  return (
    <figure className="mb-6 hidden rounded-xl border border-stone-200 bg-white p-4 md:block">
      <figcaption className="mb-3 text-xs text-stone-500">Who took it up, and when. Each dot is an entry below; click one to jump to it.</figcaption>
      <div className="grid grid-cols-[11rem_minmax(0,1fr)] gap-x-3">
        {rows.map((r) => (
          <div key={r} className="contents">
            <span className="flex min-w-0 items-center gap-1.5 border-t border-stone-100 py-1.5 text-xs text-stone-700">
              {r === "Other" ? <span className="w-[14px]" /> : <BodyIcon name={r} size={14} />}
              <span className="truncate" title={r}>{r}</span>
            </span>
            <span className="relative border-t border-stone-100">
              {dated.filter((e) => laneOf(e) === r).map((e, i) => (
                <a key={i} href={`#${e.anchor}`} style={{ left: `${x(e.date)}%` }}
                  aria-label={`${e.date.slice(0, 10)}${e.body ? `, ${e.body}` : ""}: ${e.entry.slice(0, 120)}`}
                  title={`${new Date(t(e.date)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}: ${e.entry.slice(0, 140)}`}
                  className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--brand)] shadow-sm ring-1 ring-[var(--brand)]/30 hover:scale-125 focus-visible:scale-125" />
              ))}
            </span>
          </div>
        ))}
        <span />
        <span className="relative mt-1 h-4 border-t border-stone-300 text-[11px] text-stone-500" aria-hidden>
          {months.map((m) => (
            <span key={m.toISOString()} className="absolute -translate-x-1/2 pt-0.5" style={{ left: `${x(m.toISOString())}%` }}>{monthLabel(m)}</span>
          ))}
        </span>
      </div>
    </figure>
  );
}

const ROLE: Record<string, string> = {
  gap: "The gap", offset: "What could close it", total: "Whole budgets", request: "Asked for", cost: "What things cost",
  revenue: "Money coming in", other: "Other figures",
};
const ROLE_ORDER = ["gap", "offset", "total", "request", "cost", "revenue", "other"];

/**
 * Dollar key numbers drawn to one scale, so a $1.4M gap and a $5,000 grant read at their real size. When the writer
 * gave each figure a role, they are grouped (the gap, then what could close it, ...) — still one scale, and nothing is
 * added up: a bar is only ever a figure the record prints. Each bar jumps to its card (where the source is).
 * Estimates are drawn lighter and marked "~".
 */
export function AmountBars({ items }: { items: { label: string; value: string; raw: number; est: boolean; anchor: string; role?: string | null }[] }) {
  const all = items.filter((n) => n.raw > 0).sort((a, b) => b.raw - a.raw);
  const grouped = all.some((n) => n.role);
  // Grouped, a small figure may be the whole of its group ("what could close it"), so keep them all.
  const rows = grouped ? all.slice(0, 20) : all.slice(0, 10);
  if (rows.length < 3) return null;
  const most = rows[0].raw;
  const groups = grouped
    ? ROLE_ORDER.map((r) => ({ role: r, rows: rows.filter((n) => (n.role ?? "other") === r) })).filter((g) => g.rows.length)
    : [{ role: null as string | null, rows }];
  const bar = (n: (typeof rows)[number]) => (
    <li key={n.anchor}>
      <a href={`#${n.anchor}`} className="group grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 sm:grid-cols-[5.5rem_minmax(0,22rem)_minmax(0,1fr)]">
        <span className="text-right font-display text-base font-semibold tabular-nums text-stone-900">{n.est ? "~" : ""}{n.value}</span>
        <span className="h-3 rounded bg-stone-100 sm:order-last" aria-hidden>
          <span className={`block h-full rounded ${n.est ? "bg-[var(--brand)]/35" : "bg-[var(--brand)]"}`}
            style={{ width: `${Math.max(1.5, (100 * n.raw) / most)}%` }} />
        </span>
        <span className="col-start-2 truncate text-xs text-stone-600 group-hover:text-[var(--brand)] group-hover:underline sm:col-start-auto sm:text-sm" title={n.label}>{n.label}</span>
      </a>
    </li>
  );
  return (
    <figure className="mb-4 rounded-xl border border-stone-200 bg-white p-4">
      <figcaption className="mb-3 text-xs text-stone-500">
        The dollar figures to one scale{grouped ? ", grouped by what they are" : ", largest first"}. Lighter bars are estimates. Click one for its card and source.
      </figcaption>
      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g.role ?? "all"}>
            {g.role && <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{ROLE[g.role] ?? g.role}</p>}
            <ul className="space-y-2">{g.rows.map(bar)}</ul>
          </div>
        ))}
      </div>
    </figure>
  );
}
