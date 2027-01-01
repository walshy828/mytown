"use client";
/** Build now, or wait? One project, three things to change, and the answer in a sentence. The arithmetic is lib/waiting-shared.ts; nothing typed here is stored or sent. */
import { useId, useState } from "react";
import { abs, dollars } from "@/components/borrowing-projects";
import { Help } from "@/components/help";
import { Icon } from "@/components/visual";
import { parseCost, payment } from "@/lib/borrowing-shared";
import { compare, priceLater, shareNeeded, verdict, yearsCovered } from "@/lib/waiting-shared";

export type WaitProject = { id: string; name: string; cost: number; term: number; /** What the price is, in a few words. */ note: string; aided: boolean };
type Pick = { id: string; pct: number; label: string; note: string };
type Extra = { id: string; project?: string; amount: number; label: string; note: string };
const OWN = "own", TOWN = "#1f3a5f", MAX = 10;
const pct = (n: number) => `${Number(n.toFixed(1))}%`;
const many = (n: number) => `${n} ${n === 1 ? "year" : "years"}`;
const stateFill = "repeating-linear-gradient(135deg, #a3b9d1 0 5px, #dde5ee 5px 8px)";

export function WaitingTool({ projects, prices, shares, extras, start, first, opens, inflation, rate, perHome }: {
  projects: WaitProject[]; prices: Pick[]; shares: Pick[]; extras: Extra[]; start: { years: number; price: string; share: string }; first: string;
  opens: { project: string; now: number }; inflation: number; rate: number; /** The average home's share of $1. */ perHome: number;
}) {
  const uid = useId(), of = (l: Pick[], id: string) => l.find((x) => x.id === id)!.pct;
  const shareFor = (id: string) => (id === opens.project ? of(shares, start.share) : 0);
  const [id, setId] = useState(first), [years, setYears] = useState(start.years), [growth, setGrowth] = useState(of(prices, start.price)), [share, setShare] = useState(shareFor(first));
  const [on, setOn] = useState<string[]>([]), [text, setText] = useState("5"), [own, setOwn] = useState(5e6);
  const p = id === OWN ? { id: OWN, name: "Your project", cost: own, term: 20, note: "A cost you typed.", aided: false } : projects.find((x) => x.id === id)!;
  const offered = extras.filter((x) => !x.project || x.project === id), extra = offered.filter((x) => on.includes(x.id)).reduce((s, x) => s + x.amount, 0);
  const r = compare({ cost: p.cost, years, growth, share, extras: extra }, inflation), v = years ? verdict(r, p.cost) : "same";
  const choose = (next: string) => {
    setId(next); setShare(shareFor(next));
    window.history.replaceState(null, "", next === OWN ? window.location.pathname : `?project=${next}`);   // the project only: a reader's own numbers never go in the address
  };
  const home = (amount: number) => payment({ amount, fy: 0, term: p.term, rate }, 1) * perHome, hm = [home(p.cost), home(r.total)];
  const wait = `Waiting ${many(years)}`, top = Math.max(p.cost, r.price + extra, share ? r.refused : 0);
  const words = { more: <>{wait} would cost the town about <strong>{abs(r.diff)} more</strong>.</>, less: <>{wait} would cost the town about <strong>{abs(r.diff)} less</strong>.</>,
    same: years ? <>{wait} would cost the town <strong>about the same</strong>.</> : <>Move the first slider to wait.</>, depends: <><strong>It depends how you count.</strong> {wait} costs {abs(r.diff)} {r.diff > 0 ? "more" : "less"} in plain dollars, and {abs(r.realDiff)} {r.realDiff > 0 ? "more" : "less"} in today&apos;s money.</> }[v];
  const when = (y: number) => (id === opens.project ? `, opens ${opens.now + y}` : "");

  return (
    <div className="grid gap-x-8 gap-y-4 lg:grid-cols-12 lg:grid-rows-[auto_1fr] [&>*]:min-w-0">
      {/* On a phone the answer sits between the first controls and the rest, so a change stays in view. */}
      <div className="space-y-4 text-sm lg:col-span-5">
        <div>
          <label htmlFor={`${uid}-p`} className="block font-medium text-stone-900">Project</label>
          <select id={`${uid}-p`} value={id} onChange={(e) => choose(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-stone-300 bg-white px-2">
            {projects.map((x) => <option key={x.id} value={x.id}>{x.name}, {abs(x.cost)}</option>)}<option value={OWN}>Another project…</option>
          </select>
          {id === OWN && <p className="mt-2 flex items-center gap-2"><label htmlFor={`${uid}-c`}>Cost today, in $ million</label>
            <input id={`${uid}-c`} inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); const n = parseCost(e.target.value); if (n) setOwn(n); }} className="h-9 w-24 rounded-lg border border-stone-300 bg-white px-2 tabular-nums" /></p>}
          <p className="mt-1 text-xs leading-snug text-stone-600">{p.note}{p.aided && " The schools mark it for the state's repair program, which could help now or later. That aid is left out here."}</p>
        </div>
        <Slide id={`${uid}-y`} label="Wait how long?" value={years} shown={many(years)} max={MAX} step={1} onChange={setYears} />
      </div>
      <div className="space-y-4 text-sm max-lg:order-last lg:col-span-5 lg:row-start-2">
        <div>
          <Slide id={`${uid}-g`} label="Building prices rise each year by" value={growth} shown={pct(growth)} max={10} step={0.1} onChange={setGrowth} />
          <Picks name="Price growth" list={prices} value={growth} onPick={setGrowth} />
        </div>
        <div>
          <Slide id={`${uid}-s`} label="If we wait, the state pays" value={share} shown={share ? `${pct(share)} of the cost` : "nothing"} max={60} step={0.5} onChange={setShare} />
          <Picks name="State share" list={shares} value={share} onPick={setShare} />
        </div>
        {offered.length > 0 && (
          <fieldset>
            <legend className="font-medium text-stone-900">Count other costs of waiting?</legend>
            {offered.map((x) => (
              <label key={x.id} className="mt-1.5 flex min-h-6 items-start gap-2"><input type="checkbox" checked={on.includes(x.id)} onChange={() => setOn(on.includes(x.id) ? on.filter((o) => o !== x.id) : [...on, x.id])} className="mt-0.5 h-4 w-4 accent-[var(--brand)]" />
                <span>{x.label}, {abs(x.amount)} <Help label={x.label}>{x.note}</Help></span></label>))}
          </fieldset>)}
      </div>

      <div className="lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
        <div aria-live="polite">
          <p className="font-display text-xl leading-snug text-[var(--brand-ink)] md:text-2xl">{words}</p>
          {years > 0 && v !== "depends" && v !== "same" && <p className="mt-1 text-sm text-stone-700">In today&apos;s money: {abs(r.realDiff)} {r.realDiff > 0 ? "more" : "less"}. <Help label="Today's money">Other prices, pay and the town&apos;s tax base tend to rise too, so a dollar in {years} years is worth less than one now. We assume prices in general rise {inflation}% a year.</Help></p>}
        </div>
        <ul className="mt-4 space-y-3 text-sm">
          <Bar label={`Build now${when(0)}`} town={p.cost} state={0} extra={0} top={top} />
          <Bar label={`Wait ${many(years)}${when(years)}`} town={r.town} state={r.state} extra={extra} top={top} />
          {share > 0 && years > 0 && <Bar label={`Wait ${many(years)}, and the state says no`} town={r.price} state={0} extra={extra} top={top} />}
        </ul>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
          <Key fill={TOWN}>the town pays</Key>{share > 0 && <Key fill={stateFill}>the state pays</Key>}{extra > 0 && <Key fill="#c99a5b">other costs of waiting</Key>}
        </p>
        <Crossing cost={p.cost} growth={growth} share={share} years={years} extra={extra} />
        <p className="mt-3 border-t border-stone-100 pt-3 text-sm leading-snug text-stone-700">
          <Icon name="House" size={15} className="mr-1 inline-block align-[-2px] text-[var(--brand)]" />The average home&apos;s first yearly payment: <strong className="tabular-nums">{dollars(hm[0])}</strong> if built now, <strong className="tabular-nums">{dollars(hm[1])}</strong> after waiting. <Help label="How we get this">A {p.term}-year loan at {rate}%, split over today&apos;s homes. Payments fall each year after the first.</Help>
        </p>
      </div>
    </div>
  );
}

