"use client";
/**
 * What the town's yearly debt payments could become: what is already approved, then the projects on the capital plan, all of
 * them, only the ones likely to come to a vote, none, or the reader's own mix. A workbench: the choices in a side panel
 * (`BorrowingPanel`; a pop-up on small screens) beside what they do, both on one screen. Pick a year to see what starts, what ends and
 * what is left (`Waterfall`), for the whole town or on one home's bill. A slider moves the years shown, from FY03 to the last loan's end. Not-yet-approved money is hatched.
 * The plan picked is kept in the address; costs, years, rates, own projects and saved scenarios stay in this tab (sessionStorage) and are never sent anywhere.
 */
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { abs, BorrowingPanel, dollars, type Editing, type Figures, fy, link, MAX_OWN, MAX_SAVED, RateBox, type Scenario, type Tab } from "@/components/borrowing-projects";
import { Modal } from "@/components/modal";
import { PlayOut, Swatch, YearBreakdown, type Step } from "@/components/borrowing-year";
import { hatch, PictureCard } from "@/components/money-pictures";
import { Icon } from "@/components/visual";
import { type AidKinds, byCat, type Cat, type Change, firstYear, fromTaxes, interestOf, isGrant, type Item, type ItemsByYear, lastYear, type Loan, mergeItems, NO_GRANT, type OwnLoan, owedIn, type PastYear, payment, type Project, REST, settle, settleOwn } from "@/lib/borrowing-shared";
import type { ProposedLoan } from "@/lib/money-plan";

/** Past years the record gives only a total for. */
const PAID = "#8b8f97", MIXED = "#cfd2d6", SOLID_KEY = "#57534e";

export type Mode = "none" | "likely" | "all";
/** Everything a reader can change about what is counted: what a saved scenario holds. */
type Mix = { on: Set<string>; changes: Record<string, Change>; own: OwnLoan[]; rate: number; approvedToo: boolean };
/** How many years the chart shows at once; 0 = all of them. */
const SPANS = [{ n: 10, label: "10 years" }, { n: 20, label: "20 years" }, { n: 0, label: "All" }];
const MODES: { id: Mode; label: string; note: string }[] = [
  { id: "none", label: "Nothing new", note: "Only what is approved" },
  { id: "likely", label: "Likely votes", note: "What we expect to be asked for" },
  { id: "all", label: "Everything", note: "Every project on the list" },
];
/** What this tab remembers. `plan` = the address's plan when it was saved: a link to another plan keeps the costs but not the ticks. */
type Saved = { plan: string | null; on: string[]; changes: Record<string, Change>; own: OwnLoan[]; rate?: number; approvedToo?: boolean; scenarios?: Scenario[] };
const KEY = "borrowing-plan";
const planInUrl = () => new URL(window.location.href).searchParams.get("plan");
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
function readSaved(): Saved | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Saved | null;
    if (!s || !Array.isArray(s.on) || !Array.isArray(s.own) || typeof s.changes !== "object" || !s.changes) return null;
    const changes = Object.fromEntries(Object.entries(s.changes).map(([id, c]) => [id, { ...c, grant: isGrant(c?.grant) ? c.grant : undefined }]));
    const scenarios = (Array.isArray(s.scenarios) ? s.scenarios : []).filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && Array.isArray(x.on) && Array.isArray(x.own) && x.changes && num(x.rate) && x.figures).slice(0, MAX_SAVED);
    return { ...s, scenarios, changes, own: s.own.filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && num(p.amount) && num(p.fy) && num(p.term) && (p.rate === undefined || num(p.rate)) && (p.grant === undefined || isGrant(p.grant))).slice(0, MAX_OWN) };
  } catch { return null; }
}
const setFor = (m: Mode, ps: ProposedLoan[]) => new Set(ps.filter((p) => m === "all" || (m === "likely" && p.likely)).map((p) => p.id));

