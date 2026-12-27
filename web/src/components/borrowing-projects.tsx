"use client";
/** The list under the borrowing planner: tick projects, change what each costs and when it starts, and add your own. State lives in `BorrowingPlanner`. */
import Link from "next/link";
import { useId, useState } from "react";
import { Icon } from "@/components/visual";
import { type AidKinds, amountOf, type Change, firstYear, type Grant, interestOf, lastYear, listedGrant, NO_GRANT, type OwnLoan, parseCost, parseRate, payment, type Project } from "@/lib/borrowing-shared";
import type { Aid, AidLink, ProposedLoan } from "@/lib/money-plan";

export const fy = (y: number) => `FY${String(y).slice(2)}`;
export const abs = (n: number) => (Math.abs(n) >= 999_500 ? `$${(Math.abs(n) / 1e6).toFixed(Math.abs(n) >= 1e7 ? 1 : 2)}M` : `$${Math.round(Math.abs(n) / 1e3)}K`);
export const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
export const link = "font-medium text-[var(--brand)] hover:underline";
const field = "h-9 rounded-lg border border-stone-300 bg-white text-sm";
const TERMS = [5, 10, 15, 20, 25, 30];
export const MAX_OWN = 12;

type Shared = {
  /** The rate picked for every new loan. */ rate: number; onHome: (n: number) => number; /** "the average home" or "your home" */ whose: string;
  /** Kinds of state aid, by key. */ aid: AidKinds;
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

/** What someone else would pay toward a project, in a word, and what that leaves the town to borrow. Opens the settings. */
function GrantTag({ loan, word, none, open, panel, onClick }: { loan: Project; word: string; /** Say so when there is no grant. */ none?: boolean; open: boolean; panel: string; onClick: () => void }) {
  if (!loan.aid && !none) return null;
  return (
    <button type="button" aria-expanded={open} aria-controls={panel} onClick={onClick}
      className={`inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-left text-xs leading-snug text-stone-800 hover:border-[var(--brand)] ${loan.aid ? "border-stone-300 bg-stone-100" : "border-dashed border-stone-300 bg-white"}`}>
      <Icon name="HandCoins" size={13} className="shrink-0 text-[var(--brand)]" />
      {loan.aid ? <span>{word} {grantWord(loan.grant)}, if approved. Town borrows <strong className="tabular-nums">{loan.amount ? abs(loan.amount) : "nothing"}</strong></span> : <span>No {word.toLowerCase()} counted</span>}
    </button>
  );
}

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

/** A project's cost, which opens its settings: the number and a small pencil are one button. */
function CostButton({ open, name, cost, panel, onClick }: { open: boolean; name: string; cost: string; panel: string; onClick: () => void }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={panel} aria-label={`${cost}. ${open ? "Close the settings for" : "Edit"} ${name}`} title={open ? "Close" : "Edit cost, grants, first payment and rate"} onClick={onClick}
      className={`-my-1 -mr-1.5 inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg px-1.5 font-semibold tabular-nums text-stone-900 hover:bg-stone-100 ${open ? "bg-stone-100" : ""}`}>
      {cost}<Icon name={open ? "ChevronDown" : "PencilLine"} size={14} className="text-[var(--brand)]" />
    </button>
  );
}

