import Link from "next/link";
import { stepDate, type Step } from "@/lib/decision-path";
import { fmtDate, usd } from "./ui";
import { Help } from "./help";
import { BodyIcon, BodyName, Icon } from "./visual";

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

/**
 * Where a topic is on its way to a decision, as a rail of dots (Home's Five cards): votes already taken (check), the
 * step that comes next (filled, ringed) and the ones after it (hollow), each with its board's icon. The words are
 * written under the rail, so the picture only helps you scan. With a roadmap (steps carry `anchor`) every stage is
 * shown, the same rail as the topic page's, and each dot's card links to that stage there.
 */
export function MiniPath({ steps, max = 5, topicId, className = "" }: { steps: Step[]; max?: number; topicId?: string; className?: string }) {
  if (!steps.length) return null;
  const roadmap = steps.some((s) => s.anchor);
  const doneN = steps.filter((s) => s.done).length;
  const nowAt = steps.findIndex((s) => !s.done);
  // A roadmap is short and shown whole. Otherwise keep the latest done step and what's ahead; older votes fold into "+N".
  const from = roadmap ? 0 : Math.max(0, Math.min(doneN - 1, nowAt < 0 ? steps.length - 1 : nowAt - 1));
  const shown = steps.slice(from, from + (roadmap ? 8 : max)), hidden = steps.length - from - shown.length;
  const now = nowAt >= 0 ? steps[nowAt] : null;
  const name = (s: Step) => s.label ?? s.who ?? "step";
  const label = (s: Step) => `${s.done ? "Done" : s === now ? "Next" : "Later"}: ${name(s)}${s.date ? `, ${stepDate(s)}` : ""}. ${s.what}`;
  return (
    <div className={className}>
      <ol className="flex items-center" aria-label={roadmap ? "Roadmap" : "Decision path"}>
        {from > 0 && <li className="mr-1.5 text-[11px] text-stone-500" title={`${from} earlier step${from === 1 ? "" : "s"}`}>+{from}</li>}
        {shown.map((s, i) => {
          const isNow = s === now;
          const look = s.done ? "border-[var(--status-done)] bg-white text-[var(--status-done)]"
            : isNow ? "border-[var(--brand)] bg-[var(--brand)] text-white ring-2 ring-[var(--accent)] ring-offset-1"
            : "border-dashed border-stone-300 bg-white text-stone-500";
          return (
            <li key={i} className="flex items-center">
              {i > 0 && <span aria-hidden className={`h-px w-4 sm:w-6 ${s.done ? "bg-[var(--status-done)]" : "bg-stone-300"}`} />}
              <Help label={label(s)} trigger={
                <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full border ${look}`}>
                  {s.done ? <Icon name="Check" size={13} /> : <BodyIcon name={s.who} size={13} className="" />}
                </span>
              }>
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                  {roadmap ? `Step ${from + i + 1} of ${steps.length} · ` : ""}{s.done ? "Done" : isNow ? "Next step" : "Later"}{s.date ? ` · ${stepDate(s, true)}` : " · no date yet"}
                </span>
                {s.label && <span className="mt-0.5 block font-semibold text-stone-900">{s.label}</span>}
                {s.who && <span className={`mt-0.5 block ${s.label ? "text-stone-600" : "font-semibold text-stone-900"}`}><BodyName name={s.who} /></span>}
                <span className="mt-1 block text-stone-700">{s.what}</span>
                {s.anchor && topicId && (
                  <a href={`/topics/${encodeURIComponent(topicId)}#${s.anchor}`} className="mt-1.5 inline-block font-medium text-[var(--brand)] hover:underline">
                    See this step on the topic page →
                  </a>
                )}
              </Help>
            </li>
          );
        })}
        {hidden > 0 && <li className="ml-1.5 text-[11px] text-stone-500" title={`${hidden} more step${hidden === 1 ? "" : "s"} after these`}>+{hidden}</li>}
      </ol>
      <p className="mt-1 text-xs text-stone-600">
        {now ? <><span className="font-medium text-stone-800">Next: </span>{name(now)}{now.date ? `, ${stepDate(now)}` : ""}
          {roadmap && <span className="text-stone-500"> · step {steps.indexOf(now) + 1} of {steps.length}</span>}</>
          : <span>{doneN} step{doneN === 1 ? "" : "s"} done, none scheduled</span>}
      </p>
    </div>
  );
}

/** Money at stake: a `$` glyph, a bar sized by the topic's money weight (0–1 against the other topics), the amount. */
export function MoneyBar({ usd: amount, weight, href, className = "" }: { usd: number; weight: number; /** Where the figure is printed. */ href?: string | null; className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <Icon name="Banknote" size={16} className="shrink-0 text-stone-500" />
      <span className="h-2 flex-1 rounded-full bg-stone-100" aria-hidden>
        <span className="block h-full rounded-full bg-[var(--brand-ink)]" style={{ width: `${Math.max(6, Math.min(100, Math.round(weight * 100)))}%` }} />
      </span>
      {href
        ? <Link href={href} title="See where this figure is printed" aria-label={`${usd(amount)}: see where this figure is printed`}
            className="relative z-10 font-display text-sm font-semibold tabular-nums text-stone-900 underline decoration-stone-400 decoration-dotted underline-offset-4 hover:text-[var(--brand)] hover:decoration-solid">{usd(amount)}</Link>
        : <span className="font-display text-sm font-semibold tabular-nums text-stone-900">{usd(amount)}</span>}
    </div>
  );
}
