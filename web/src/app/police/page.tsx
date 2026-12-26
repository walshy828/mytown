import Link from "next/link";
import { Suspense } from "react";
import { PoliceDashboard } from "@/components/police-dashboard";
import { Empty, Loading, PageHeader, Section } from "@/components/ui";
import { getAnnualFigures, getPolice, type YearFigures } from "@/lib/police";

export const metadata = { title: "Police activity" };

export default function PolicePage() {
  return (
    <div>
      <PageHeader title="Police activity"
        intro={<>What the Police Department’s published daily logs show: what kind of calls, when, where and how they ended.
          Counts only; no one is named. <Link href="/departments/police" className="text-[var(--brand)] underline">About the department</Link></>} />
      <Suspense fallback={<Loading />}><Activity /></Suspense>
    </div>
  );
}

async function Activity() {
  const police = await getPolice();
  const annual = getAnnualFigures();
  if (!police) return <Empty>No police logs have been read yet.</Empty>;
  const { data, map, files } = police;
  const year = annual.years.at(-1)!;
  return (
    <div className="space-y-10">
      <p className="max-w-3xl rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <b>This is part of police work, not all of it.</b> The {year.year} annual report counts{" "}
        {year.dispatch!.toLocaleString("en-US")} dispatch log entries for the year; the public logs hold far fewer. Response
        times, investigations and how cases turned out are not in them, so they can’t show how well the department performs.
      </p>
      <PoliceDashboard data={data} map={map} />
      <Official years={annual.years} />
      <Section title="About this data">
        <ul className="max-w-3xl list-disc space-y-1 pl-5 text-sm text-stone-700">
          <li>Read from {files.length} log files the town posted. Periods the town hasn’t posted are missing, and are left out of daily averages.</li>
          <li>The log prints names and home addresses for arrests. This site does not copy or show them.</li>
          <li>Types are sorted from the log’s own call reasons by fixed rules; no AI is used.</li>
        </ul>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-[var(--brand)]">The original log files</summary>
          <ul className="mt-2 columns-1 gap-6 sm:columns-2 lg:columns-3">
            {files.map((f) => <li key={f.url}><a href={f.url} className="text-[var(--brand)] hover:underline" target="_blank" rel="noreferrer">{f.title}</a></li>)}
          </ul>
        </details>
      </Section>
    </div>
  );
}

const COLUMNS: { key: keyof YearFigures; label: string; traffic?: boolean }[] = [
  { key: "dispatch", label: "Dispatch log entries" },
  { key: "arrests", label: "In-custody arrests" },
  { key: "applications", label: "Criminal complaint applications" },
  { key: "incidents", label: "Incident reports" },
  { key: "citations", label: "Citations issued", traffic: true },
  { key: "crashes", label: "Crash reports", traffic: true },
  { key: "radar", label: "Radar posts", traffic: true },
];

/** The department's own yearly totals, each linked to the annual report page that prints it. */
function Official({ years }: { years: YearFigures[] }) {
  return (
    <Section id="official" title="The department’s own yearly totals">
      <p className="mb-3 max-w-3xl text-sm text-stone-600">
        From the town’s annual reports. These go back further than the daily logs and count more. Tap a figure to see the page.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead><tr className="border-b border-stone-200 text-left align-bottom text-xs text-stone-500">
            <th className="py-1 pr-3 font-medium">Report year</th>
            {COLUMNS.map((c) => <th key={c.key} className="py-1 pr-3 text-right font-medium">{c.label}</th>)}
          </tr></thead>
          <tbody>{[...years].reverse().map((y) => (
            <tr key={y.year} className="border-b border-stone-100 tabular-nums">
              <th className="py-1 pr-3 text-left font-medium">{y.year}</th>
              {COLUMNS.map((c) => {
                const v = y[c.key];
                const max = Math.max(...years.map((o) => o[c.key] ?? 0));
                return (
                  <td key={c.key} className="py-1 pr-3 text-right">
                    {v === null ? <span className="text-stone-400">–</span> : (
                      <>
                        <Link className="text-[var(--brand)] hover:underline" href={`/documents/${y.doc}?page=${c.traffic ? y.trafficPage : y.page}&n=${encodeURIComponent(v.toLocaleString("en-US"))}`}>{v.toLocaleString("en-US")}</Link>
                        <span aria-hidden className="ml-auto block h-1 rounded-l bg-[#2a78d6]/60" style={{ width: `${(v / max) * 100}%` }} />
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Section>
  );
}