function Slide({ id, label, value, shown, max, step, onChange }: { id: string; label: string; value: number; shown: string; max: number; step: number; onChange: (n: number) => void }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3"><label htmlFor={id} className="font-medium text-stone-900">{label}</label><span className="shrink-0 font-semibold tabular-nums text-[var(--brand-ink)]">{shown}</span></div>
      <input id={id} type="range" min={0} max={max} step={step} value={value} aria-valuetext={shown} onChange={(e) => onChange(Number(e.target.value))} className="h-8 w-full accent-[var(--brand)]" />
    </div>
  );
}

function Picks({ name, list, value, onPick }: { name: string; list: Pick[]; value: number; onPick: (n: number) => void }) {
  const at = list.find((x) => x.pct === value);
  return (
    <>
      <div role="group" aria-label={name} className="flex flex-wrap gap-1.5">
        {list.map((x) => <button key={x.id} type="button" aria-pressed={x === at} onClick={() => onPick(x.pct)}
          className={`min-h-8 rounded-lg border px-2.5 py-1 text-left text-xs ${x === at ? "border-[var(--brand)] bg-[var(--brand)] font-medium text-white" : "border-stone-300 bg-white text-stone-700 hover:border-[var(--brand)]"}`}>{x.label}{x.pct > 0 && `, ${pct(x.pct)}`}</button>)}
      </div>
      <p className="mt-1 text-xs leading-snug text-stone-600">{at ? at.note : "Your own number."}</p>
    </>
  );
}

