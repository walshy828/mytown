"use client";
/**
 * The borrowing planner's side panel: pick a starting plan and projects, edit one (the panel turns into its settings, with Cancel and Done),
 * change the assumptions, and save mixes to compare. Beside the chart on wide screens, in a pop-up on small ones. State lives in `BorrowingPlanner`.
 */
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/visual";
import { type AidKinds, amountOf, type Cat, type Change, firstYear, type Grant, interestOf, lastYear, listedGrant, NO_GRANT, OWN_CAT, type OwnLoan, parseCost, parseRate, payment, type Project } from "@/lib/borrowing-shared";
import type { Aid, AidLink, ProposedLoan } from "@/lib/money-plan";

export const fy = (y: number) => `FY${String(y).slice(2)}`;
export const abs = (n: number) => (Math.abs(n) >= 999_500 ? `$${(Math.abs(n) / 1e6).toFixed(Math.abs(n) >= 1e7 ? 1 : 2)}M` : `$${Math.round(Math.abs(n) / 1e3)}K`);
export const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
export const link = "font-medium text-[var(--brand)] hover:underline";
const field = "h-9 rounded-lg border border-stone-300 bg-white text-sm";
const TERMS = [5, 10, 15, 20, 25, 30];
export const MAX_OWN = 12;

export type Shared = {
  /** The rate picked for every new loan. */ rate: number; onHome: (n: number) => number; /** "the average home" or "your home" */ whose: string;
  /** Kinds of state aid, by key. */ aid: AidKinds;
  /** What borrowing is for, in chart order. */ cats: Cat[];
  /** First-payment years to choose from. */ starts: number[]; /** The last year the chart shows. */ until: number;
};