function Row({ p, loan, change, on, s, onToggle, onChange }: {
  p: ProposedLoan; loan: Project; change: Change; on: boolean; s: Shared; onToggle: () => void; onChange: (c: Change) => void;
}) {
  const id = useId(), option = p.options?.find((o) => o.id === change.option) ?? p.options?.[0], listed = amountOf(p, change.option);
  const [open, setOpen] = useState(false);
  const late = loan.fy - p.fy, changed = change.cost !== undefined || change.grant !== undefined || late !== 0 || change.rate !== undefined;
  const kinds = [...new Set([...(p.aid ? [p.aid] : []), ...(p.try ?? [])])].map((k) => s.aid[k]).filter(Boolean), word = kinds.length ? "State aid" : "Grant", was = listedGrant(p, s.aid);
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <input id={id} type="checkbox" checked={on} onChange={onToggle} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer break-words font-medium text-stone-900">{p.name}</label>
          <CostButton open={open} name={p.name} cost={abs(loan.cost)} panel={`${id}-e`} onClick={() => setOpen(!open)} />
        </div>
        <GrantTag loan={loan} word={word} none={kinds.length > 0} open={open} panel={`${id}-e`} onClick={() => setOpen(!open)} />
        {p.options && (on || open) && (
              <div>
                <label htmlFor={`${id}-o`} className="block text-xs font-medium text-stone-700">Which estimate?</label>
                <select id={`${id}-o`} value={option!.id} onChange={(e) => onChange({ ...change, option: e.target.value, cost: typeof change.cost === "number" ? undefined : change.cost })} className={`${field} mt-0.5 w-full px-2`}>
                  {p.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
                <p className="mt-1 text-xs leading-snug text-stone-600">{option!.note}</p>
              </div>
        )}
        {open && (
          <div id={`${id}-e`} className="space-y-2 rounded-lg bg-stone-50 p-2.5">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <div role="group" aria-label={`Cost of ${p.name}`}>
                <label htmlFor={`${id}-c`} className="block text-xs font-medium text-stone-700">Cost</label>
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
              <div>
                <label htmlFor={`${id}-y`} className="block text-xs font-medium text-stone-700">First payment</label>
                <div className="mt-0.5"><YearPick id={`${id}-y`} value={firstYear(loan)} starts={s.starts} onChange={(y) => onChange({ ...change, fy: y - 1 === p.fy ? undefined : y - 1 })} /></div>
              </div>
              <div>
                <label htmlFor={`${id}-r`} className="block text-xs font-medium text-stone-700">Interest rate</label>
                <div className="mt-0.5"><RateBox id={`${id}-r`} rate={loan.rate} onChange={(r) => onChange({ ...change, rate: r === s.rate ? undefined : r })} /></div>
              </div>
            </div>
            <GrantEdit id={id} name={p.name} loan={loan} word={word} kinds={kinds} note={p.aid_note} links={p.aid_links} onChange={(grant) => onChange({ ...change, grant: grant.kind === was.kind && grant.value === was.value ? undefined : grant })} />
            {!on && <p className="text-xs leading-snug text-stone-600">Tick this project to count it in the chart.</p>}
          </div>
        )}
        {changed && (
              <p className="text-xs leading-snug text-stone-600">
                <strong className="text-stone-800">Changed by you{change.grant !== undefined && (loan.aid ? `, ${word.toLowerCase()} ${grantWord(loan.grant)}` : `, no ${word.toLowerCase()}`)}{late !== 0 && `, first payment ${fy(firstYear(loan))}`}{change.rate !== undefined && `, ${loan.rate}% interest`}.</strong> The town&apos;s list: {abs(listed)}, first payment {fy(firstYear(p))}.{change.grant !== undefined && was.value > 0 && ` We started with ${pct(was.value)} state aid.`}{late > 0 && " Waiting often raises the price. We don't add that."}{change.rate !== undefined && ` The other new loans are at ${s.rate}%.`}{" "}
                <button type="button" onClick={() => onChange({ option: change.option })} className={link}>Undo my changes</button>
              </p>
        )}
        <Costs loan={loan} s={s} />
        <p className="text-xs leading-snug text-stone-500">{p.why} <Link href={(option ?? p).cite.href} className={link}>Source</Link>{p.topic && <> · <Link href={`/topics/${p.topic}`} className={link}>Follow it</Link></>}{p.aid && <> · <Link href={s.aid[p.aid].links[0].cite?.href ?? s.aid[p.aid].links[0].href!} className={link}>State aid rate</Link></>}{p.aid_links && <> · <Links links={p.aid_links} /></>}</p>
      </div>
    </li>
  );
}

function OwnRow({ p, loan, on, s, onToggle, onChange, onRemove }: { p: OwnLoan; loan: Project; on: boolean; s: Shared; onToggle: () => void; onChange: (p: OwnLoan) => void; onRemove: () => void }) {
  const id = useId(), [open, setOpen] = useState(false);
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <input id={id} type="checkbox" checked={on} onChange={onToggle} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer break-words font-medium text-stone-900">{p.name}</label>
          <CostButton open={open} name={p.name} cost={abs(p.amount)} panel={`${id}-e`} onClick={() => setOpen(!open)} />
        </div>
        <GrantTag loan={loan} word="Grant" open={open} panel={`${id}-e`} onClick={() => setOpen(!open)} />
        {open && <div id={`${id}-e`} className="space-y-2 rounded-lg bg-stone-50 p-2.5"><div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <div><label htmlFor={`${id}-c`} className="block text-xs font-medium text-stone-700">Cost</label><CostBox id={`${id}-c`} usd={p.amount} onChange={(amount) => onChange({ ...p, amount })} /></div>
          <div><label htmlFor={`${id}-y`} className="block text-xs font-medium text-stone-700">First payment</label><YearPick id={`${id}-y`} value={firstYear(p)} starts={s.starts} onChange={(y) => onChange({ ...p, fy: y - 1 })} /></div>
          <div><label htmlFor={`${id}-t`} className="block text-xs font-medium text-stone-700">Repaid over</label><TermPick id={`${id}-t`} value={p.term} onChange={(term) => onChange({ ...p, term })} /></div>
          <div><label htmlFor={`${id}-r`} className="block text-xs font-medium text-stone-700">Interest rate</label><RateBox id={`${id}-r`} rate={p.rate ?? s.rate} onChange={(r) => onChange({ ...p, rate: r === s.rate ? undefined : r })} /></div>
          <button type="button" onClick={onRemove} aria-label={`Remove ${p.name}`} className={`inline-flex h-9 items-center gap-1 text-sm ${link}`}><Icon name="Trash2" size={14} />Remove</button>
          </div>
          <GrantEdit id={id} name={p.name} loan={loan} word="Grant" onChange={(grant) => onChange({ ...p, grant: grant.value || p.grant ? grant : undefined })} />
        </div>}
        <Costs loan={loan} s={s} />
      </div>
    </li>
  );
}