export function BorrowingPlanner({ past, years, base, printedTo, cats, items, projects, aid, assumed, inflation, unlocked, home, start }: {
  past: PastYear[]; /** This year to the last approved payment; after `printedTo` the approved payments are our estimate. */ years: number[]; base: number[]; printedTo: number; /** Percent a year, for years ahead. */ inflation: number; cats: Cat[]; /** Approved payments, and past ones where the record lists loans, by what they paid for. */ items: ItemsByYear; projects: ProposedLoan[]; aid: AidKinds; /** The rate the town plans with, in percent. */ assumed: number;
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
  const [saved, setSaved] = useState<Scenario[]>([]);
  const [compare, setCompare] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("projects");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [popup, setPopup] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);

  // Read after the first paint: the server can't know what this tab holds.
  useEffect(() => {
    const s = readSaved();
    if (s) {
      setChanges(s.changes); setOwn(s.own); setSaved(s.scenarios ?? []); setApprovedToo(s.approvedToo !== false);
      if (num(s.rate)) setRate(s.rate);
      if (s.plan === planInUrl()) setOn(new Set(s.on));
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem(KEY, JSON.stringify({ plan: planInUrl(), on: [...on], changes, own, rate, approvedToo, scenarios: saved } satisfies Saved)); } catch { /* private window: the plan lasts until the page is left */ }
  }, [ready, on, changes, own, rate, approvedToo, saved]);
  // Links to the project list (the figures under the planner) open that tab, in the pop-up where there is no side panel.
  useEffect(() => {
    const go = () => {
      if (window.location.hash !== "#projects" && window.location.hash !== "#own") return;
      setTab("projects"); setEditing(null);
      if (!window.matchMedia("(min-width: 64rem)").matches) setPopup(true);
    };
    const click = (e: MouseEvent) => { if ((e.target as Element).closest?.('a[href="#projects"]')) setTimeout(go); };
    go();
    window.addEventListener("hashchange", go); document.addEventListener("click", click);
    return () => { window.removeEventListener("hashchange", go); document.removeEventListener("click", click); };
  }, []);

  const loansFor = (m: Mix) => new Map<string, Project>([...projects.map((p) => settle(p, m.rate, aid, m.changes[p.id])), ...m.own.map((p) => settleOwn(p, m.rate))].map((p) => [p.id, p]));
  const loans = loansFor({ on, changes, own, rate, approvedToo });
  const picked = [...loans.values()].filter((p) => on.has(p.id)), mine = own.filter((p) => on.has(p.id)).length;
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
  const extraFor = (m: Mix, y: number) => (m.approvedToo ? unlocked : []).reduce((s, p) => s + owedIn(p, y) * ((m.rate - assumed) / 100), 0);
  const moves = approvedToo ? unlocked : [], extra = (y: number) => extraFor({ on, changes, own, rate, approvedToo }, y);
  const now = years[0], first = past[0]?.y ?? now, last = Math.max(years.at(-1)!, ...picked.map(lastYear)) + 1;
  const ahead = Array.from({ length: last - now + 1 }, (_, i) => now + i), baseOf = (y: number) => base[y - now] ?? 0;
  /** A year's payments by what they are for: what is approved, any change in rate on loans not borrowed yet, and the picked projects. Null = only a total is known. */
  const itemsAt = (y: number, ps: Project[], m: Mix): Item[] | null => {
    if (y < now) return items[y] ?? null;
    const shift = (m.approvedToo ? unlocked : []).map((l) => ({ cat: l.cat, name: l.name, value: owedIn(l, y) * ((m.rate - assumed) / 100) }));
    return mergeItems([...(items[y] ?? []), ...shift.filter((x) => x.value), ...ps.map((p) => ({ cat: p.cat, name: p.name, value: payment(p, y), maybe: true }))]);
  };
  type Col = { y: number; total: number; items: Item[] | null; was: PastYear | null };
  const cols: Col[] = ahead.map((y) => ({ y, total: baseOf(y) + extra(y) + picked.reduce((s, p) => s + payment(p, y), 0), items: itemsAt(y, picked, { on, changes, own, rate, approvedToo }), was: null }));
  const every: Col[] = [...past.map((p) => ({ y: p.y, total: fromTaxes(p), items: items[p.y] ?? null, was: p })), ...cols];
  const all = [...cats, REST];
  /** An amount as the chart shows it: the town's or one home's, in the dollars of that year or of this one. Past years use that year's own homes and taxes. */
  const priceAt = (y: number) => past.find((p) => p.y === y)?.price ?? (1 + prices / 100) ** (now - y);
  const shareAt = (y: number) => { const p = past.find((x) => x.y === y); return p ? (p.share * value) / home.value : home.perDollar * value; };
  const drawn = (y: number, n: number) => n * (perHome ? shareAt(y) : 1) * (real ? priceAt(y) : 1);
  const homeCost = (y: number, n: number) => n * shareAt(y) * (real ? priceAt(y) : 1);
  const word = (n: number) => (perHome || !n ? dollars(n) : abs(n));
  /** A mix's payments by year ahead, and its highest year. */
  const work = (m: Mix) => {
    const ls = loansFor(m), ps = [...ls.values()].filter((p) => m.on.has(p.id));
    const end = Math.max(years.at(-1)!, ...ps.map(lastYear)) + 1;
    const totals = Array.from({ length: end - now + 1 }, (_, i) => baseOf(now + i) + extraFor(m, now + i) + ps.reduce((s, p) => s + payment(p, now + i), 0));
    const top = totals.reduce((a, t, i) => (drawn(now + i, t) > drawn(now + a, totals[a]) ? i : a), 0), y = now + top;
    return { totals, figures: { y, total: totals[top] * (real ? priceAt(y) : 1), home: homeCost(y, totals[top]), count: ps.length } satisfies Figures };
  };
  const versus = saved.find((x) => x.id === compare), other = versus && work({ ...versus, on: new Set(versus.on) });
  const otherAt = (y: number) => (other && y >= now ? (other.totals[y - now] ?? baseOf(y)) : null);
  /** What a column draws: the whole total, or one category of it when the reader has picked one. */
  const amount = (c: Col) => (focus ? (byCat(c.items ?? [])[focus] ?? 0) : c.total);
  // One scale for every choice, so switching plans or dropping the state aid makes the bars grow and shrink instead of the axis. Costs above the listed ones can stretch it.
  const listed = projects.map((p) => settle(p, assumed, aid, { grant: NO_GRANT })).filter((p) => !focus || p.cat === focus);
  const top = Math.max(1, ...every.map((c) => drawn(c.y, amount(c))), ...cols.map((c) => drawn(c.y, (focus ? (byCat(items[c.y] ?? [])[focus] ?? 0) : baseOf(c.y)) + listed.reduce((s, p) => s + payment(p, c.y), 0))),
    ...(focus ? [] : every.map((c) => drawn(c.y, otherAt(c.y) ?? 0))));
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
  const whose = Math.round(value) === Math.round(home.value) ? "the average home" : "your home";
  // What one more point would do, on the loans that follow this rate.
  const point = [...moves, ...picked.filter((p) => changes[p.id]?.rate === undefined && own.find((o) => o.id === p.id)?.rate === undefined)].reduce((s, p) => s + owedIn(p, peak.y) / 100, 0);
  const until = Math.max(0, ...picked.map(lastYear));

  /** A year's parts in the units the chart is drawn in. */
  const inUnits = (y: number, list: Item[] | null) => list?.map((i) => ({ ...i, value: drawn(y, i.value) })) ?? null;
  /** A column's stacked parts, bottom first: approved by category, then the same order not approved. */
  const parts = (c: Col): { key: string; value: number; bg: string }[] => {
    if (!c.items) return focus ? [] : [{ key: "total", value: c.total, bg: c.was?.aid === null ? MIXED : PAID }];
    return [false, true].flatMap((maybe) => all.filter((x) => !focus || x.id === focus).map((x) => ({ key: `${x.id}-${maybe}`, bg: maybe ? hatch(x.color) : x.color,
      value: c.items!.filter((i) => i.cat === x.id && !!i.maybe === maybe).reduce((s, i) => s + i.value, 0) })));
  };
  const present = all.filter((x) => shown.some((c) => c.items?.some((i) => i.cat === x.id)));

  // The steps from what has been paid to what could be.
  const mixOf = (m: Mode): Mix => ({ on: setFor(m, projects), changes, own: [], rate, approvedToo });
  const highest = (totals: number[]) => totals.reduce((a, t, i) => (drawn(now + i, t) > drawn(now + a, totals[a]) ? i : a), 0);
  const plans = (["none", "likely", "all"] as const).map((m) => { const w = work(mixOf(m)), i = highest(w.totals); return { m, y: now + i, value: drawn(now + i, w.totals[i]) }; });
  const today = drawn(now, cols[0].total);
  const show1 = (y: number) => { setFocus(null); go(y); };
  const steps1: Step[] = [
    { id: "past", title: "Where it has been", figure: word(today), note: low && high ? `This year, ${fy(now)}. From ${fy(known[0].y)} to ${fy(known.at(-1)!.y)} it was ${word(paidIn(low))} to ${word(paidIn(high))}.` : `This year, ${fy(now)}.`, active: year === now, onShow: () => show1(now) },
    ...plans.map((p, i) => ({ id: p.m, title: ["Already agreed", "Add the likely votes", "Add everything listed"][i], figure: word(p.value),
      note: `Highest year, ${fy(p.y)}. ${p.value - (i ? plans[i - 1].value : today) >= 0 ? "+" : "−"}${word(Math.abs(p.value - (i ? plans[i - 1].value : today)))} ${i ? "over the step before" : "over this year"}.`,
      active: mode === p.m && year === p.y, onShow: () => { pickMode(p.m); show1(p.y); } })),
  ];
  const under = cols.find((c) => c.y > peak.y && drawn(c.y, c.total) < today);
  const back = `With the plan on screen, payments are highest in ${fy(peak.y)}${under ? ` and drop below this year's in ${fy(under.y)}, if nothing else is borrowed by then` : ""}.`;
  const snaps = [...new Set([now, peak.y, printedTo, Math.min(printedTo + 8, last)])].sort((a, b) => a - b);

  const starts = Array.from({ length: Math.max(printedTo + 5, ...projects.map(firstYear)) - years[1] + 1 }, (_, i) => years[1] + i);

  const changeAll = (cost: Change["cost"]) => setChanges((all) => Object.fromEntries(projects.map((p) => [p.id, { ...all[p.id], cost }])));
  const countAid = (count: boolean) => setChanges((all) => Object.fromEntries(projects.map((p) => [p.id, { ...all[p.id], grant: count ? (p.aid ? undefined : all[p.id]?.grant) : p.aid || all[p.id]?.grant ? NO_GRANT : undefined }])));
  const setOwnList = (next: OwnLoan[]) => { setOwn(next); setOn((o) => new Set([...o].filter((id) => !id.startsWith("own-") || next.some((p) => p.id === id)))); };
  const changed = own.length > 0 || rate !== assumed || !approvedToo || Object.values(changes).some((c) => Object.values(c).some((v) => v !== undefined)) || mode !== "likely";
  const reset = () => { setChanges({}); setOwn([]); setRate(assumed); setApprovedToo(true); setEditing(null); pickMode("likely"); };
  const figures: Figures = { y: peak.y, total: peak.total * (real ? priceAt(peak.y) : 1), home: homeCost(peak.y, peak.total), count: picked.length };
  const save = (name: string) => setSaved((all) => [...all, { id: `s-${crypto.getRandomValues(new Uint32Array(2)).join("")}`, name, on: [...on], changes, own, rate, approvedToo, figures, whose }].slice(0, MAX_SAVED));
  const openSaved = (id: string) => { const x = saved.find((y) => y.id === id); if (!x) return; setOn(new Set(x.on)); setChanges(x.changes); setOwn(x.own); setRate(x.rate); setApprovedToo(x.approvedToo); setEditing(null); };
  // Opening settings lines the workbench up with the window, so the chart and the Done button are both on it.
  const openSettings = (e: Editing | null) => { setEditing(e); if (e) document.getElementById("planner")?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const panel = (inPopup: boolean) => <BorrowingPanel tab={tab} onTab={setTab} editing={editing} onEditing={inPopup ? setEditing : openSettings} on={on} own={own} now={figures} compare={compare}
    // Figures for saved mixes follow today's home value and price choices.
    saved={saved.map((x) => ({ ...x, whose, figures: work({ ...x, on: new Set(x.on) }).figures }))}
    modes={MODES} mode={mode} onMode={(m) => pickMode(m as Mode)} onToggle={toggle} onChange={change} onOwn={setOwnList} onAdd={addOwn} onReset={changed ? reset : undefined}
    onSave={save} onOpen={openSaved} onCompare={setCompare} onDelete={(id) => { setSaved((all) => all.filter((x) => x.id !== id)); if (compare === id) setCompare(null); }}
    onMany={(ids, count) => setOn((s) => new Set(count ? [...s, ...ids] : [...s].filter((i) => !ids.includes(i))))}
    assume={{ s: { rate, aid, cats: cats.filter((c) => c.id !== "water"), onHome, whose, starts, until: last }, projects, changes, loans, assumed, approvedToo, value, average: home.value,
      onRate: setRate, onApprovedToo: setApprovedToo, onValue: setValue, onAll: changeAll, onAid: countAid, onLeave: inPopup ? () => setPopup(false) : undefined,
      pointNote: point > 0 && <p className="mt-1.5 leading-snug text-stone-700" aria-live="polite">Each extra point adds about <strong className="tabular-nums">{abs(point)}</strong> in {fy(peak.y)}, or <strong className="tabular-nums">{dollars(onHome(point))}</strong> on {whose}.</p> }} />;
  const tiles: [string, string, string][] = [
    ["Highest year ahead", word(drawn(peak.y, peak.total)), `${fy(peak.y)}${perHome ? `, on ${whose}` : `, ${dollars(homeCost(peak.y, peak.total))} on ${whose}`}`],
    ["New loans", picked.length ? abs(borrowed) : "None", picked.length ? `${picked.length} project${picked.length === 1 ? "" : "s"}${mine ? `, ${mine} your own` : ""}, ${rate}%` : "Only what is approved"],
    ["Interest on them", picked.length ? abs(interest) : "$0", until ? `Last paid off in ${fy(until)}` : "No new loans"],
    ["State aid and grants", aided ? abs(aided) : "$0", aided ? "Nobody has approved it" : "None counted"],
  ];

  return (
    <div id="planner" className="scroll-mt-28">
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] bench:h-[calc(100dvh-7.5rem)] bench:items-stretch [&>*]:min-w-0">
        <section id="projects" aria-label="Change the plan" className="sticky top-28 flex h-[calc(100dvh-7.5rem)] scroll-mt-28 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm max-lg:hidden bench:static bench:h-auto bench:min-h-0">
          {panel(false)}
        </section>

        <div className="flex min-w-0 flex-col gap-4 bench:min-h-0 bench:overflow-y-auto">
          <PictureCard id="plan-title" icon="Landmark" title="Yearly debt payments" className="shrink-0"
            side={<span role="group" aria-label="Show payments" className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white text-xs font-medium">
              {([[false, "Whole town"], [true, "Per home"]] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={perHome === v} onClick={() => setPerHome(v)} className={`h-8 px-3 ${perHome === v ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{l}</button>)}
            </span>}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4" aria-live="polite">
              {tiles.map(([k, v, note]) => <div key={k} className="min-w-0"><dt className="text-xs text-stone-600">{k}</dt><dd className="font-display text-xl font-semibold leading-tight tabular-nums text-[var(--brand-ink)]">{v}</dd><dd className="text-xs leading-snug text-stone-600">{note}</dd></div>)}
            </dl>
          <p className="mt-2 text-xs text-stone-600">{perHome ? `Each year's share of ${whose}'s tax bill, in dollars` : "Paid from taxes each year, in $ millions"}{real && `, at ${fy(now)} prices`}</p>
          <div className={`mt-1 flex ${dense ? "gap-px" : n > 11 ? "gap-px sm:gap-0.5" : "gap-1"}`} role="group" aria-label="Pick a year to see what changes">
            {shown.map((c) => {
              const sel = c.y === year, v = drawn(c.y, amount(c)), figure = (sel || !dense) && v > 0, unsure = c.items?.filter((i) => i.maybe && (!focus || i.cat === focus)).reduce((s, i) => s + i.value, 0) ?? 0;
              return (
                <button key={c.y} type="button" aria-pressed={sel} onClick={() => setYear(c.y)}
                  aria-label={`${fy(c.y)}: ${word(v)}${c.was ? " paid" : unsure > 0 ? `, of which ${word(drawn(c.y, unsure))} not approved yet` : ""}${otherAt(c.y) !== null ? `, ${word(drawn(c.y, otherAt(c.y)!))} in ${versus!.name}` : ""}`}
                  className={`min-w-0 flex-1 rounded-lg pb-1 pt-1 ${sel ? "bg-stone-100 ring-2 ring-[var(--brand)]" : "hover:bg-stone-50"}`}>
                  <span className={`relative flex h-40 flex-col justify-end lg:h-48 bench:h-[clamp(9rem,24dvh,18rem)] ${dense ? "" : n > 11 ? "px-px sm:px-0.5" : "px-0.5 sm:px-1.5"}`}>
                    {figure && <span className={`mb-0.5 flex justify-center whitespace-nowrap text-[10px] font-medium tabular-nums text-stone-800 ${n > 11 && !sel ? "max-sm:hidden" : ""} ${n > 11 ? "" : "sm:text-xs"}`}>{!perHome ? (v / 1e6).toFixed(1) : v < 1000 ? Math.round(v) : <><span className={n > 11 ? "hidden" : "max-sm:hidden"}>{Math.round(v).toLocaleString("en-US")}</span><span className={n > 11 ? "" : "sm:hidden"}>{(v / 1000).toFixed(1)}K</span></>}</span>}
                    {parts(c).reverse().map((p) => p.value > 0 && <span key={p.key} aria-hidden className={`block shadow-[inset_0_1px_0_#fff] transition-[height] duration-300 motion-reduce:transition-none ${c.y > printedTo ? "opacity-75" : ""}`} style={{ height: `${(drawn(c.y, p.value) / top) * 86}%`, background: p.bg }} />)}
                    {!focus && otherAt(c.y) !== null && <span aria-hidden className="absolute inset-x-0 border-t-2 border-dashed border-stone-900" style={{ bottom: `${(drawn(c.y, otherAt(c.y)!) / top) * 86}%` }} />}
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
            <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-700">
            <label className="flex min-h-9 items-center gap-2"><input type="checkbox" checked={real} onChange={(e) => setReal(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />Adjust for inflation</label>
            {real && <span className="inline-flex items-center gap-2"><label htmlFor={`${uid}-p`}>Years ahead, prices rise</label><RateBox id={`${uid}-p`} rate={prices} onChange={setPrices} /><span>a year</span></span>}
            </span>
          </div>
          <ul className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-stone-700" aria-label="Colors. Pick one to see it alone.">
            {present.map((x) => <li key={x.id}><button type="button" aria-pressed={focus === x.id} onClick={() => setFocus(focus === x.id ? null : x.id)} className={`inline-flex min-h-7 items-center gap-1.5 rounded-md border px-1.5 ${focus === x.id ? "border-[var(--brand)] bg-stone-100 font-semibold" : "border-stone-200 hover:border-[var(--brand)]"}`}><Swatch color={x.color} />{x.label}</button></li>)}
            {focus && <li><button type="button" onClick={() => setFocus(null)} className={`min-h-8 px-1 ${link}`}>Show all</button></li>}
          </ul>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
            {([["Solid: approved or paid", SOLID_KEY, true], ["Hatched: not approved", hatch(SOLID_KEY), shown.some((c) => c.items?.some((i) => i.maybe))], ["Total only, paid from taxes", PAID, !focus && shown.some((c) => !c.items && c.was && c.was.aid !== null)], ["Total only, taxes and state money", MIXED, !focus && shown.some((c) => !c.items && c.was && c.was.aid === null)]] as const).map(([l, bg, on]) => on && <li key={l} className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: bg }} />{l}</li>)}
            {shown.some((c) => c.y > printedTo) && <li>Faded, after {fy(printedTo)}: our estimate</li>}
            {versus && !focus && <li className="flex items-center gap-1.5 font-medium text-stone-800"><span aria-hidden className="w-4 border-t-2 border-dashed border-stone-900" />{versus.name}<button type="button" onClick={() => setCompare(null)} className={link}>Hide</button></li>}
          </ul>
          {real && <p className="text-xs leading-snug text-stone-600">Everything is shown at {fy(now)} prices. A loan payment stays about the same in dollars, so it feels smaller as prices and pay rise.</p>}
          {((low && high && start0 < now) || start0 + n - 1 > printedTo) && <details className="group/why mt-1">
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1 text-xs font-medium text-[var(--brand)] hover:underline [&::-webkit-details-marker]:hidden"><Icon name="ChevronRight" size={13} className="transition-transform group-open/why:rotate-90" />Is this year typical, and why do the bars fall?</summary>
          {low && high && start0 < now && <p className="mt-2 text-sm leading-snug text-stone-700">
            <strong>Is this year typical?</strong> From {fy(known[0].y)} to {fy(known.at(-1)!.y)}, {perHome ? `${whose} paid` : "taxes paid"} between {word(paidIn(low))} ({fy(low.y)}) and {word(paidIn(high))} ({fy(high.y)}) a year{units}. {drawn(now, cols[0].total) > paidIn(high) ? "This year is higher than all of them." : `This year is ${word(drawn(now, cols[0].total))}.`}
            {" "}The state helped repay old school loans until FY23. That money isn&apos;t in the darker gray bars.
          </p>}
          {start0 + n - 1 > printedTo && <p className="mt-2 text-sm leading-snug text-stone-700"><strong>Why it falls to zero:</strong> later years hold only the loans on this page. The town will almost surely borrow for other things by then.</p>}
          </details>}
          </PictureCard>

          <PictureCard id="year-title" icon="TrendingUp" title={year < now ? `What the town paid in ${fy(year)}` : year === now ? `This year, ${fy(year)}` : `${fy(year)}, and what changes`}
            className="shrink-0"
            side={<span className="flex gap-1">
              {([["ArrowLeft", -1, "The year before"], ["ArrowRight", 1, "The next year"]] as const).map(([ic, d, l]) => { const to = every[at + d]?.y, off = !to;
                return <button key={ic} type="button" aria-label={l} disabled={off} onClick={() => to && go(to)} className="grid h-8 w-8 place-items-center rounded-lg border border-stone-200 text-[var(--brand)] hover:border-[var(--brand)] disabled:text-stone-300 disabled:hover:border-stone-200"><Icon name={ic} size={15} /></button>; })}
            </span>}>
            {(perHome || real) && <p className="mb-1 text-xs text-stone-600">{perHome && <>On {whose}&apos;s tax bill. </>}{real && <>At {fy(now)} prices.</>}</p>}
            {year > printedTo && <p className="mb-1 text-xs leading-snug text-stone-600">Our estimate: the town&apos;s totals stop at {fy(printedTo)}.</p>}
            {col.items && <YearBreakdown cats={all} items={inUnits(year, col.items)!} before={before ? inUnits(before.y, before.items) : null} year={fy(year)} last={before ? fy(before.y) : ""} fmt={word} focus={focus} />}
            {col.was && <div className={col.items ? "mt-3 border-t border-stone-200 pt-1" : ""}><PastPanel c={col} before={before} word={word} drawn={drawn} /></div>}
          </PictureCard>
        </div>
      </div>

      {/* Small screens: the same panel in a pop-up, opened from a bar that stays at the foot of the chart. */}
      <div className="sticky bottom-2 z-10 mt-3 flex items-center gap-3 rounded-2xl border border-stone-300 bg-white p-2.5 shadow-lg lg:hidden">
        <p className="min-w-0 flex-1 text-xs leading-snug text-stone-700">Highest year {fy(peak.y)}: <strong className="tabular-nums">{dollars(homeCost(peak.y, peak.total))}</strong> on {whose}</p>
        <button type="button" onClick={() => setPopup(true)} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-sm font-semibold text-white"><Icon name="PencilLine" size={15} />Change the plan</button>
      </div>
      <Modal open={popup} onClose={() => { setPopup(false); setEditing(null); }} title="Change the plan" size="md"
        footer={!editing && <div className="flex items-center gap-3 text-xs text-stone-700"><p className="min-w-0 flex-1" aria-live="polite">Highest year {fy(peak.y)}: <strong className="tabular-nums">{abs(figures.total)}</strong>, <strong className="tabular-nums">{dollars(figures.home)}</strong> on {whose}</p><button type="button" onClick={() => { setPopup(false); setEditing(null); }} className="h-10 shrink-0 rounded-lg bg-[var(--brand)] px-3 text-sm font-semibold text-white">See the chart</button></div>}>
        <div className="-mx-5 -my-4 flex h-[65dvh] flex-col">{panel(true)}</div>
      </Modal>

      <PictureCard id="playout-title" icon="Milestone" title="How borrowing could play out" className="mt-4">
        <p className="mb-3 text-sm text-stone-600">Four steps, from what taxes pay now to what they would pay if every listed project were approved. Pick a step to see it on the chart.</p>
        <PlayOut steps={steps1} back={back} cats={all} years={snaps} fmt={(n) => (n >= 999_500 ? `$${(n / 1e6).toFixed(1)}M` : word(n))} rows={snaps.map((y) => inUnits(y, cols[y - now]?.items ?? itemsAt(y, picked, { on, changes, own, rate, approvedToo })) ?? [])} />
      </PictureCard>
    </div>
  );
}

/** A year already paid: what was paid, against the year before, the whole budget and what was still owed. */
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
      <p className="mt-2 text-xs leading-snug text-stone-600">{p ? "From the state's files on town finances." : "From the capital committee's December 2026 report."}</p>
    </>
  );
}
