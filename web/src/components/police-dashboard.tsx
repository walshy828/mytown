"use client";

import { useMemo, useState } from "react";
import { PoliceMap } from "@/components/police-map";
import {
  type CallRow, CATEGORY, CHARGE_LABEL, coveredDays, dateOf, DAY_NAMES, dayOf, type Filter, GROUPS, hourLabel, isoOf,
  type MapData, matcher, num, pct, type PoliceData, TIMES, weekday,
} from "@/lib/police-shared";

const ALL: Omit<Filter, "from" | "to"> = { type: "all", dow: "all", time: "all" };
const shortDate = (start: string, day: number) => dateOf(start, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const SEQ = ["#f1f6fd", "#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#2a78d6", "#1c5cab", "#104281"];

function H({ id, title, sub, children }: { id: string; title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28">
      <h2 className="border-b border-stone-200 pb-1 text-lg font-semibold text-[var(--brand)]">{title}</h2>
      {sub && <p className="mb-3 mt-1 max-w-3xl text-sm text-stone-600">{sub}</p>}
      {children}
    </section>
  );
}

/** Horizontal bars with the number beside each; one hue, since length is the message. */
function Bars({ rows, unit }: { rows: { label: string; value: number; note?: string }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1 text-sm">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,22rem)_minmax(0,1fr)_auto]" title={`${r.label}: ${num(r.value)}${unit ? ` ${unit}` : ""}`}>
          <span className="leading-snug text-stone-700">{r.label}</span>
          <span><span className="block h-3 rounded-r bg-[#2a78d6]" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="tabular-nums text-stone-900">{num(r.value)}{r.note && <span className="ml-1 text-xs text-stone-500">{r.note}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Columns with a hover title on each; used for hours and days of the month. */
function Columns({ values, labels, titles, every = 1 }: { values: number[]; labels: string[]; titles: string[]; every?: number }) {
  const max = Math.max(...values, 0.0001);
  return (
    <div>
      <p className="text-xs text-stone-500">Top of chart: {max >= 10 ? Math.round(max) : max.toFixed(1)}</p>
      <div className="flex h-32 items-end gap-0.5 border-b border-stone-300">
        {values.map((v, i) => <div key={i} title={titles[i]} className="flex-1 rounded-t bg-[#2a78d6] hover:bg-[#104281]" style={{ height: `${(v / max) * 100}%` }} />)}
      </div>
      <div className="flex gap-0.5 text-[10px] text-stone-500">
        {labels.map((l, i) => <span key={i} className="flex-1 overflow-visible whitespace-nowrap">{i % every ? "" : l}</span>)}
      </div>
    </div>
  );
}

function summarize(data: PoliceData, calls: CallRow[]) {
  const stop = data.categories.indexOf("traffic_stop");
  const out = (k: string) => data.outcomes.indexOf(k);
  const stops = calls.filter((c) => c[2] === stop);
  return {
    calls: calls.length,
    stops: stops.length,
    written: stops.filter((c) => c[3] === out("citation_warning")).length,
    verbal: stops.filter((c) => c[3] === out("verbal")).length,
    criminal: stops.filter((c) => c[3] === out("criminal_application")).length,
    stopArrest: stops.filter((c) => c[3] !== out("criminal_application") && (c[6] > 0 || c[3] === out("arrest"))).length,
    arrests: calls.reduce((n, c) => n + c[6], 0),
  };
}

function Tile({ label, value, sub, delta }: { label: string; value: string; sub?: string; delta?: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-3">
      <p className="text-xs font-medium text-stone-500">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold text-stone-900">{value}</p>
      {sub && <p className="text-xs text-stone-600">{sub}</p>}
      {delta && <p className="mt-1 text-xs text-stone-500">{delta}</p>}
    </div>
  );
}

export function PoliceDashboard({ data, map }: { data: PoliceData; map: MapData }) {
  const last = data.days - 1;
  const [f, setF] = useState<Filter>({ from: 0, to: last, ...ALL });
  const set = (p: Partial<Filter>) => setF((v) => ({ ...v, ...p }));

  const calls = useMemo(() => {
    const m = matcher(data, f);
    return data.calls.filter((c) => m(c[0], c[1], c[2]));
  }, [data, f]);
  const days = useMemo(() => coveredDays(data, f), [data, f]);
  // The map picks its own types, so it gets every type in the chosen period, day and time.
  const mapCalls = useMemo(() => {
    const m = matcher(data, { ...f, type: "all" });
    return data.calls.filter((c) => m(c[0], c[1], c[2]));
  }, [data, f]);
  const now = summarize(data, calls);
  const perDay = (n: number, d = days.length) => (d ? n / d : 0);

  // The period just before this one, of the same length, when the logs reach back that far.
  const prev = useMemo(() => {
    const len = f.to - f.from + 1;
    if (f.from - len < 0) return null;
    const pf = { ...f, from: f.from - len, to: f.from - 1 };
    const m = matcher(data, pf);
    const d = coveredDays(data, pf).length;
    if (!d) return null;
    const list = data.calls.filter((c) => m(c[0], c[1], c[2]));
    return { ...summarize(data, list), days: d, list };
  }, [data, f]);
  const change = (cur: number, before: number) => {
    if (!prev || !before) return undefined;
    const d = Math.round(((perDay(cur) - perDay(before, prev.days)) / perDay(before, prev.days)) * 100);
    return d === 0 ? "Same daily rate as the period before" : `${d > 0 ? "▲" : "▼"} ${Math.abs(d)}% per day vs. the period before`;
  };

  // Presets
  const years = [...new Set(data.covered.map((d) => dateOf(data.start, d).getUTCFullYear()))];
  const presets = [
    { label: "All logs", from: 0, to: last },
    ...years.map((y) => ({ label: String(y), from: Math.max(0, dayOf(data.start, `${y}-01-01`)), to: Math.min(last, dayOf(data.start, `${y}-12-31`)) })),
    { label: "Last 90 days", from: Math.max(0, last - 89), to: last },
    { label: "Last 30 days", from: Math.max(0, last - 29), to: last },
  ];

  // Month by month, by group, as calls per logged day (some months are partial).
  const months = useMemo(() => {
    const by = new Map<string, { days: number; n: Record<string, number> }>();
    for (const d of days) {
      const k = isoOf(data.start, d).slice(0, 7);
      const row = by.get(k) ?? { days: 0, n: {} };
      row.days++;
      by.set(k, row);
    }
    for (const c of calls) {
      const row = by.get(isoOf(data.start, c[0]).slice(0, 7));
      const g = CATEGORY[data.categories[c[2]]]?.group ?? "community";
      if (row) row.n[g] = (row.n[g] ?? 0) + 1;
    }
    return [...by].map(([k, v]) => ({ key: k, ...v, total: Object.values(v.n).reduce((a, b) => a + b, 0) }));
  }, [calls, days, data]);
  const maxMonth = Math.max(0.001, ...months.map((m) => m.total / m.days));

  // When
  const first = weekday(data.start, 0);
  const grid = DAY_NAMES.map(() => Array<number>(24).fill(0));
  const hours = Array<number>(24).fill(0);
  const dom = Array<number>(31).fill(0);
  for (const c of calls) {
    grid[(first + c[0]) % 7][c[1]]++;
    hours[c[1]]++;
    dom[dateOf(data.start, c[0]).getUTCDate() - 1]++;
  }
  const dayCount = DAY_NAMES.map((_, i) => days.filter((d) => (first + d) % 7 === i).length);
  const domCount = Array<number>(31).fill(0);
  for (const d of days) domCount[dateOf(data.start, d).getUTCDate() - 1]++;
  const dowRate = grid.map((row, i) => (dayCount[i] ? row.reduce((a, b) => a + b, 0) / dayCount[i] : 0));
  const domRate = dom.map((n, i) => (domCount[i] ? n / domCount[i] : 0));
  const maxCell = Math.max(1, ...grid.flat());

  // Types
  const byType = (list: CallRow[]) => {
    const m = new Map<string, number>();
    for (const c of list) m.set(data.categories[c[2]], (m.get(data.categories[c[2]]) ?? 0) + 1);
    return m;
  };
  const types = [...byType(calls)].sort((a, b) => b[1] - a[1]);
  const prevTypes = prev ? byType(prev.list) : null;

  // Traffic stops by hour and by street, beside crashes
  const stopCat = data.categories.indexOf("traffic_stop"), crashCat = data.categories.indexOf("crash");
  const writtenOut = data.outcomes.indexOf("citation_warning");
  const stopHours = Array.from({ length: 24 }, () => ({ n: 0, written: 0 }));
  const roads = new Map<number, { stops: number; written: number; crashes: number }>();
  for (const c of calls) {
    if (c[2] === stopCat) {
      stopHours[c[1]].n++;
      if (c[3] === writtenOut) stopHours[c[1]].written++;
    }
    if (c[4] >= 0 && (c[2] === stopCat || c[2] === crashCat)) {
      const r = roads.get(c[4]) ?? { stops: 0, written: 0, crashes: 0 };
      if (c[2] === stopCat) { r.stops++; if (c[3] === writtenOut) r.written++; }
      else r.crashes++;
      roads.set(c[4], r);
    }
  }
  const roadRows = [...roads].sort((a, b) => b[1].stops + b[1].crashes - (a[1].stops + a[1].crashes)).slice(0, 10);
  const allStops = [...roads.values()].reduce((a, r) => a + r.stops, 0), allCrashes = [...roads.values()].reduce((a, r) => a + r.crashes, 0);
  const streetName = (i: number) => map.streets[data.streets[i]]?.name ?? data.streets[i];

  const chargeCounts = new Map<string, number>();
  for (const c of calls) for (const g of c[12]) chargeCounts.set(data.charges[g], (chargeCounts.get(data.charges[g]) ?? 0) + 1);

  // Plain-language findings, worked out from the chosen calls.
  const findings: React.ReactNode[] = [];
  if (now.calls >= 50) {
    if (types[0] && f.type === "all") findings.push(<><b>{CATEGORY[types[0][0]]?.label}</b> are {pct(types[0][1], now.calls)}% of logged calls.</>);
    const hi = dowRate.indexOf(Math.max(...dowRate)), lo = dowRate.indexOf(Math.min(...dowRate.filter((v) => v > 0)));
    if (f.dow === "all" && hi !== lo) findings.push(<><b>{DAY_NAMES[hi]}</b> is the busiest day ({dowRate[hi].toFixed(1)} calls a day) and {DAY_NAMES[lo]} the quietest ({dowRate[lo].toFixed(1)}).</>);
    if (f.time === "all") {
      const peak = hours.indexOf(Math.max(...hours));
      findings.push(<>The busiest hour starts at <b>{peak === 0 ? "midnight" : peak === 12 ? "noon" : hourLabel(peak)}</b>, with {pct(hours[peak], now.calls)}% of calls.</>);
    }
    const early = domRate.slice(0, 15).reduce((a, b) => a + b, 0) / 15, late = domRate.slice(15, 28).reduce((a, b) => a + b, 0) / 13;
    if (early && late) {
      const d = Math.round(((late - early) / early) * 100);
      findings.push(Math.abs(d) < 8
        ? <>Time of month makes little difference: the first and second half run at about the same pace.</>
        : <>Days 16–28 of the month run <b>{Math.abs(d)}% {d > 0 ? "busier" : "quieter"}</b> than days 1–15.</>);
    }
    if (now.stops >= 100) {
      const rate = stopHours.map((s, h) => ({ h, r: s.n >= now.stops * 0.015 ? s.written / s.n : null })).filter((s) => s.r !== null) as { h: number; r: number }[];
      if (rate.length > 4) {
        const top = rate.reduce((a, b) => (b.r > a.r ? b : a)), low = rate.reduce((a, b) => (b.r < a.r ? b : a));
        findings.push(<>A stop around <b>{hourLabel(top.h)}</b> ends in a written citation or warning {Math.round(top.r * 100)}% of the time, against {Math.round(low.r * 100)}% around {hourLabel(low.h)}.</>);
      }
      const townwide = allStops / Math.max(1, allCrashes);
      const gap = roadRows.filter(([, r]) => r.crashes >= 10)
        .map(([s, r]) => ({ s, perCrash: r.stops / r.crashes }))
        .sort((a, b) => a.perCrash - b.perCrash)[0];
      if (gap && gap.perCrash < townwide / 2) findings.push(<><b>{streetName(gap.s)}</b> sees {Math.round(gap.perCrash)} traffic stops for each logged crash, against {Math.round(townwide)} across all streets.</>);
    }
  }

  const select = "min-h-9 rounded-md border border-stone-300 bg-white px-2 py-1 text-sm";
  const chip = (on: boolean) => `min-h-9 rounded-full border px-3 py-1 text-sm ${on ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"}`;
  const filtered = f.from !== 0 || f.to !== last || f.type !== "all" || f.dow !== "all" || f.time !== "all";

  return (
    <div className="space-y-10">
      <form aria-label="Filter police activity" onSubmit={(e) => e.preventDefault()} className="space-y-2 rounded-lg border border-stone-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => <button key={p.label} type="button" className={chip(f.from === p.from && f.to === p.to)} aria-pressed={f.from === p.from && f.to === p.to} onClick={() => set({ from: p.from, to: p.to })}>{p.label}</button>)}
          <label className="flex items-center gap-1 text-sm text-stone-600">From
            <input type="date" className={select} value={isoOf(data.start, f.from)} min={data.start} max={isoOf(data.start, f.to)}
              onChange={(e) => e.target.value && set({ from: Math.min(f.to, Math.max(0, dayOf(data.start, e.target.value))) })} /></label>
          <label className="flex items-center gap-1 text-sm text-stone-600">to
            <input type="date" className={select} value={isoOf(data.start, f.to)} min={isoOf(data.start, f.from)} max={isoOf(data.start, last)}
              onChange={(e) => e.target.value && set({ to: Math.max(f.from, Math.min(last, dayOf(data.start, e.target.value))) })} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Type of activity" className={select} value={f.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="all">All activity</option>
            {GROUPS.map((g) => (
              <optgroup key={g.key} label={g.label}>
                <option value={`group:${g.key}`}>All {g.label.toLowerCase()}</option>
                {data.categories.filter((c) => CATEGORY[c]?.group === g.key).map((c) => <option key={c} value={c}>{CATEGORY[c].label}</option>)}
              </optgroup>
            ))}
          </select>
          <select aria-label="Day of week" className={select} value={f.dow} onChange={(e) => set({ dow: e.target.value })}>
            <option value="all">Every day</option><option value="weekday">Weekdays</option><option value="weekend">Weekends</option>
            {DAY_NAMES.map((d, i) => <option key={d} value={String(i)}>{d}s</option>)}
          </select>
          <select aria-label="Time of day" className={select} value={f.time} onChange={(e) => set({ time: e.target.value })}>
            {Object.entries(TIMES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
          </select>
          {filtered && <button type="button" className="text-sm text-[var(--brand)] underline" onClick={() => setF({ from: 0, to: last, ...ALL })}>Clear</button>}
          <p className="ml-auto text-sm text-stone-600" aria-live="polite">{num(now.calls)} calls · {shortDate(data.start, f.from)} to {shortDate(data.start, f.to)}</p>
        </div>
      </form>

      {!now.calls ? <p className="rounded-lg border border-dashed border-stone-300 px-4 py-3 text-sm text-stone-500">No logged calls match these filters.</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Logged calls" value={num(now.calls)} sub={`${perDay(now.calls).toFixed(1)} a day over ${days.length} days`} delta={change(now.calls, prev?.calls ?? 0)} />
            {now.stops > 0 && <>
            <Tile label="Traffic stops" value={num(now.stops)} sub={`${perDay(now.stops).toFixed(1)} a day`} delta={change(now.stops, prev?.stops ?? 0)} />
            <Tile label="Stops: written citation or warning" value={now.stops ? `${pct(now.written, now.stops)}%` : "–"} sub={`${num(now.written)} stops`} />
            <Tile label="Stops: verbal" value={now.stops ? `${pct(now.verbal, now.stops)}%` : "–"} sub={`${num(now.verbal)} stops`} />
            <Tile label="Stops: criminal complaint or arrest" value={now.stops ? `${pct(now.criminal + now.stopArrest, now.stops)}%` : "–"} sub={`${num(now.criminal)} complaint · ${num(now.stopArrest)} arrest`} />
            </>}
            <Tile label="People arrested" value={num(now.arrests)} sub={now.calls ? `${((now.arrests / now.calls) * 1000).toFixed(1)} per 1,000 calls` : undefined} delta={change(now.arrests, prev?.arrests ?? 0)} />
          </div>

          {findings.length > 0 && (
            <H id="stands-out" title="What stands out" sub="Worked out from the calls you have chosen above.">
              <ul className="max-w-3xl list-disc space-y-1 pl-5 text-sm text-stone-800">{findings.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </H>
          )}

          <H id="trend" title="Month by month" sub="Average calls per logged day, so part-months compare fairly.">
            <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-700">
              {GROUPS.map((g) => <li key={g.key} className="flex items-center gap-1.5" title={g.what}><span aria-hidden className="size-2.5 rounded-sm" style={{ background: g.color }} />{g.label}</li>)}
            </ul>
            <p className="text-xs text-stone-500">Top of chart: {Math.round(maxMonth)} calls a day</p>
            <div className="flex h-48 items-end gap-1 border-b border-stone-300">
              {months.map((mo) => (
                <div key={mo.key} className="flex h-full flex-1 flex-col-reverse gap-px"
                  title={`${mo.key}: ${(mo.total / mo.days).toFixed(1)} a day (${num(mo.total)} calls, ${mo.days} days)\n${GROUPS.map((g) => `${g.label}: ${num(mo.n[g.key] ?? 0)}`).join("\n")}`}>
                  {GROUPS.map((g) => <span key={g.key} className="block w-full" style={{ height: `${((mo.n[g.key] ?? 0) / mo.days / maxMonth) * 100}%`, background: g.color }} />)}
                </div>
              ))}
            </div>
            <div className="flex gap-1 text-[10px] text-stone-500">
              {months.map((mo, i) => {
                const d = new Date(mo.key + "-15T12:00:00Z");
                const show = months.length <= 12 || i % 2 === 0;
                return <span key={mo.key} className="flex-1 whitespace-nowrap">{show ? d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) + (i === 0 || d.getUTCMonth() === 0 ? ` ’${mo.key.slice(2, 4)}` : "") : ""}</span>;
              })}
            </div>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-[var(--brand)]">Show as a table</summary>
              <div className="overflow-x-auto"><table className="mt-2 w-full max-w-3xl text-xs">
                <thead><tr className="border-b border-stone-200 text-left text-stone-500"><th className="py-1">Month</th><th>Logged days</th>{GROUPS.map((g) => <th key={g.key}>{g.label}</th>)}</tr></thead>
                <tbody>{months.map((mo) => <tr key={mo.key} className="border-b border-stone-100 tabular-nums"><td className="py-1">{mo.key}</td><td>{mo.days}</td>{GROUPS.map((g) => <td key={g.key}>{num(mo.n[g.key] ?? 0)}</td>)}</tr>)}</tbody>
              </table></div>
            </details>
          </H>

          <H id="when" title="When it happens" sub="Darker means more calls. Tap a day’s name to see only that day.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] table-fixed border-separate border-spacing-0.5 text-[10px] text-stone-500">
                <thead><tr><th className="w-20" />{hours.map((_, h) => <th key={h} className="font-normal">{h % 3 ? "" : hourLabel(h).replace(" ", "")}</th>)}</tr></thead>
                <tbody>{grid.map((row, d) => (
                  <tr key={d}>
                    <th className="text-left font-normal"><button type="button" className="text-xs text-stone-700 hover:underline" aria-pressed={f.dow === String(d)} onClick={() => set({ dow: f.dow === String(d) ? "all" : String(d) })}>{DAY_NAMES[d]}</button></th>
                    {row.map((n, h) => <td key={h} className="relative h-6 rounded-sm" title={`${DAY_NAMES[d]} ${hourLabel(h)}: ${num(n)} calls`} style={{ background: SEQ[n ? 1 + Math.min(SEQ.length - 2, Math.floor((n / maxCell) * (SEQ.length - 1))) : 0] }}><span className="sr-only">{n}</span></td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="mt-6 grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
              <div>
                <h3 className="mb-2 text-sm font-semibold text-stone-800">Average calls by day of week</h3>
                <ul className="space-y-1 text-sm">
                  {dowRate.map((v, i) => dayCount[i] > 0 && (
                    <li key={i} className="grid grid-cols-[5.5rem_minmax(0,1fr)_2.5rem] items-center gap-2"><span>{DAY_NAMES[i]}</span><span><span className="block h-3 rounded-r bg-[#2a78d6]" style={{ width: `${(v / Math.max(...dowRate, 0.001)) * 100}%` }} /></span><span className="text-right tabular-nums">{v.toFixed(1)}</span></li>
                  ))}
                </ul>
              </div>
              <div className="min-w-0">
                <h3 className="mb-2 text-sm font-semibold text-stone-800">Average calls by day of the month</h3>
                <Columns values={domRate} labels={domRate.map((_, i) => String(i + 1))} every={2} titles={domRate.map((v, i) => `Day ${i + 1}: ${v.toFixed(1)} calls a day`)} />
                <p className="mt-1 text-xs text-stone-500">Days 29–31 come round less often, so they swing more.</p>
              </div>
            </div>
          </H>

          <H id="types" title="What the calls are about">
            <Bars unit="calls" rows={types.map(([t, n]) => {
              const before = prev && prevTypes?.get(t);
              const d = before ? Math.round(((perDay(n) - perDay(before, prev.days)) / perDay(before, prev.days)) * 100) : null;
              return { label: CATEGORY[t]?.label ?? t, value: n, note: d === null || n < 20 ? undefined : `${d > 0 ? "▲" : d < 0 ? "▼" : ""}${Math.abs(d)}%` };
            })} />
            {prev && <p className="mt-2 text-xs text-stone-500">Arrows compare the daily rate with the {f.to - f.from + 1} days before.</p>}
          </H>

          {now.stops > 0 && (
            <H id="stops" title="Traffic stops" sub="The log says how each stop ended. It records a written citation and a written warning as the same thing, so it can’t show how many stops ended in a ticket.">
              <div className="grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-stone-800">How stops ended</h3>
                  <Bars unit="stops" rows={[
                    { label: "Written citation or warning", value: now.written, note: `${pct(now.written, now.stops)}%` },
                    { label: "Verbal", value: now.verbal, note: `${pct(now.verbal, now.stops)}%` },
                    { label: "Criminal complaint", value: now.criminal, note: `${pct(now.criminal, now.stops)}%` },
                    { label: "Arrest", value: now.stopArrest, note: `${pct(now.stopArrest, now.stops)}%` },
                    { label: "Other or not stated", value: Math.max(0, now.stops - now.written - now.verbal - now.criminal - now.stopArrest) },
                  ]} />
                </div>
                <div className="min-w-0">
                  <h3 className="mb-2 text-sm font-semibold text-stone-800">Share ending in writing, by hour of the stop</h3>
                  <Columns values={stopHours.map((s) => (s.n >= 10 ? (s.written / s.n) * 100 : 0))} labels={stopHours.map((_, h) => hourLabel(h).replace(" ", ""))} every={3}
                    titles={stopHours.map((s, h) => `${hourLabel(h)}: ${s.n >= 10 ? `${pct(s.written, s.n)}% of ${num(s.n)} stops` : `only ${s.n} stops`}`)} />
                  <p className="mt-1 text-xs text-stone-500">Percent. Hours with fewer than 10 stops are left blank.</p>
                </div>
              </div>
              <h3 className="mb-1 mt-6 text-sm font-semibold text-stone-800">Stops beside crashes, street by street</h3>
              <p className="mb-2 max-w-3xl text-xs text-stone-600">Where enforcement happens compared with where crashes are logged. A street with many crashes and few stops may be worth asking about; busy roads have more of both.</p>
              <div className="overflow-x-auto"><table className="w-full max-w-3xl text-sm">
                <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1 pr-3 font-medium">Street</th><th className="pr-3 font-medium">Stops</th><th className="pr-3 font-medium">In writing</th><th className="pr-3 font-medium">Crashes</th><th className="font-medium">Stops per crash</th></tr></thead>
                <tbody>{roadRows.map(([s, r]) => (
                  <tr key={s} className="border-b border-stone-100 tabular-nums"><td className="py-1 pr-3">{streetName(s)}</td><td className="pr-3">{num(r.stops)}</td><td className="pr-3">{r.stops ? `${pct(r.written, r.stops)}%` : "–"}</td><td className="pr-3">{num(r.crashes)}</td><td>{r.crashes ? (r.stops / r.crashes).toFixed(0) : "–"}</td></tr>
                ))}</tbody>
              </table></div>
            </H>
          )}
        </>
      )}

      <H id="map" title="Where it happens" sub="Pick one or more types of call. The dates, day and time chosen at the top apply here too.">
        <PoliceMap data={data} map={map} calls={mapCalls} type={f.type} />
      </H>

      {chargeCounts.size > 0 && (
        <H id="charges" title="Arrest charges" sub="One person can face several charges. An arrest is a charge, not a finding of guilt.">
          <Bars unit="charges" rows={[...chargeCounts].sort((a, b) => b[1] - a[1]).map(([g, n]) => ({ label: CHARGE_LABEL[g] ?? g, value: n }))} />
        </H>
      )}
    </div>
  );
}