function TermPick({ id, value, onChange }: { id: string; value: number; onChange: (t: number) => void }) {
  return <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={`${field} px-2`}>{TERMS.map((t) => <option key={t} value={t}>{t} years</option>)}</select>;
}

function AddOwn({ starts, onAdd }: { starts: number[]; onAdd: (p: Omit<OwnLoan, "id">) => void }) {
  const id = useId(), [name, setName] = useState(""), [usd, setUsd] = useState<number | null>(null), [first, setFirst] = useState(starts[1]), [term, setTerm] = useState(20), [n, setN] = useState(0);
  return (
    <form className="flex flex-wrap items-end gap-x-4 gap-y-2" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim() || !usd) return;
      onAdd({ name: name.trim(), amount: usd, fy: first - 1, term }); setName(""); setUsd(null); setN(n + 1);
    }}>
      <div className="min-w-0 max-sm:w-full"><label htmlFor={`${id}-n`} className="block text-xs font-medium text-stone-700">What is it?</label><input id={`${id}-n`} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} className={`${field} w-full px-2 sm:w-64`} /></div>
      <div><label htmlFor={`${id}-c`} className="block text-xs font-medium text-stone-700">Cost</label><CostBox key={n} id={`${id}-c`} usd={usd} onChange={setUsd} /></div>
      <div><label htmlFor={`${id}-y`} className="block text-xs font-medium text-stone-700">First payment</label><YearPick id={`${id}-y`} value={first} starts={starts} onChange={setFirst} /></div>
      <div><label htmlFor={`${id}-t`} className="block text-xs font-medium text-stone-700">Repaid over</label><TermPick id={`${id}-t`} value={term} onChange={setTerm} /></div>
      <button type="submit" disabled={!name.trim() || !usd} className="h-9 rounded-lg bg-[var(--brand)] px-3 text-sm font-semibold text-white disabled:bg-stone-300">Add it</button>
    </form>
  );
}