const Key = ({ fill, children }: { fill: string; children: React.ReactNode }) => <span><span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-[-1px]" style={{ background: fill }} />{children}</span>;

function Bar({ label, town, state, extra, top }: { label: string; town: number; state: number; extra: number; top: number }) {
  const w = (n: number) => ({ width: `${(n / top) * 100}%` });
  return (
    <li>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="text-stone-800">{label}</span>
        <span className="tabular-nums text-stone-600"><strong className="text-stone-900">{abs(town + extra)}</strong> from the town{state > 0 && <>, {abs(state)} from the state</>}</span></p>
      <span aria-hidden className="mt-1 flex h-6 overflow-hidden rounded-sm bg-stone-100"><span style={{ ...w(town), background: TOWN }} /><span style={{ ...w(extra), background: "#c99a5b" }} /><span style={{ ...w(state), background: stateFill }} /></span>
    </li>
  );
}

/** What the town would pay for each length of wait, against building now: where the line crosses is when rising prices have used up the state's money. */
function Crossing({ cost, growth, share, years, extra }: { cost: number; growth: number; share: number; years: number; extra: number }) {
  const W = 420, H = 170, L = 46, R = 12, T = 14, B = 26, at = (y: number) => priceLater(cost, y, growth) * (1 - share / 100) + extra;
  const all = Array.from({ length: MAX + 1 }, (_, y) => at(y)), lo = Math.min(cost, ...all) * 0.94, hi = Math.max(cost, ...all) * 1.04;
  const x = (y: number) => L + (y / MAX) * (W - L - R), y = (n: number) => T + (1 - (n - lo) / (hi - lo)) * (H - T - B);
  const cross = yearsCovered(share, growth, extra / cost), even = shareNeeded(years, growth, extra / cost);
  return (
    <figure className="mt-4 border-t border-stone-100 pt-3">
      <figcaption className="text-sm leading-snug text-stone-700">
        {share > 0 && cross > 0 ? <>{Number.isFinite(cross) ? <>At these numbers, rising prices{extra > 0 && " and the other costs"} use up the state&apos;s money after <strong>{cross.toFixed(1)} years</strong>.</> : <>With prices flat, the state&apos;s money is never used up.</>} </> : <>Each year of waiting adds to the price. </>}
        {years > 0 && <>To break even on a {years}-year wait, the state would have to pay <strong>{pct(even)}</strong> of the whole cost.</>}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`What the town pays by years waited: ${abs(all[0])} with no wait, ${abs(all[5])} after 5 years, ${abs(all[10])} after 10. Building now costs ${abs(cost)}.`} className="mt-1 w-full max-w-xl">
        {[cost, all[MAX]].map((n, i) => (i && Math.abs(y(n) - y(cost)) < 14 ? null : <text key={i} x={L - 5} y={y(n) + 4} textAnchor="end" fontSize={12} fill="#57534e">{abs(n)}</text>))}
        <line x1={L} x2={W - R} y1={y(cost)} y2={y(cost)} stroke="#78716c" strokeDasharray="4 4" /><text x={W - R} y={y(cost) + 14} textAnchor="end" fontSize={12} fill="#57534e">build now</text>
        <polyline points={all.map((n, i) => `${x(i)},${y(n)}`).join(" ")} fill="none" stroke={TOWN} strokeWidth={2.5} />
        {share > 0 && cross > 0 && cross <= MAX && <circle cx={x(cross)} cy={y(cost)} r={4} fill="white" stroke={TOWN} strokeWidth={2} />}
        <circle cx={x(years)} cy={y(at(years))} r={5.5} fill={TOWN} />
        {[0, 2, 4, 6, 8, 10].map((n) => <text key={n} x={x(n)} y={H - 8} textAnchor={n === 10 ? "end" : "middle"} fontSize={12} fill="#57534e">{n === 10 ? "10 years" : n}</text>)}
      </svg>
      <p className="text-xs text-stone-600">What the town pays, by how long it waits. The scale doesn&apos;t start at zero.</p>
    </figure>
  );
}
