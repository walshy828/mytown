"use client";
/**
 * What the town's yearly debt payments could become: what is already approved, then the projects on the capital plan, all of
 * them, only the ones likely to come to a vote, none, or the reader's own mix. Pick a year to see what starts, what ends and
 * what is left (`Waterfall`), for the whole town or on one home's bill. A slider moves the years shown, from FY03 to the last loan's end. Not-yet-approved money is hatched. The list below
 * (`BorrowingProjects`) changes each project's cost, grant and first year and takes the reader's own. The plan picked is kept in the
 * address; costs, years, rates and own projects stay in this tab (sessionStorage) and are never sent anywhere.
 */
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { abs, BorrowingProjects, dollars, fy, link, MAX_OWN, RateBox } from "@/components/borrowing-projects";
import { hatch, PictureCard, Waterfall, type WaterRow } from "@/components/money-pictures";
import { Icon } from "@/components/visual";
import { type AidKinds, type Change, firstYear, fromTaxes, interestOf, isGrant, lastYear, type Loan, newSteps, NO_GRANT, type OwnLoan, owedIn, type PastYear, payment, type Project, settle, settleOwn, type Step } from "@/lib/borrowing-shared";
import type { ProposedLoan } from "@/lib/money-plan";

const SOLID = "#1f3a5f", ESTIMATE = "#6f86a3", PAID = "#8b8f97", MIXED = "#cfd2d6";
const NEARY = hatch("#5b7ea6"), OTHER = hatch("#c99a5b");

export type Mode = "none" | "likely" | "all";
/** How many years the chart shows at once; 0 = all of them. */
const SPANS = [{ n: 10, label: "10 years" }, { n: 20, label: "20 years" }, { n: 0, label: "All" }];
const MODES: { id: Mode; label: string; note: string }[] = [
  { id: "none", label: "Nothing new", note: "Only what is approved" },
  { id: "likely", label: "Likely votes", note: "What we expect to be asked for" },
  { id: "all", label: "Everything", note: "Every project on the list" },
];
/** What this tab remembers. `plan` = the address's plan when it was saved: a link to another plan keeps the costs but not the ticks. */
type Saved = { plan: string | null; on: string[]; changes: Record<string, Change>; own: OwnLoan[]; rate?: number; approvedToo?: boolean };
const KEY = "borrowing-plan";
const planInUrl = () => new URL(window.location.href).searchParams.get("plan");
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
function readSaved(): Saved | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Saved | null;
    if (!s || !Array.isArray(s.on) || !Array.isArray(s.own) || typeof s.changes !== "object" || !s.changes) return null;
    const changes = Object.fromEntries(Object.entries(s.changes).map(([id, c]) => [id, { ...c, grant: isGrant(c?.grant) ? c.grant : undefined }]));
    return { ...s, changes, own: s.own.filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && num(p.amount) && num(p.fy) && num(p.term) && (p.rate === undefined || num(p.rate)) && (p.grant === undefined || isGrant(p.grant))).slice(0, MAX_OWN) };
  } catch { return null; }
}
const setFor = (m: Mode, ps: ProposedLoan[]) => new Set(ps.filter((p) => m === "all" || (m === "likely" && p.likely)).map((p) => p.id));

