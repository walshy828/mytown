"use client";

import { useMemo, useState } from "react";
import { type CallRow, CATEGORY, CHARGE_LABEL, dateOf, type MapData, num, OUTCOME_LABEL, type PoliceData } from "@/lib/police-shared";

type Column = "date" | "time" | "what" | "outcome" | "where" | "arrests";
const COLUMNS: { key: Column; label: string }[] = [
  { key: "date", label: "Date" }, { key: "time", label: "Time" }, { key: "what", label: "What" },
  { key: "outcome", label: "How it ended" }, { key: "where", label: "Where" }, { key: "arrests", label: "Arrests" },
];
const PAGE = 25;

const clock = (h: number, m: number) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;

/** The calls behind the map: those at the tapped place, or all of the chosen types. Sort, search and narrow them. */
export function PoliceEvents({ data, map, calls, place, onClear }: {
  data: PoliceData; map: MapData; calls: CallRow[]; place: string | null; onClear: () => void;
}) {
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({ by: "date", down: true });
  const [text, setText] = useState("");
  const [what, setWhat] = useState("");
  const [outcome, setOutcome] = useState("");
  const [arrestsOnly, setArrestsOnly] = useState(false);
  const [page, setPage] = useState(0);

  const street = (i: number) => (i < 0 ? "" : map.streets[data.streets[i]]?.name ?? data.streets[i]);
  const where = (c: CallRow) => (c[5] >= 0 ? `${street(c[4])} at ${street(c[5])}` : street(c[4]) || "Not given");
  const label = (c: CallRow) => CATEGORY[data.categories[c[2]]]?.label ?? data.categories[c[2]];
  const ended = (c: CallRow) => OUTCOME_LABEL[data.outcomes[c[3]]] ?? data.outcomes[c[3]];

  const types = [...new Set(calls.map((c) => c[2]))].map((i) => [i, CATEGORY[data.categories[i]]?.label ?? data.categories[i]] as const).sort((a, b) => a[1].localeCompare(b[1]));
  const outcomes = [...new Set(calls.map((c) => c[3]))].map((i) => [i, OUTCOME_LABEL[data.outcomes[i]] ?? data.outcomes[i]] as const).sort((a, b) => a[1].localeCompare(b[1]));

  const rows = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const list = calls.filter((c) => {
      if (what && c[2] !== Number(what)) return false;
      if (outcome && c[3] !== Number(outcome)) return false;
      if (arrestsOnly && !c[6] && !c[12].length) return false;
      if (!words.length) return true;
      const hay = `${data.reasons[c[9]]} ${label(c)} ${ended(c)} ${where(c)} ${c[8]}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    const when = (c: CallRow) => c[0] * 1440 + c[1] * 60 + c[7];
    const by: Record<Column, (a: CallRow, b: CallRow) => number> = {
      date: (a, b) => when(a) - when(b),
      time: (a, b) => a[1] * 60 + a[7] - (b[1] * 60 + b[7]),
      what: (a, b) => label(a).localeCompare(label(b)),
      outcome: (a, b) => ended(a).localeCompare(ended(b)),
      where: (a, b) => where(a).localeCompare(where(b)),
      arrests: (a, b) => a[6] - b[6],
    };
    const dir = sort.down ? -1 : 1;
    return list.sort((a, b) => dir * by[sort.by](a, b) || when(b) - when(a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calls, text, what, outcome, arrestsOnly, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const narrow = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0); };
  const select = "min-h-9 rounded-md border border-stone-300 bg-white px-2 py-1 text-sm";
  const button = "min-h-9 rounded-md border border-stone-300 bg-white px-3 py-1 text-sm enabled:hover:bg-stone-50 disabled:opacity-40";

  return (
    <div id="calls" className="mt-6 scroll-mt-28">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-base font-semibold text-stone-900">{place ? `Calls: ${place}` : "Call details"}</h3>
        {place
          ? <button type="button" className="text-sm text-[var(--brand)] underline" onClick={onClear}>Show the whole town</button>
          : <p className="text-sm text-stone-600">Tap a street or corner on the map to list only its calls.</p>}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search these calls" placeholder="Search street, reason, call number" className={`${select} w-full sm:w-72`} value={text} onChange={(e) => narrow(setText)(e.target.value)} />
        <select aria-label="Type of call" className={select} value={what} onChange={(e) => narrow(setWhat)(e.target.value)}>
          <option value="">Every type</option>
          {types.map(([i, l]) => <option key={i} value={i}>{l}</option>)}
        </select>
        <select aria-label="How it ended" className={select} value={outcome} onChange={(e) => narrow(setOutcome)(e.target.value)}>
          <option value="">Any ending</option>
          {outcomes.map(([i, l]) => <option key={i} value={i}>{l}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-stone-700">
          <input type="checkbox" checked={arrestsOnly} onChange={(e) => narrow(setArrestsOnly)(e.target.checked)} /> Arrests or charges only
        </label>
        <p className="ml-auto text-sm text-stone-600" aria-live="polite">{num(rows.length)} calls</p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full min-w-[46rem] text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              {COLUMNS.map((c) => (
                <th key={c.key} className="px-2 py-1 font-medium" aria-sort={sort.by === c.key ? (sort.down ? "descending" : "ascending") : "none"}>
                  <button type="button" className="min-h-8 font-medium hover:text-stone-900" onClick={() => { setSort((s) => ({ by: c.key, down: s.by === c.key ? !s.down : c.key === "date" || c.key === "arrests" })); setPage(0); }}>
                    {c.label}<span aria-hidden className="ml-1">{sort.by === c.key ? (sort.down ? "▼" : "▲") : "↕"}</span>
                  </button>
                </th>
              ))}
              <th className="px-2 py-1 font-medium">Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(at * PAGE, (at + 1) * PAGE).map((c) => (
              <tr key={c[8]} className="border-b border-stone-100 align-top">
                <td className="whitespace-nowrap px-2 py-1.5">{dateOf(data.start, c[0]).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</td>
                <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{clock(c[1], c[7])}</td>
                <td className="px-2 py-1.5">{label(c)}<span className="block text-xs text-stone-500">{data.reasons[c[9]]} · call {c[8]}</span></td>
                <td className="px-2 py-1.5">{ended(c)}</td>
                <td className="px-2 py-1.5">{where(c)}</td>
                <td className="px-2 py-1.5">
                  {c[6] ? <span className="tabular-nums">{c[6]}</span> : <span className="text-stone-400">–</span>}
                  {c[12].length > 0 && <span className="block text-xs text-stone-500">{[...new Set(c[12])].map((g) => CHARGE_LABEL[data.charges[g]]?.replace(/ \(.*\)/, "")).join("; ")}</span>}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5">
                  {c[10] >= 0 && <a className="text-[var(--brand)] underline" href={`${data.files[c[10]]}#page=${c[11]}`} target="_blank" rel="noreferrer">Log p. {c[11]}</a>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="px-2 py-3 text-stone-500">No calls match.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
        <span className="text-sm text-stone-600">Page {num(at + 1)} of {num(pages)}</span>
        <button type="button" className={button} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button>
        <p className="ml-auto text-xs text-stone-500">No names are shown here. “Log” opens the town’s own file, which does name people arrested.</p>
      </div>
    </div>
  );
}