export function BorrowingProjects({ projects, loans, changes, own, on, shared: s, result, onToggle, onChange, onAll, onAid, onOwn, onAdd, onReset }: {
  projects: ProposedLoan[]; loans: Map<string, Project>; changes: Record<string, Change>; own: OwnLoan[]; on: Set<string>; shared: Shared; result: React.ReactNode;
  onToggle: (id: string) => void; onChange: (id: string, c: Change) => void; onAll: (cost: Change["cost"]) => void; /** Count the expected state aid on every listed project, or none of it. */ onAid: (count: boolean) => void; onOwn: (own: OwnLoan[]) => void;
  onAdd: (p: Omit<OwnLoan, "id">) => void; /** Set when there is something to undo. */ onReset?: () => void;
}) {
  const uid = useId();
  const likely = projects.filter((p) => p.likely), rest = projects.filter((p) => !p.likely);
  const sum = (ps: { id: string }[]) => abs(ps.reduce((t, p) => t + loans.get(p.id)!.cost, 0));
  const row = (p: ProposedLoan) => <Row key={p.id} p={p} loan={loans.get(p.id)!} change={changes[p.id] ?? {}} on={on.has(p.id)} s={s} onToggle={() => onToggle(p.id)} onChange={(c) => onChange(p.id, c)} />;
  const aided = projects.filter((p) => p.aid), counted = aided.every((p) => changes[p.id]?.grant === undefined), without = projects.every((p) => loans.get(p.id)!.aid === 0);
  const every = (k: Change["cost"]) => projects.every((p) => changes[p.id]?.cost === k);
  const head = "flex items-baseline justify-between gap-3 border-b border-stone-200 pb-1.5 font-semibold text-stone-900";
  return (
    <section id="projects" aria-labelledby={`${uid}-p`} className="scroll-mt-28 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm md:p-5">
      <h2 id={`${uid}-p`} className="flex items-center gap-2 font-display text-lg font-semibold text-[var(--brand-ink)]"><Icon name="ListChecks" size={18} className="text-[var(--brand)]" />The projects: make your own mix</h2>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-stone-700">None of these is approved. <strong>&ldquo;Likely&rdquo; means likely to come to a vote, not likely to pass.</strong> It is our reading: a board or department has talked about it in the past 15 months, and the town is preparing it or needs it to replace something it relies on.</p>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-stone-700">Many costs are early placeholders. Press a cost <Icon name="PencilLine" size={13} className="inline text-[var(--brand)]" /> to change it, the year payments start or its interest rate, or to add a grant.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Change every listed cost at once">
        <span className="text-stone-700">Every listed cost:</span>
        {([["low", "25% less"], [undefined, "As listed"], ["high", "25% more"]] as const).map(([k, l]) => (
          <button key={l} type="button" aria-pressed={every(k)} onClick={() => onAll(k)} className={`h-9 rounded-lg border px-3 font-medium ${every(k) ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-800 hover:border-[var(--brand)]"}`}>{l}</button>
        ))}
        {onReset && <button type="button" onClick={onReset} className={`ml-1 h-9 ${link}`}>Start over</button>}
      </div>
      {aided.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="State aid on every listed project">
        <span className="inline-flex items-center gap-1.5 text-stone-700"><Icon name="HandCoins" size={15} className="text-[var(--brand)]" />State aid for school repairs:</span>
        {([[true, "Count it", counted], [false, "Count none", without]] as const).map(([v, l, sel]) => (
          <button key={l} type="button" aria-pressed={sel} onClick={() => onAid(v)} className={`h-9 rounded-lg border px-3 font-medium ${sel ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-800 hover:border-[var(--brand)]"}`}>{l}</button>
        ))}
        <span className="text-xs text-stone-600">Expected on {aided.length} projects at {pct(s.aid[aided[0].aid!].pct)}. None of it is approved.</span>
      </div>}
      <div className="mt-3 grid items-start gap-x-8 gap-y-4 lg:grid-cols-2 [&>*]:min-w-0">
        <div>
          <h3 className={head}><span>Likely to come to a vote</span><span className="text-sm font-normal tabular-nums text-stone-600">{likely.length} projects, {sum(likely)}</span></h3>
          <ul className="divide-y divide-stone-100">{likely.map(row)}</ul>
        </div>
        <div>
          <h3 className={head}><span>Also on the ten-year list</span><span className="text-sm font-normal tabular-nums text-stone-600">{rest.length} projects, {sum(rest)}</span></h3>
          <ul className="divide-y divide-stone-100">{rest.slice(0, likely.length).map(row)}</ul>
          {rest.length > likely.length && (
            <details className="group/more border-t border-stone-100">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 py-2.5 text-sm font-medium text-[var(--brand)] hover:underline [&::-webkit-details-marker]:hidden"><Icon name="ChevronRight" size={15} className="transition-transform group-open/more:rotate-90" />Show {rest.length - likely.length} more</summary>
              <ul className="divide-y divide-stone-100">{rest.slice(likely.length).map(row)}</ul>
            </details>
          )}
        </div>
      </div>
      <div id="own" className="mt-4 scroll-mt-28 border-t border-stone-200 pt-4">
        <h3 className="font-semibold text-stone-900">Add your own project</h3>
        <p className="mt-0.5 text-xs text-stone-600">Counted as a loan repaid from taxes. Once it is added, press its cost to take off a grant. Your plan stays in this browser tab and is gone when you close it. We never see it.</p>
        {own.length > 0 && <ul className="mt-1 divide-y divide-stone-100">{own.map((p) => <OwnRow key={p.id} p={p} loan={loans.get(p.id)!} on={on.has(p.id)} s={s} onToggle={() => onToggle(p.id)} onChange={(n) => onOwn(own.map((x) => (x.id === n.id ? n : x)))} onRemove={() => onOwn(own.filter((x) => x.id !== p.id))} />)}</ul>}
        <div className="mt-2">{own.length < MAX_OWN ? <AddOwn starts={s.starts} onAdd={onAdd} /> : <p className="text-sm text-stone-600">That is the most this page holds. Remove one to add another.</p>}</div>
      </div>
      <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 rounded-b-2xl border-t border-stone-200 bg-white/95 px-4 py-2.5 text-sm text-stone-800 md:-mx-5 md:-mb-5 md:px-5">{result}</div>
    </section>
  );
}