export function BorrowingPlanner({ past, years, base, printedTo, steps, projects, aid, assumed, inflation, unlocked, home, start }: {
  past: PastYear[]; /** This year to the last approved payment; after `printedTo` the approved payments are our estimate. */ years: number[]; base: number[]; printedTo: number; /** Percent a year, for years ahead. */ inflation: number; steps: Record<number, Step[]>; projects: ProposedLoan[]; aid: AidKinds; /** The rate the town plans with, in percent. */ assumed: number;
  /** Approved loans with no long-term rate yet. Their payments at `assumed` are already in `base`. */ unlocked: Omit<Loan, "rate">[];
  /** The average home, and `perDollar` = 1 / the whole town's assessed value: a home's share of $1 of payments. */ home: { value: number; perDollar: number; fy: number }; start: Mode;
}) {
  const uid = useId();
  const [on, setOn] = useState(() => setFor(start, projects));
  const [changes, setChanges] = useState<Record<string, Change>>({});
  const [own, setOwn] = useState<OwnLoan[]>([]);
  const [rate, setRate] = useState(assumed);
  const [approvedToo, setApprovedToo] = useState(true);
  const [perHome, setPerHome] = useState(false);
  const [ready, setReady] = useState(false);
  const [year, setYear] = useState(years[2]);
  const [span, setSpan] = useState(20);
  const [from, setFrom] = useState(printedTo - 19);
  const [real, setReal] = useState(false);
  const [prices, setPrices] = useState(inflation);
  const [value, setValue] = useState(home.value);
  const [text, setText] = useState<string | null>(null);

  // Read after the first paint: the server can't know what this tab holds.
  useEffect(() => {
    const s = readSaved();
    if (s) {
      setChanges(s.changes); setOwn(s.own); setApprovedToo(s.approvedToo !== false);
      if (num(s.rate)) setRate(s.rate);
      if (s.plan === planInUrl()) setOn(new Set(s.on));
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem(KEY, JSON.stringify({ plan: planInUrl(), on: [...on], changes, own, rate, approvedToo } satisfies Saved)); } catch { /* private window: the plan lasts until the page is left */ }
  }, [ready, on, changes, own, rate, approvedToo]);

  const big = projects.find((p) => p.options);
  const loans = new Map<string, Project>([...projects.map((p) => settle(p, rate, aid, changes[p.id])), ...own.map((p) => settleOwn(p, rate))].map((p) => [p.id, p]));
  const picked = [...loans.values()].filter((p) => on.has(p.id)), mine = own.filter((p) => on.has(p.id)).length;
  const edited = projects.filter((p) => on.has(p.id) && Object.values(changes[p.id] ?? {}).some((v) => v !== undefined)).length;
  const same = (m: Mode) => { const s = setFor(m, projects); return projects.every((p) => s.has(p.id) === on.has(p.id)) && !(m === "none" && mine); };
  const mode = MODES.find((m) => same(m.id))?.id ?? null;
  const pickMode = (m: Mode) => {
    setOn((old) => new Set([...setFor(m, projects), ...(m === "none" ? [] : own.filter((p) => old.has(p.id)).map((p) => p.id))]));
    const u = new URL(window.location.href);
    u.searchParams.set("plan", m);
    window.history.replaceState(null, "", u);
  };
  const change = (id: string, c: Change) => setChanges((all) => ({ ...all, [id]: c }));
  const addOwn = (p: Omit<OwnLoan, "id">) => { const id = `own-${crypto.getRandomValues(new Uint32Array(2)).join("")}`; setOwn((o) => [...o, { ...p, id }]); setOn((o) => new Set(o).add(id)); };
  const toggle = (id: string) => setOn((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  // Approved loans the town hasn't borrowed for yet: only their interest moves with the rate.
  const moves = approvedToo ? unlocked : [], extra = (y: number) => moves.reduce((s, p) => s + owedIn(p, y) * ((rate - assumed) / 100), 0);
  const now = years[0], first = past[0]?.y ?? now, last = Math.max(years.at(-1)!, ...picked.map(lastYear)) + 1;
  const ahead = Array.from({ length: last - now + 1 }, (_, i) => now + i), baseOf = (y: number) => base[y - now] ?? 0;
  const cols = ahead.map((y) => {
    const b = big && on.has(big.id) ? payment(loans.get(big.id)!, y) : 0;
    const o = picked.filter((p) => p.id !== big?.id).reduce((s, p) => s + payment(p, y), 0), approved = baseOf(y) + extra(y);
    return { y, approved, big: b, other: o, total: approved + b + o, was: null as PastYear | null };
  });
  const every = [...past.map((p) => ({ y: p.y, approved: 0, big: 0, other: 0, total: fromTaxes(p), was: p as PastYear | null })), ...cols];
  /** An amount as the chart shows it: the town's or one home's, in the dollars of that year or of this one. Past years use that year's own homes and taxes. */
  const priceAt = (y: number) => past.find((p) => p.y === y)?.price ?? (1 + prices / 100) ** (now - y);
  const shareAt = (y: number) => { const p = past.find((x) => x.y === y); return p ? (p.share * value) / home.value : home.perDollar * value; };
  const drawn = (y: number, n: number) => n * (perHome ? shareAt(y) : 1) * (real ? priceAt(y) : 1);
  const homeCost = (y: number, n: number) => n * shareAt(y) * (real ? priceAt(y) : 1);
  const word = (n: number) => (perHome || !n ? dollars(n) : abs(n));
  // One scale for every choice, so switching plans or dropping the state aid makes the bars grow and shrink instead of the axis. Costs above the listed ones can stretch it.
  const top = Math.max(...ahead.map((y) => drawn(y, baseOf(y) + projects.reduce((s, p) => s + payment(settle(p, assumed, aid, { grant: NO_GRANT }), y), 0))), ...every.map((c) => drawn(c.y, c.total)));
  const peak = cols.reduce((a, c) => (drawn(c.y, c.total) > drawn(a.y, a.total) ? c : a)), at = every.findIndex((c) => c.y === year), col = every[at] ?? cols[0], before = every[at - 1];
  const n = span || every.length, start0 = span ? Math.min(Math.max(from, first), last - n + 1) : first, shown = every.filter((c) => c.y >= start0 && c.y < start0 + n), dense = n > 20;
  /** Picks a year, and moves the window when it is out of sight. */
  const go = (y: number) => { setYear(y); if (y < start0) setFrom(y); else if (y >= start0 + n) setFrom(y - n + 1); };
  const known = past.filter((p) => p.aid !== null && p.y > (past.findLast((x) => x.aid === null)?.y ?? 0)), paidIn = (p: PastYear) => drawn(p.y, fromTaxes(p));
  const low = known.length ? known.reduce((a, p) => (paidIn(p) < paidIn(a) ? p : a)) : null, high = known.length ? known.reduce((a, p) => (paidIn(p) > paidIn(a) ? p : a)) : null;
  const units = real ? ` in ${fy(now)} dollars` : "";
  const onHome = (n: number) => n * home.perDollar * value;
  const borrowed = picked.reduce((s, p) => s + p.amount, 0), interest = picked.reduce((s, p) => s + interestOf(p), 0), aided = picked.reduce((s, p) => s + p.aid, 0);
  const show = (n: number) => (perHome ? dollars(Math.abs(onHome(n))) : abs(n)), signed = (n: number) => `${n < 0 ? "−" : "+"}${show(n)}`;
  const average = Math.round(value) === Math.round(home.value);
  const whose = average ? "the average home" : "your home";
  // What one more point would do, on the loans that follow this rate.
  const point = [...moves, ...picked.filter((p) => changes[p.id]?.rate === undefined && own.find((o) => o.id === p.id)?.rate === undefined)].reduce((s, p) => s + owedIn(p, peak.y) / 100, 0);
  const interestShift = extra(year) - extra(year - 1);
  const until = Math.max(0, ...picked.map(lastYear));

  const rows: WaterRow[] = before && year > now ? [
    { label: `${fy(before.y)} payments`, value: before.total, total: true },
    ...[...(steps[year] ?? []), ...(Math.abs(interestShift) >= 500 ? [{ label: `${interestShift > 0 ? "More" : "Less"} interest on approved loans`, value: interestShift, note: `The roads and 2026 school loans not borrowed yet, at ${rate}% instead of ${assumed}%.` }] : []),
      ...newSteps(picked, year).map((s) => ({ ...s, maybe: true }))].map((s: Step & { maybe?: boolean }) => ({ label: s.label, value: s.value, maybe: s.maybe,
      note: s.note || s.href ? <>{s.note} {s.href && (s.href.startsWith("#") ? <a href={s.href} className={link}>{s.linkText}</a> : <Link href={s.href} className={link}>{s.linkText}</Link>)}</> : undefined })),
    { label: `${fy(year)} payments`, value: col.total, total: true },
  ] : [];

  const starts = Array.from({ length: Math.max(printedTo + 5, ...projects.map(firstYear)) - years[1] + 1 }, (_, i) => years[1] + i);

  return (
    <div className="space-y-4">
      <div id="planner" className="grid scroll-mt-28 items-stretch gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <PictureCard id="plan-title" icon="Landmark" title="Yearly debt payments" className="lg:col-span-7"
          side={<span role="group" aria-label="Show payments" className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white text-xs font-medium">
            {([[false, "Whole town"], [true, "Per home"]] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={perHome === v} onClick={() => setPerHome(v)} className={`h-8 px-3 ${perHome === v ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{l}</button>)}
          </span>}>
          <fieldset>
            <legend className="text-sm text-stone-700">What if the town approves:</legend>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {MODES.map((m) => (
                <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => pickMode(m.id)}
                  className={`rounded-lg border px-2 py-1.5 text-left text-sm transition-colors ${mode === m.id ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-200 bg-white text-stone-800 hover:border-[var(--brand)]"}`}>
                  <span className="block font-semibold">{m.label}</span><span className={`block text-xs leading-snug max-sm:hidden ${mode === m.id ? "text-white/85" : "text-stone-600"}`}>{m.note}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <p className="mt-2 text-sm text-stone-700" aria-live="polite">
            {!mode && <strong>Your own mix. </strong>}
            {picked.length ? <>{abs(borrowed)} of new loans for {picked.length} project{picked.length === 1 ? "" : "s"} at {rate}% interest{mine > 0 && `, ${mine} your own`}{edited > 0 && `, ${edited} changed by you`}.{aided > 0 && <> That is after {abs(aided)} in state aid or grants, which nobody has approved.</>} <a href="#projects" className={link}>Change costs, years or projects ↓</a></> : <>No new loans. The town only repays what is already approved.</>}{" "}
            The highest year ahead is {fy(peak.y)}: about <strong className="tabular-nums">{dollars(homeCost(peak.y, peak.total))}</strong> on {whose}{units}, up from {dollars(onHome(cols[0].total))} now.
          </p>

          <p className="mt-3 text-xs text-stone-600">{perHome ? `Each year's share of ${whose}'s tax bill, in dollars` : "Paid from taxes each year, in $ millions"}{real && `, at ${fy(now)} prices`}</p>
          <div className={`mt-1 flex ${dense ? "gap-px" : n > 11 ? "gap-px sm:gap-0.5" : "gap-1"}`} role="group" aria-label="Pick a year to see what changes">
            {shown.map((c) => {
              const sel = c.y === year, v = drawn(c.y, c.total), figure = sel || !dense, parts = c.was ? [[c.total, c.was.aid === null ? MIXED : PAID]] as const : [[c.other, OTHER], [c.big, NEARY], [c.approved, c.y > printedTo ? ESTIMATE : SOLID]] as const;
              return (
                <button key={c.y} type="button" aria-pressed={sel} onClick={() => setYear(c.y)}
                  aria-label={`${fy(c.y)}: ${word(v)}${c.was ? " paid" : c.big + c.other > 0 ? `, of which ${word(drawn(c.y, c.big + c.other))} not approved yet` : ""}`}
                  className={`min-w-0 flex-1 rounded-lg pb-1 pt-1 ${sel ? "bg-stone-100 ring-2 ring-[var(--brand)]" : "hover:bg-stone-50"}`}>
                  <span className={`flex h-40 flex-col justify-end lg:h-52 ${dense ? "" : n > 11 ? "px-px sm:px-0.5" : "px-0.5 sm:px-1.5"}`}>
                    {figure && <span className={`mb-0.5 flex justify-center whitespace-nowrap text-[10px] font-medium tabular-nums text-stone-800 ${n > 11 && !sel ? "max-sm:hidden" : ""} ${n > 11 ? "" : "sm:text-xs"}`}>{!perHome ? (v / 1e6).toFixed(1) : v < 1000 ? Math.round(v) : <><span className={n > 11 ? "hidden" : "max-sm:hidden"}>{Math.round(v).toLocaleString("en-US")}</span><span className={n > 11 ? "" : "sm:hidden"}>{(v / 1000).toFixed(1)}K</span></>}</span>}
                    {parts.map(([x, bg], k) => x > 0 && <span key={k} aria-hidden className="block transition-[height] duration-300 motion-reduce:transition-none" style={{ height: `${(drawn(c.y, x) / top) * 86}%`, background: bg }} />)}
                  </span>
                  <span className={`mt-1 flex justify-center whitespace-nowrap text-[11px] ${n > 11 ? "" : "sm:text-xs"} ${sel ? "font-semibold text-stone-900" : "text-stone-600"} ${sel || (dense ? c.y % 5 === 0 && Math.abs(c.y - year) > 2 : n <= 11 || c.y % 2 === year % 2) ? "" : dense ? "invisible" : "max-sm:invisible"}`}>{n <= 11 && <span className="max-sm:hidden">FY</span>}{String(c.y).slice(2)}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span role="group" aria-label="How many years to show" className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white text-xs font-medium">
              {SPANS.map((s) => <button key={s.n} type="button" aria-pressed={span === s.n} onClick={() => { setSpan(s.n); if (s.n) setFrom(s.n < n ? Math.min(Math.max(year - 2, first), last - s.n + 1) : Math.min(start0, last - s.n + 1)); }} className={`h-9 border-l border-stone-200 px-2.5 first:border-l-0 ${span === s.n ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{s.label}</button>)}
            </span>
            {span > 0 && <label className="flex min-w-48 flex-1 items-center gap-2 text-xs text-stone-600"><span className="whitespace-nowrap">Earlier</span>
              <input type="range" min={first} max={last - n + 1} value={start0} onChange={(e) => setFrom(Number(e.target.value))} aria-label="Move through the years" aria-valuetext={`${fy(start0)} to ${fy(start0 + n - 1)}`} className="h-9 min-w-0 flex-1 cursor-pointer accent-[var(--brand)]" />
              <span className="whitespace-nowrap">Later</span></label>}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
            {([["Paid from taxes", PAID, shown.some((c) => c.was && c.was.aid !== null)], ["Paid from taxes and state money", MIXED, shown.some((c) => c.was && c.was.aid === null)], ["Approved", SOLID, shown.some((c) => !c.was && c.y <= printedTo)], ["Approved, our estimate", ESTIMATE, shown.some((c) => c.y > printedTo && c.approved > 0)],
              ["Neary School, not approved", NEARY, shown.some((c) => c.big)], ["Other projects, not approved", OTHER, shown.some((c) => c.other)]] as const).map(([l, bg, on]) => on && <li key={l} className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: bg }} />{l}</li>)}
          </ul>
          {low && high && start0 < now && <p className="mt-2 text-sm leading-snug text-stone-700">
            <strong>Is this year typical?</strong> From {fy(known[0].y)} to {fy(known.at(-1)!.y)}, {perHome ? `${whose} paid` : "taxes paid"} between {word(paidIn(low))} ({fy(low.y)}) and {word(paidIn(high))} ({fy(high.y)}) a year{units}. {drawn(now, cols[0].total) > paidIn(high) ? "This year is higher than all of them." : `This year is ${word(drawn(now, cols[0].total))}.`}
            {" "}The state helped repay old school loans until FY23. That money isn&apos;t in the darker gray bars.
          </p>}
          {start0 + n - 1 > printedTo && <p className="mt-2 text-sm leading-snug text-stone-700"><strong>Why it falls to zero:</strong> later years hold only the loans on this page. The town will almost surely borrow for other things by then.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-700">
            <label className="flex min-h-9 items-center gap-2"><input type="checkbox" checked={real} onChange={(e) => setReal(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />Adjust for inflation</label>
            {real && <span className="inline-flex items-center gap-2"><label htmlFor={`${uid}-p`}>Years ahead, prices rise</label><RateBox id={`${uid}-p`} rate={prices} onChange={setPrices} /><span>a year</span></span>}
          </div>
          {real && <p className="text-xs leading-snug text-stone-600">Everything is shown at {fy(now)} prices. A loan payment stays about the same in dollars, so it feels smaller as prices and pay rise.</p>}

          <div className="mt-3 border-t border-stone-100 pt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3"><label htmlFor={`${uid}-r`} className="text-sm text-stone-700">Interest rate on new loans</label><a href="#rates" className={`text-xs ${link}`}>How rates work ↓</a></div>
            <div className="mt-1 flex flex-wrap items-center gap-2" role="group" aria-label="Interest rate on new loans">
              <span className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white text-xs font-medium">
                {[-1, 0, 1, 2].map((d) => <button key={d} type="button" aria-pressed={rate === assumed + d} aria-label={d ? `${Math.abs(d)} point${Math.abs(d) > 1 ? "s" : ""} ${d < 0 ? "lower" : "higher"}, ${assumed + d}%` : `The town's planning rate, ${assumed}%`} onClick={() => setRate(assumed + d)}
                  className={`h-9 border-l border-stone-200 px-2.5 first:border-l-0 ${rate === assumed + d ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{d ? `${d < 0 ? "−" : "+"}${Math.abs(d)} pt` : "Town's plan"}</button>)}
              </span>
              <RateBox id={`${uid}-r`} rate={rate} onChange={setRate} />
            </div>
            <label className="mt-2 flex items-start gap-2 text-sm leading-snug text-stone-700"><input type="checkbox" checked={approvedToo} onChange={(e) => setApprovedToo(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]" />Use it for approved loans that aren&apos;t locked in yet, too</label>
            {point > 0 && <p className="mt-1.5 text-sm leading-snug text-stone-700" aria-live="polite">Each extra point adds about <strong className="tabular-nums">{abs(point)}</strong> in {fy(peak.y)}, or <strong className="tabular-nums">{dollars(onHome(point))}</strong> on {whose}.</p>}
          </div>

          <div className="mt-3 border-t border-stone-100 pt-3">
            <label htmlFor={`${uid}-h`} className="text-sm text-stone-700">Your home&apos;s assessed value</label>
            <div className="mt-1 grid items-center gap-x-5 gap-y-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <span className="relative">
                <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-stone-500">$</span>
                <input id={`${uid}-h`} inputMode="numeric" autoComplete="off" value={text ?? Math.round(value).toLocaleString("en-US")} onBlur={() => setText(null)}
                  onChange={(e) => { setText(e.target.value); const n = Number(e.target.value.replace(/[^\d]/g, "")); if (n > 0 && n < 1e9) setValue(n); }}
                  className="h-10 w-32 rounded-lg border border-stone-300 bg-white pl-6 pr-2 tabular-nums" />
              </span>
              <p className="text-sm leading-snug text-stone-700" aria-live="polite">
                {picked.length > 0 ? <>New loans are <strong className="tabular-nums">{dollars(homeCost(peak.y, peak.big + peak.other))}</strong> of the {fy(peak.y)} cost.{until ? <> The last one would be paid off in {fy(until)}.</> : null}</> : <>Shown for the average single-family home. Type your own value.</>}
              </p>
            </div>
            {!average && <button type="button" onClick={() => { setText(null); setValue(home.value); }} className={`mt-1 text-xs ${link}`}>Back to the average home</button>}
          </div>
        </PictureCard>

        <PictureCard id="year-title" icon="TrendingUp" title={year < now ? `What the town paid in ${fy(year)}` : year === now ? `This year, ${fy(year)}` : `What changes in ${fy(year)}`} className="lg:col-span-5"
          side={<span className="flex gap-1">
            {([["ArrowLeft", -1, "The year before"], ["ArrowRight", 1, "The next year"]] as const).map(([ic, d, l]) => { const to = every[at + d]?.y, off = !to;
              return <button key={ic} type="button" aria-label={l} disabled={off} onClick={() => to && go(to)} className="grid h-8 w-8 place-items-center rounded-lg border border-stone-200 text-[var(--brand)] hover:border-[var(--brand)] disabled:text-stone-300 disabled:hover:border-stone-200"><Icon name={ic} size={15} /></button>; })}
          </span>}>
          {rows.length ? <>
            {(perHome || real) && <p className="text-xs text-stone-600">{perHome && <>On {whose}&apos;s tax bill. </>}{real && <>These are the dollars paid each year. At {fy(now)} prices, {fy(year)} is {word(drawn(year, col.total))}.</>}</p>}
            {year > printedTo && <p className="text-xs leading-snug text-stone-600">Our estimate: the town&apos;s totals stop at {fy(printedTo)}.</p>}
            <Waterfall rows={rows} fmt={show} signed={signed} />
          </> : <PastPanel c={col} before={before} word={word} drawn={drawn} />}
        </PictureCard>
      </div>

      <BorrowingProjects projects={projects} loans={loans} changes={changes} own={own} on={on} shared={{ rate, aid, onHome, whose, starts, until: last }}
        onToggle={toggle} onChange={change} onAll={(cost) => setChanges((all) => Object.fromEntries(projects.map((p) => [p.id, { ...all[p.id], cost }])))}
        onAid={(count) => setChanges((all) => Object.fromEntries(projects.map((p) => [p.id, { ...all[p.id], grant: count ? (p.aid ? undefined : all[p.id]?.grant) : p.aid || all[p.id]?.grant ? NO_GRANT : undefined }])))}
        onOwn={(next) => { setOwn(next); setOn((o) => new Set([...o].filter((id) => !id.startsWith("own-") || next.some((p) => p.id === id)))); }} onAdd={addOwn}
        onReset={own.length || rate !== assumed || !approvedToo || Object.values(changes).some((c) => Object.values(c).some((v) => v !== undefined)) ? () => { setChanges({}); setOwn([]); setRate(assumed); setApprovedToo(true); pickMode("likely"); } : undefined}
        result={<p className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5"><span>Highest year, {fy(peak.y)}: <strong className="tabular-nums">{abs(peak.total * (real ? priceAt(peak.y) : 1))}</strong>, or <strong className="tabular-nums">{dollars(homeCost(peak.y, peak.total))}</strong> on {whose}{units}.</span>
          <span className="text-stone-600 max-sm:hidden">{picked.length ? <>New loans: {abs(borrowed)}, plus about {abs(interest)} in interest.{aided > 0 && ` State aid and grants: ${abs(aided)}.`}</> : "No new loans."}</span><a href="#planner" className={`${link} sm:ml-auto`}>See the chart ↑</a></p>} />
    </div>
  );
}

/** A year with no loan-by-loan story: what was paid, against the year before, the whole budget and what was still owed. */
function PastPanel({ c, before, word, drawn }: { c: { y: number; total: number; was: PastYear | null }; before?: { y: number; total: number; was: PastYear | null }; word: (n: number) => string; drawn: (y: number, n: number) => number }) {
  const p = c.was, now = drawn(c.y, c.total), same = before && (before.was ? before.was.aid === null : false) === (p ? p.aid === null : false), diff = same ? now - drawn(before.y, before.total) : null;
  const facts: [string, React.ReactNode, React.ReactNode?][] = [
    [p && p.aid === null ? "Paid on town loans" : "Paid from taxes", word(now), p && p.aid === null ? "The state repaid part of the old school loans. How much isn't on file for this year, so taxes paid less than this." : undefined],
    ...(diff !== null ? [["Change from the year before", `${diff < 0 ? "−" : "+"}${word(Math.abs(diff))}`] as [string, React.ReactNode]] : []),
    ...(p?.aid ? [["Also paid by the state", word(drawn(c.y, p.aid)), "For old school building loans."] as [string, React.ReactNode, React.ReactNode]] : []),
    ...(p?.budget ? [["Loan payments in the town's budget", `${((p.paid / p.budget) * 100).toFixed(1)}%`, "All loan payments, with the state's part."] as [string, React.ReactNode, React.ReactNode]] : []),
    ...(p?.owed ? [["Still owed on all town loans", abs(p.owed), "In the dollars of that year. Includes water and other loans taxes don't repay."] as [string, React.ReactNode, React.ReactNode]] : []),
  ];
  return (
    <>
      <dl className="divide-y divide-stone-100">
        {facts.map(([k, v, note]) => <div key={k} className="py-2.5"><div className="flex items-baseline justify-between gap-3"><dt className="text-sm text-stone-800">{k}</dt><dd className="shrink-0 font-display text-lg font-semibold tabular-nums text-[var(--brand-ink)]">{v}</dd></div>{note && <p className="mt-0.5 text-xs leading-snug text-stone-600">{note}</p>}</div>)}
      </dl>
      <p className="mt-2 text-xs leading-snug text-stone-600">{p ? "From the state's files on town finances." : "From the capital committee's December 2026 report. Pick a later year to see what starts and what ends."}</p>
    </>
  );
}