/** A cost in millions. What is typed counts at once when it reads as an amount; the box tidies itself on leaving. */
function CostBox({ id, usd, onChange }: { id: string; usd: number | null; onChange: (usd: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && text.trim() !== "" && parseCost(text) === null;
  return (
    <span className="inline-flex items-center gap-1 text-sm text-stone-600">$
      <input id={id} inputMode="decimal" autoComplete="off" aria-invalid={bad} value={text ?? (usd === null ? "" : String(Number((usd / 1e6).toFixed(3))))}
        onBlur={() => setText(null)} onChange={(e) => { setText(e.target.value); const n = parseCost(e.target.value); if (n) onChange(n); }}
        className={`${field} w-20 px-2 tabular-nums text-stone-900 ${bad ? "border-[var(--status-urgent)]" : ""}`} />million
    </span>
  );
}

/** An interest rate, or with `max` another share, in percent. */
export function RateBox({ id, rate, max, onChange }: { id: string; rate: number; max?: number; onChange: (rate: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && text.trim() !== "" && parseRate(text, max) === null;
  return (
    <span className="inline-flex items-center gap-1 text-sm text-stone-600">
      <input id={id} inputMode="decimal" autoComplete="off" aria-invalid={bad} value={text ?? String(Number(rate.toFixed(2)))}
        onBlur={() => setText(null)} onChange={(e) => { setText(e.target.value); const n = parseRate(e.target.value, max); if (n !== null) onChange(n); }}
        className={`${field} ${max ? "w-16" : "w-14"} px-2 tabular-nums text-stone-900 ${bad ? "border-[var(--status-urgent)]" : ""}`} />%
    </span>
  );
}

function YearPick({ id, value, starts, onChange }: { id: string; value: number; starts: number[]; onChange: (y: number) => void }) {
  return <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={`${field} px-2`}>{starts.map((y) => <option key={y} value={y}>{fy(y)}</option>)}</select>;
}

export const MAX_SAVED = 6;
const label = "block text-xs font-medium text-stone-700";
const primary = "h-9 rounded-lg bg-[var(--brand)] px-3 text-sm font-semibold text-white";
const secondary = "h-9 rounded-lg border border-stone-300 bg-white px-3 text-sm font-medium text-stone-800 hover:border-[var(--brand)]";
const choice = (sel: boolean) => `h-9 rounded-lg border px-3 text-sm font-medium ${sel ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-800 hover:border-[var(--brand)]"}`;

/** The headline figures of a mix: its highest year ahead, for the town and for one home, and how many projects it counts. */
export type Figures = { y: number; total: number; home: number; count: number };
/** A saved mix. `figures` are worked out again whenever the assumptions about the home or prices change. */
export type Scenario = { id: string; name: string; on: string[]; changes: Record<string, Change>; own: OwnLoan[]; rate: number; approvedToo: boolean; figures: Figures; whose: string };
export type Assume = {
  s: Shared; projects: ProposedLoan[]; changes: Record<string, Change>; loans: Map<string, Project>; assumed: number; approvedToo: boolean; value: number; average: number; pointNote: React.ReactNode;
  onRate: (r: number) => void; onApprovedToo: (v: boolean) => void; onValue: (v: number) => void; onAll: (cost: Change["cost"]) => void; /** Count the expected state aid on every listed project, or none of it. */ onAid: (count: boolean) => void; /** A link out of the panel was followed. */ onLeave?: () => void;
};
const isChanged = (c: Change, p: ProposedLoan) => c.cost !== undefined || c.grant !== undefined || (c.fy !== undefined && c.fy !== p.fy) || c.rate !== undefined;
const aidWord = (p: ProposedLoan, aid: AidKinds) => ([...(p.aid ? [p.aid] : []), ...(p.try ?? [])].some((k) => aid[k]) ? "State aid" : "Grant");

function Costs({ loan, s }: { loan: Project; s: Shared }) {
  if (!loan.amount) return <p className="text-xs leading-snug text-stone-600">The grant pays for all of it, so the town borrows nothing.</p>;
  const first = payment(loan, firstYear(loan));
  return (
    <p className="text-xs leading-snug text-stone-600">
      {firstYear(loan) > s.until ? <>First payment in {fy(firstYear(loan))}, after the years shown. </> : <>Paid {fy(firstYear(loan))} to {fy(lastYear(loan))}. </>}
      First year {abs(first)}, or {dollars(s.onHome(first))} on {s.whose}. All {loan.term} years with interest: {dollars(s.onHome(loan.amount + interestOf(loan)))} on {s.whose}.
    </p>
  );
}

/** "41%", "18.5%" */
const pct = (n: number) => `${Math.abs(n - Math.round(n)) < 0.35 ? Math.round(n) : n.toFixed(1)}%`;
const grantWord = (g: Grant) => (g.kind === "pct" ? pct(g.value) : abs(g.value));

const Links = ({ links }: { links: AidLink[] }) => <>{links.map((l, i) => <span key={l.label}>{i > 0 && " · "}<Link href={l.href ?? l.cite!.href} className={link}>{l.label}</Link></span>)}</>;

/** State aid or a grant: none, a percent of the cost, or dollars, with the rates on record one tap away. */
function GrantEdit({ id, name, loan, word, kinds = [], note, links, onChange }: { id: string; name: string; loan: Project; word: string; kinds?: Aid[]; note?: string; links?: AidLink[]; onChange: (g: Grant) => void }) {
  // Which box is open while its amount is still 0; otherwise the grant itself says.
  const [asked, setAsked] = useState<Grant["kind"] | null>(null);
  const g = loan.grant, mode = g.value > 0 ? g.kind : asked ?? "none";
  const pick = (k: "none" | Grant["kind"]) => {
    if (k === mode) return;
    if (k === "none") { setAsked(null); onChange(NO_GRANT); return; }
    const usd = loan.aid || (loan.cost * (kinds[0]?.pct ?? 25)) / 100;
    setAsked(k);
    onChange(k === "pct" ? { kind: "pct", value: Number(((usd / loan.cost) * 100).toFixed(2)) } : { kind: "usd", value: Math.round(usd / 1000) * 1000 });
  };
  const set = (next: Grant) => { setAsked(next.kind); onChange(next); };
  return (
    <div role="group" aria-label={`${word} for ${name}`} className="border-t border-stone-200 pt-2">
      <p className="text-xs font-medium text-stone-700">{word}{word === "Grant" ? " or other money the town doesn\u2019t repay" : " or a grant"}</p>
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        <span className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white">
          {([["none", "None"], ["pct", "Percent"], ["usd", "Dollars"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={mode === k} onClick={() => pick(k)} className={`h-9 border-l border-stone-200 px-2.5 text-xs font-medium first:border-l-0 ${mode === k ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{l}</button>
          ))}
        </span>
        {mode === "pct" && <><label htmlFor={`${id}-g`} className="sr-only">Percent of the cost</label><RateBox id={`${id}-g`} rate={g.value} max={100} onChange={(value) => set({ kind: "pct", value })} /><span className="text-sm text-stone-600">of the cost</span></>}
        {mode === "usd" && <><label htmlFor={`${id}-g`} className="sr-only">Amount off the cost</label><CostBox id={`${id}-g`} usd={g.value || null} onChange={(value) => set({ kind: "usd", value })} /><span className="text-sm text-stone-600">off the cost</span></>}
      </div>
      {loan.aid > 0 && (
        <div className="mt-2">
          <div aria-hidden className="flex h-2.5 overflow-hidden rounded-full bg-stone-200"><span className="bg-[var(--brand)]" style={{ width: `${(loan.amount / loan.cost) * 100}%` }} /></div>
          <p className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs tabular-nums text-stone-700"><span><strong>{loan.amount ? abs(loan.amount) : "$0"}</strong> the town borrows</span><span><strong>{abs(loan.aid)}</strong> {word === "Grant" ? "paid by others" : "from the state or a grant"}</span></p>
        </div>
      )}
      {note && <p className="mt-2 text-xs leading-snug text-stone-700">{note} {links && <Links links={links} />}</p>}
      {kinds.length > 0 && (
        <ul className="mt-2 space-y-2">
          {kinds.map((k) => { const sel = g.kind === "pct" && g.value === k.pct; return (
            <li key={k.label} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-2.5">
              <button type="button" aria-pressed={sel} aria-label={`Use ${k.pct}%, ${k.label}`} onClick={() => { setAsked(null); onChange({ kind: "pct", value: k.pct }); }}
                className={`h-9 rounded-lg border text-xs font-semibold tabular-nums ${sel ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-[var(--brand)] hover:border-[var(--brand)]"}`}>{sel ? pct(k.pct) : `Try ${pct(k.pct)}`}</button>
              <p className="text-xs leading-snug text-stone-600"><strong className="text-stone-800">{k.label}, {k.pct}%.</strong> {k.note} <Links links={k.links} /></p>
            </li>); })}
        </ul>
      )}
    </div>
  );
}


/** One project in the list: tick it to count it, or press Edit. */
function Row({ name, loan, on, changed, word, tag, editLabel = "Edit", s, onToggle, onEdit }: {
  /** A short word beside the figures, such as "Likely". */ tag?: string; name: string; loan: Project; on: boolean; changed: boolean; word: string; editLabel?: string; s: Shared; onToggle: () => void; onEdit: () => void;
}) {
  const id = useId(), first = payment(loan, firstYear(loan));
  return (
    <li className={`flex items-start gap-2.5 py-2 text-sm ${on ? "" : "text-stone-600"}`}>
      <input id={id} type="checkbox" checked={on} onChange={onToggle} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block cursor-pointer break-words font-medium leading-snug text-stone-900">{name}</label>
        <p className="text-xs leading-snug text-stone-600">
          <strong className="tabular-nums text-stone-800">{abs(loan.cost)}</strong>{tag && <> · <span className="font-semibold text-stone-800">{tag}</span></>} · {loan.amount ? <>from {fy(firstYear(loan))} · {dollars(s.onHome(first))} first year</> : <>paid by the grant</>}
        </p>
        {(changed || loan.aid > 0) && <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs leading-snug text-stone-700">
          {changed && <span className="inline-flex items-center gap-1 font-semibold"><Icon name="PencilLine" size={12} className="text-[var(--brand)]" />Changed by you</span>}
          {loan.aid > 0 && <span className="inline-flex items-center gap-1"><Icon name="HandCoins" size={12} className="text-[var(--brand)]" />{word} {grantWord(loan.grant)}, if approved</span>}
        </p>}
      </div>
      <button type="button" data-edit={loan.id} onClick={onEdit} aria-label={`${editLabel} ${name}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-stone-200 px-2 text-xs font-medium text-[var(--brand)] hover:border-[var(--brand)]"><Icon name="PencilLine" size={13} />{editLabel}</button>
    </li>
  );
}

function ProjectFields({ p, loan, change, s, onChange }: { p: ProposedLoan; loan: Project; change: Change; s: Shared; onChange: (c: Change) => void }) {
  const id = useId(), option = p.options?.find((o) => o.id === change.option) ?? p.options?.[0], listed = amountOf(p, change.option);
  const late = loan.fy - p.fy, changed = isChanged(change, p);
  const kinds = [...new Set([...(p.aid ? [p.aid] : []), ...(p.try ?? [])])].map((k) => s.aid[k]).filter(Boolean), word = aidWord(p, s.aid), was = listedGrant(p, s.aid);
  return (
    <div className="space-y-3 text-sm">
      {p.options && <div>
        <label htmlFor={`${id}-o`} className={label}>Which estimate?</label>
        <select id={`${id}-o`} value={option!.id} onChange={(e) => onChange({ ...change, option: e.target.value, cost: typeof change.cost === "number" ? undefined : change.cost })} className={`${field} mt-0.5 w-full px-2`}>
          {p.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        <p className="mt-1 text-xs leading-snug text-stone-600">{option!.note}</p>
      </div>}
      <div role="group" aria-label={`Cost of ${p.name}`}>
        <label htmlFor={`${id}-c`} className={label}>Cost</label>
        <div className="mt-0.5 flex flex-wrap items-center gap-2">
          <span className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white">
            {([["low", "−25%", "25% less"], [undefined, "Listed", "The listed cost"], ["high", "+25%", "25% more"]] as const).map(([k, l, say]) => (
              <button key={l} type="button" aria-label={say} aria-pressed={change.cost === k} onClick={() => onChange({ ...change, cost: k })}
                className={`h-9 border-l border-stone-200 px-2.5 text-xs font-medium first:border-l-0 ${change.cost === k ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{l}</button>
            ))}
          </span>
          <CostBox id={`${id}-c`} usd={loan.cost} onChange={(usd) => onChange({ ...change, cost: usd })} />
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div><label htmlFor={`${id}-y`} className={label}>First payment</label><div className="mt-0.5"><YearPick id={`${id}-y`} value={firstYear(loan)} starts={s.starts} onChange={(y) => onChange({ ...change, fy: y - 1 === p.fy ? undefined : y - 1 })} /></div></div>
        <div><label htmlFor={`${id}-r`} className={label}>Interest rate</label><div className="mt-0.5"><RateBox id={`${id}-r`} rate={loan.rate} onChange={(r) => onChange({ ...change, rate: r === s.rate ? undefined : r })} /></div></div>
      </div>
      <GrantEdit id={id} name={p.name} loan={loan} word={word} kinds={kinds} note={p.aid_note} links={p.aid_links} onChange={(grant) => onChange({ ...change, grant: grant.kind === was.kind && grant.value === was.value ? undefined : grant })} />
      {changed && <p className="text-xs leading-snug text-stone-600">
        <strong className="text-stone-800">Changed by you{change.grant !== undefined && (loan.aid ? `, ${word.toLowerCase()} ${grantWord(loan.grant)}` : `, no ${word.toLowerCase()}`)}{late !== 0 && `, first payment ${fy(firstYear(loan))}`}{change.rate !== undefined && `, ${loan.rate}% interest`}.</strong> The town&apos;s list: {abs(listed)}, first payment {fy(firstYear(p))}.{change.grant !== undefined && was.value > 0 && ` We started with ${pct(was.value)} state aid.`}{late > 0 && " Waiting often raises the price. We don't add that."}{change.rate !== undefined && ` The other new loans are at ${s.rate}%.`}{" "}
        <button type="button" onClick={() => onChange({ option: change.option })} className={link}>Back to the town&apos;s figures</button>
      </p>}
      <Costs loan={loan} s={s} />
      <p className="border-t border-stone-200 pt-2 text-xs leading-snug text-stone-600"><strong className="text-stone-800">{p.likely ? "Why we expect a vote:" : "About it:"}</strong> {p.why} <Link href={(option ?? p).cite.href} className={link}>Source</Link>{p.topic && <> · <Link href={`/topics/${p.topic}`} className={link}>Follow it</Link></>}{p.aid && <> · <Link href={s.aid[p.aid].links[0].cite?.href ?? s.aid[p.aid].links[0].href!} className={link}>State aid rate</Link></>}{p.aid_links && <> · <Links links={p.aid_links} /></>}</p>
    </div>
  );
}

function CatPick({ id, value, cats, onChange }: { id: string; value: string; cats: Cat[]; onChange: (c: string) => void }) {
  return <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={`${field} w-full px-2`}>{cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>;
}

function OwnFields({ p, loan, s, onChange, onRemove }: { p: OwnLoan; loan: Project; s: Shared; onChange: (p: OwnLoan) => void; onRemove: () => void }) {
  const id = useId();
  return (
    <div className="space-y-3 text-sm">
      <div><label htmlFor={`${id}-k`} className={label}>What is it for?</label><CatPick id={`${id}-k`} value={p.cat ?? OWN_CAT} cats={s.cats} onChange={(cat) => onChange({ ...p, cat })} /></div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div><label htmlFor={`${id}-c`} className={label}>Cost</label><CostBox id={`${id}-c`} usd={p.amount} onChange={(amount) => onChange({ ...p, amount })} /></div>
        <div><label htmlFor={`${id}-y`} className={label}>First payment</label><YearPick id={`${id}-y`} value={firstYear(p)} starts={s.starts} onChange={(y) => onChange({ ...p, fy: y - 1 })} /></div>
        <div><label htmlFor={`${id}-t`} className={label}>Repaid over</label><TermPick id={`${id}-t`} value={p.term} onChange={(term) => onChange({ ...p, term })} /></div>
        <div><label htmlFor={`${id}-r`} className={label}>Interest rate</label><RateBox id={`${id}-r`} rate={p.rate ?? s.rate} onChange={(r) => onChange({ ...p, rate: r === s.rate ? undefined : r })} /></div>
      </div>
      <GrantEdit id={id} name={p.name} loan={loan} word="Grant" onChange={(grant) => onChange({ ...p, grant: grant.value || p.grant ? grant : undefined })} />
      <Costs loan={loan} s={s} />
      <button type="button" onClick={onRemove} className={`inline-flex h-9 items-center gap-1 ${link}`}><Icon name="Trash2" size={14} />Remove this project</button>
    </div>
  );
}

function TermPick({ id, value, onChange }: { id: string; value: number; onChange: (t: number) => void }) {
  return <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={`${field} px-2`}>{TERMS.map((t) => <option key={t} value={t}>{t} years</option>)}</select>;
}

function AddOwn({ starts, cats, onAdd, onCancel }: { cats: Cat[]; starts: number[]; onAdd: (p: Omit<OwnLoan, "id">) => void; onCancel: () => void }) {
  const id = useId(), [name, setName] = useState(""), [usd, setUsd] = useState<number | null>(null), [first, setFirst] = useState(starts[1]), [term, setTerm] = useState(20), [cat, setCat] = useState(OWN_CAT);
  return (
    <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); if (name.trim() && usd) onAdd({ name: name.trim(), amount: usd, fy: first - 1, term, cat }); }}>
      <div><label htmlFor={`${id}-n`} className={label}>What is it?</label><input id={`${id}-n`} value={name} maxLength={60} autoComplete="off" autoFocus onChange={(e) => setName(e.target.value)} className={`${field} w-full px-2`} /></div>
      <div><label htmlFor={`${id}-k`} className={label}>What is it for?</label><CatPick id={`${id}-k`} value={cat} cats={cats} onChange={setCat} /></div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div><label htmlFor={`${id}-c`} className={label}>Cost</label><CostBox id={`${id}-c`} usd={usd} onChange={setUsd} /></div>
        <div><label htmlFor={`${id}-y`} className={label}>First payment</label><YearPick id={`${id}-y`} value={first} starts={starts} onChange={setFirst} /></div>
        <div><label htmlFor={`${id}-t`} className={label}>Repaid over</label><TermPick id={`${id}-t`} value={term} onChange={setTerm} /></div>
      </div>
      <p className="text-xs leading-snug text-stone-600">Counted as a loan repaid from taxes. Once it is added, press Edit on it to take off a grant.</p>
      <div className="flex gap-2">
        <button type="submit" disabled={!name.trim() || !usd} className={`${primary} disabled:bg-stone-300`}>Add to the chart</button>
        <button type="button" onClick={onCancel} className={secondary}>Cancel</button>
      </div>
    </form>
  );
}

/** Interest, home value, prices, and the two changes that reach every listed project. */
function Assumptions({ a }: { a: Assume }) {
  const uid = useId(), [text, setText] = useState<string | null>(null), { s, projects, changes, loans } = a;
  const aided = projects.filter((p) => p.aid), counted = aided.every((p) => changes[p.id]?.grant === undefined), without = projects.every((p) => loans.get(p.id)!.aid === 0);
  const every = (k: Change["cost"]) => projects.every((p) => changes[p.id]?.cost === k);
  return (
    <div className="divide-y divide-stone-100 text-sm [&>*]:py-3 [&>*:first-child]:pt-1">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3"><label htmlFor={`${uid}-r`} className="font-medium text-stone-900">Interest rate on new loans</label><a href="#rates" onClick={a.onLeave} className={`text-xs ${link}`}>How rates work ↓</a></div>
        <div className="mt-1 flex flex-wrap items-center gap-2" role="group" aria-label="Interest rate on new loans">
          <span className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white text-xs font-medium">
            {[-1, 0, 1, 2].map((d) => <button key={d} type="button" aria-pressed={s.rate === a.assumed + d} aria-label={d ? `${Math.abs(d)} point${Math.abs(d) > 1 ? "s" : ""} ${d < 0 ? "lower" : "higher"}, ${a.assumed + d}%` : `The town's planning rate, ${a.assumed}%`} onClick={() => a.onRate(a.assumed + d)}
              className={`h-9 border-l border-stone-200 px-2 first:border-l-0 ${s.rate === a.assumed + d ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{d ? `${d < 0 ? "−" : "+"}${Math.abs(d)} pt` : "Town's plan"}</button>)}
          </span>
          <RateBox id={`${uid}-r`} rate={s.rate} onChange={a.onRate} />
        </div>
        <label className="mt-2 flex items-start gap-2 leading-snug text-stone-700"><input type="checkbox" checked={a.approvedToo} onChange={(e) => a.onApprovedToo(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]" />Use it for approved loans that aren&apos;t locked in yet, too</label>
        {a.pointNote}
      </div>
      <div>
        <label htmlFor={`${uid}-h`} className="block font-medium text-stone-900">Your home&apos;s assessed value</label>
        <span className="relative mt-1 inline-block">
          <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-stone-500">$</span>
          <input id={`${uid}-h`} inputMode="numeric" autoComplete="off" value={text ?? Math.round(a.value).toLocaleString("en-US")} onBlur={() => setText(null)}
            onChange={(e) => { setText(e.target.value); const n = Number(e.target.value.replace(/[^\d]/g, "")); if (n > 0 && n < 1e9) a.onValue(n); }}
            className="h-10 w-36 rounded-lg border border-stone-300 bg-white pl-6 pr-2 tabular-nums" />
        </span>
        {Math.round(a.value) === Math.round(a.average) ? <p className="mt-1 text-xs text-stone-600">This is the average single-family home.</p>
          : <button type="button" onClick={() => { setText(null); a.onValue(a.average); }} className={`ml-2 text-xs ${link}`}>Back to the average home</button>}
      </div>
      <div role="group" aria-label="Change every listed cost at once">
        <p className="font-medium text-stone-900">Every listed cost</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {([["low", "25% less"], [undefined, "As listed"], ["high", "25% more"]] as const).map(([k, l]) => <button key={l} type="button" aria-pressed={every(k)} onClick={() => a.onAll(k)} className={choice(every(k))}>{l}</button>)}
        </div>
      </div>
      {aided.length > 0 && <div role="group" aria-label="State aid on every listed project">
        <p className="font-medium text-stone-900">State aid for school repairs</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {([[true, "Count it", counted], [false, "Count none", without]] as const).map(([v, l, sel]) => <button key={l} type="button" aria-pressed={sel} onClick={() => a.onAid(v)} className={choice(sel)}>{l}</button>)}
        </div>
        <p className="mt-1 text-xs text-stone-600">Expected on {aided.length} projects at {pct(s.aid[aided[0].aid!].pct)}. None of it is approved.</p>
      </div>}
    </div>
  );
}

/** Mixes the reader has saved in this tab: open one again, or draw it on the chart beside what is on screen. */
function Scenarios({ saved, now, compare, onSave, onOpen, onCompare, onDelete }: {
  saved: Scenario[]; now: Figures; compare: string | null; onSave: (name: string) => void; onOpen: (id: string) => void; onCompare: (id: string | null) => void; onDelete: (id: string) => void;
}) {
  const id = useId(), [name, setName] = useState("");
  return (
    <div className="space-y-3 text-sm">
      <form onSubmit={(e) => { e.preventDefault(); onSave(name.trim() || `Scenario ${saved.length + 1}`); setName(""); }}>
        <label htmlFor={id} className="block font-medium text-stone-900">Save what is on screen</label>
        <div className="mt-1 flex gap-2">
          <input id={id} value={name} maxLength={40} autoComplete="off" placeholder={`Scenario ${saved.length + 1}`} onChange={(e) => setName(e.target.value)} className={`${field} min-w-0 flex-1 px-2`} />
          <button type="submit" disabled={saved.length >= MAX_SAVED} className={`${primary} disabled:bg-stone-300`}>Save</button>
        </div>
        <p className="mt-1 text-xs leading-snug text-stone-600">{saved.length >= MAX_SAVED ? "That is the most this page holds. Delete one to save another." : "Kept in this browser tab only, and gone when you close it. We never see it."}</p>
      </form>
      <ul className="space-y-2">
        {saved.map((x) => { const diff = now.home - x.figures.home, on = compare === x.id; return (
          <li key={x.id} className={`rounded-lg border p-2.5 ${on ? "border-[var(--brand)] bg-stone-50" : "border-stone-200"}`}>
            <p className="break-words font-semibold text-stone-900">{x.name}</p>
            <p className="text-xs leading-snug text-stone-600">{x.figures.count} project{x.figures.count === 1 ? "" : "s"} · highest year {fy(x.figures.y)}, {abs(x.figures.total)} · {dollars(x.figures.home)} on {x.whose}</p>
            <p className="text-xs leading-snug text-stone-700">{Math.abs(diff) < 1 ? "Same highest year for your home as on screen." : <>On screen is <strong className="tabular-nums">{dollars(Math.abs(diff))} {diff > 0 ? "more" : "less"}</strong> in its highest year.</>}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => onOpen(x.id)} className={secondary}>Open</button>
              <button type="button" aria-pressed={on} onClick={() => onCompare(on ? null : x.id)} className={choice(on)}>{on ? "Showing on chart" : "Compare on chart"}</button>
              <button type="button" onClick={() => onDelete(x.id)} aria-label={`Delete ${x.name}`} className={`ml-auto inline-flex h-9 items-center gap-1 text-xs ${link}`}><Icon name="Trash2" size={13} />Delete</button>
            </div>
          </li>); })}
      </ul>
    </div>
  );
}

/** A heading over some rows. With `cat` it carries the chart's color and a box that ticks or clears the whole group. */
const Group = ({ title, note, cat, all, some, onAll, children }: { title: string; note: string; cat?: Cat; all?: boolean; /** Part of the group is ticked. */ some?: boolean; onAll?: (count: boolean) => void; children: React.ReactNode }) => (
  <div>
    <h3 className="sticky top-0 z-10 flex items-center gap-2 border-b border-stone-200 bg-white py-1.5 text-sm font-semibold text-stone-900">
      {onAll && <input type="checkbox" ref={(el) => { if (el) el.indeterminate = !!some && !all; }} checked={all} onChange={(e) => onAll(e.target.checked)} aria-label={`Count every project under ${title}`} className="h-5 w-5 shrink-0 accent-[var(--brand)]" />}
      {cat && <><span aria-hidden className="h-3 w-3 shrink-0 rounded-sm" style={{ background: cat.color }} /><Icon name={cat.icon} size={14} className="shrink-0 text-[var(--brand)]" /></>}
      <span className="min-w-0 flex-1 leading-snug">{title}</span><span className="shrink-0 text-xs font-normal tabular-nums text-stone-600">{note}</span>
    </h3>
    <ul className="divide-y divide-stone-100">{children}</ul>
  </div>
);

export type Tab = "projects" | "assumptions" | "saved";
const TABS: { id: Tab; label: string; icon: "ListChecks" | "Scale" | "Pin" }[] = [{ id: "projects", label: "Projects", icon: "ListChecks" }, { id: "assumptions", label: "Assumptions", icon: "Scale" }, { id: "saved", label: "Scenarios", icon: "Pin" }];
/** What is open in place of the list: a project's settings, with what it was when opened (for Cancel), or the form for a new one. */
export type Editing = { id: "new" } | { id: string; was: { change?: Change; own?: OwnLoan; on: boolean }; figures: Figures };

export function BorrowingPanel({ tab, onTab, editing, onEditing, assume, saved, compare, on, own, now, modes, mode, onMode, onToggle, onMany, onChange, onOwn, onAdd, onReset, onSave, onOpen, onCompare, onDelete }: {
  tab: Tab; onTab: (t: Tab) => void; editing: Editing | null; onEditing: (e: Editing | null) => void; assume: Assume; saved: Scenario[]; compare: string | null; on: Set<string>; own: OwnLoan[]; /** What is on screen. */ now: Figures;
  modes: { id: string; label: string; note: string }[]; mode: string | null; onMode: (id: string) => void;
  onToggle: (id: string) => void; /** Tick or clear several at once. */ onMany: (ids: string[], count: boolean) => void; onChange: (id: string, c: Change) => void; onOwn: (own: OwnLoan[]) => void; onAdd: (p: Omit<OwnLoan, "id">) => void; /** Set when there is something to undo. */ onReset?: () => void;
  onSave: (name: string) => void; onOpen: (id: string) => void; onCompare: (id: string | null) => void; onDelete: (id: string) => void;
}) {
  const [by, setBy] = useState<"cat" | "likely">("cat");
  const { s, projects, changes, loans } = assume, body = useRef<HTMLDivElement>(null), list = useRef(0), back = useRef<string | null>(null);
  const project = editing && projects.find((p) => p.id === editing.id), mine = editing && own.find((p) => p.id === editing.id);
  const open = editing?.id === "new" || project || mine ? editing : null;
  // The list comes back where it was left, with the project just edited focused.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    el.scrollTop = open ? 0 : list.current;
    if (!open && back.current) { el.querySelector<HTMLElement>(`[data-edit="${back.current}"]`)?.focus({ preventScroll: true }); back.current = null; }
  }, [open?.id, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = () => { list.current = body.current?.scrollTop ?? 0; };
  const edit = (id: string) => { keep(); onEditing({ id, was: { change: changes[id], own: own.find((p) => p.id === id), on: on.has(id) }, figures: now }); };
  const done = () => { back.current = editing?.id ?? null; onEditing(null); };
  const cancel = () => {
    if (!open || open.id === "new" || !("was" in open)) return done();
    if (open.was.own) onOwn(own.map((p) => (p.id === open.id ? open.was.own! : p))); else onChange(open.id, open.was.change ?? {});
    if (on.has(open.id) !== open.was.on) onToggle(open.id);
    done();
  };

  if (open) {
    const loan = open.id === "new" ? null : loans.get(open.id)!, was = "figures" in open ? open.figures : null;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b border-stone-100 px-3 py-2">
          <button type="button" onClick={cancel} className={`inline-flex min-h-8 items-center gap-1 text-xs ${link}`}><Icon name="ArrowLeft" size={13} />All projects</button>
          <h3 className="break-words font-display text-base font-semibold leading-snug text-[var(--brand-ink)]">{open.id === "new" ? "Add your own project" : (project || mine || undefined)?.name}</h3>
        </div>
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {open.id === "new" ? <AddOwn starts={s.starts} cats={s.cats} onAdd={(p) => { onAdd(p); done(); }} onCancel={done} /> : <>
            <label className="mb-3 flex items-center gap-2 text-sm font-medium text-stone-900"><input type="checkbox" checked={on.has(open.id)} onChange={() => onToggle(open.id)} className="h-5 w-5 accent-[var(--brand)]" />Count it in the chart</label>
            {project ? <ProjectFields p={project} loan={loan!} change={changes[project.id] ?? {}} s={s} onChange={(c) => onChange(project.id, c)} />
              : <OwnFields p={mine!} loan={loan!} s={s} onChange={(n) => onOwn(own.map((x) => (x.id === n.id ? n : x)))} onRemove={() => { onOwn(own.filter((x) => x.id !== open.id)); onEditing(null); }} />}
          </>}
        </div>
        {was && <div className="shrink-0 border-t border-stone-200 px-3 py-2.5">
          <p className="text-xs leading-snug text-stone-700" aria-live="polite">Highest year on {s.whose}: {Math.round(was.home) === Math.round(now.home) ? <><strong className="tabular-nums">{dollars(now.home)}</strong>, {fy(now.y)}</> : <><span className="tabular-nums">{dollars(was.home)}</span> → <strong className="tabular-nums">{dollars(now.home)}</strong>, {fy(now.y)}</>}</p>
          <div className="mt-1.5 flex gap-2"><button type="button" onClick={done} className={`${primary} flex-1`}>Done</button><button type="button" onClick={cancel} className={secondary}>Cancel</button></div>
        </div>}
      </div>
    );
  }

  const likely = projects.filter((p) => p.likely), rest = projects.filter((p) => !p.likely);
  const note = (ps: { id: string }[]) => `${ps.filter((p) => on.has(p.id)).length} of ${ps.length} ticked`;
  const row = (p: ProposedLoan) => <Row key={p.id} name={p.name} loan={loans.get(p.id)!} on={on.has(p.id)} changed={isChanged(changes[p.id] ?? {}, p)} word={aidWord(p, s.aid)} tag={by === "cat" && p.likely ? "Likely" : undefined} s={s} onToggle={() => onToggle(p.id)} onEdit={() => edit(p.id)} />;
  const groups = s.cats.map((c) => ({ c, ps: projects.filter((p) => p.category === c.id) })).filter((g) => g.ps.length);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <fieldset className="shrink-0 px-3 pt-2.5">
        <legend className="sr-only">Start from</legend>
        <p aria-hidden className="text-xs font-medium text-stone-700">Start from{!mode && <span className="font-normal text-stone-600"> · now your own mix</span>}</p>
        <div className="mt-1 grid grid-cols-3 gap-1.5">
          {modes.map((m) => <button key={m.id} type="button" aria-pressed={mode === m.id} title={m.note} onClick={() => onMode(m.id)} className={`rounded-lg border px-1 py-1.5 text-xs font-semibold leading-tight ${mode === m.id ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-200 bg-white text-stone-800 hover:border-[var(--brand)]"}`}>{m.label}</button>)}
        </div>
      </fieldset>
      <div role="group" aria-label="What to change" className="mt-2 flex shrink-0 border-b border-stone-200 px-3">
        {TABS.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => { list.current = 0; onTab(t.id); }} className={`-mb-px inline-flex flex-auto items-center justify-center gap-1 whitespace-nowrap border-b-2 px-1 py-2 text-xs font-semibold ${tab === t.id ? "border-[var(--brand)] text-[var(--brand-ink)]" : "border-transparent text-stone-600 hover:text-stone-900"}`}><Icon name={t.icon} size={13} />{t.label}{t.id === "saved" && saved.length > 0 && ` (${saved.length})`}</button>)}
      </div>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {tab === "projects" && <>
          <p className="pb-1 text-xs leading-snug text-stone-600">None of these is approved. <strong>&ldquo;Likely&rdquo; means likely to come to a vote, not likely to pass.</strong> Tick what to count. Many costs are early placeholders: press Edit to change one.</p>
          <div role="group" aria-label="How to group the projects" className="mb-1 flex items-center gap-2 text-xs text-stone-600">Group by
            <span className="inline-flex overflow-hidden rounded-lg border border-stone-300 bg-white font-medium">
              {([["cat", "What it\u2019s for"], ["likely", "How likely"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={by === v} onClick={() => setBy(v)} className={`h-8 px-2.5 ${by === v ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>{l}</button>)}
            </span>
          </div>
          {by === "cat" ? groups.map((g) => <Group key={g.c.id} cat={g.c} title={g.c.label} note={`${g.ps.filter((p) => on.has(p.id)).length}/${g.ps.length} · ${abs(g.ps.reduce((t, p) => t + loans.get(p.id)!.cost, 0))}`}
            all={g.ps.every((p) => on.has(p.id))} some={g.ps.some((p) => on.has(p.id))} onAll={(v) => onMany(g.ps.map((p) => p.id), v)}>{g.ps.map(row)}</Group>) : <>
            <Group title="Likely to come to a vote" note={note(likely)}>{likely.map(row)}</Group>
            <Group title="Also on the ten-year list" note={note(rest)}>{rest.map(row)}</Group>
          </>}
          <div id="own">
            {own.length > 0 && <Group title="Your own projects" note={note(own)}>{own.map((p) => <Row key={p.id} name={p.name} loan={loans.get(p.id)!} on={on.has(p.id)} changed={false} word="Grant" s={s} onToggle={() => onToggle(p.id)} onEdit={() => edit(p.id)} />)}</Group>}
            {own.length < MAX_OWN ? <button type="button" onClick={() => { keep(); onEditing({ id: "new" }); }} className="mt-2 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-stone-300 text-sm font-medium text-[var(--brand)] hover:border-[var(--brand)]"><span aria-hidden className="text-base leading-none">+</span>Add your own project</button>
              : <p className="mt-2 text-xs text-stone-600">That is the most this page holds. Remove one to add another.</p>}
          </div>
        </>}
        {tab === "assumptions" && <Assumptions a={assume} />}
        {tab === "saved" && <Scenarios saved={saved} now={now} compare={compare} onSave={onSave} onOpen={onOpen} onCompare={onCompare} onDelete={onDelete} />}
      </div>
      {onReset && <div className="shrink-0 border-t border-stone-200 px-3 py-1.5"><button type="button" onClick={onReset} className={`inline-flex min-h-8 items-center gap-1 text-xs ${link}`}><Icon name="Undo2" size={13} />Start over</button></div>}
    </div>
  );
}
