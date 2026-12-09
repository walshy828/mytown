import { currentFiscalYear, DATABANK_INDEX, DATABANK_REPORTS } from "@/lib/budget-sources";
import { getBudgetDocs, getDatabankErrors, getDatabankStatus } from "@/lib/data";
import { DatabankUpload, ReimportButton } from "./budget-forms";

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** State Databank exports (uploaded by hand) and the town's own budget PDFs (collected automatically). */
export async function BudgetData() {
  const [status, problems, docs] = await Promise.all([getDatabankStatus(), getDatabankErrors(), getBudgetDocs()]);
  const fy = currentFiscalYear();
  const stale = DATABANK_REPORTS.filter((r) => (status.get(r.file)?.last_year ?? 0) < fy - 1).length;
  return (
    <section id="budget-data" className="space-y-6">
      <div>
        <p className="text-sm text-stone-600">
          The Budget &amp; taxes page combines the town&apos;s budget documents (collected automatically) with state
          Municipal Databank reports, which the state&apos;s site only lets a person download.
          {stale > 0 && <strong className="text-amber-800"> {stale} of {DATABANK_REPORTS.length} Databank reports need an upload.</strong>}
        </p>
      </div>

      <div className="rounded-lg border border-stone-200 bg-white p-4">
        <h3 className="font-medium">State Databank reports</h3>
        <ol className="mt-1 list-decimal pl-5 text-sm text-stone-600">
          <li>Open a report below (it opens on the state&apos;s DLS site).</li>
          <li>Set <em>Select Municipalities</em> to Southborough and <em>Select Fiscal Years</em> to all years, then click <em>Submit</em>.</li>
          <li>Click <em>Export to Excel</em>, then upload that file next to the report here. Any file name works.</li>
        </ol>
        <ul className="mt-4 divide-y divide-stone-100">
          {DATABANK_REPORTS.map((r) => {
            const s = status.get(r.file);
            const old = !s || s.last_year < fy - 1;
            return (
              <li key={r.file} className="grid gap-2 py-3 md:grid-cols-[1fr_auto] md:items-center">
                <div className="text-sm">
                  <a href={r.url} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] hover:underline">{r.name} ↗</a>
                  <div className="text-stone-600">{r.what}</div>
                  <div className={`mt-0.5 text-xs ${old ? "text-amber-800" : "text-stone-500"}`}>
                    {s ? <>FY{s.first_year}–FY{s.last_year} · {s.metrics} series · imported {when(s.imported_at)}{old && " · out of date"}</> : "Not imported yet"}
                  </div>
                </div>
                <DatabankUpload report={r.file} />
              </li>
            );
          })}
        </ul>
        {problems && problems.errors.length > 0 && (
          <div className="mt-3 rounded bg-red-50 p-3 text-sm text-red-800">
            <p className="font-medium">Last import ({when(problems.at)}) had problems:</p>
            <ul className="mt-1 list-disc pl-5">{problems.errors.map((e, i) => <li key={i}>{e.error}</li>)}</ul>
          </div>
        )}
        <p className="mt-3 text-xs text-stone-500">
          Other reports: <a href={DATABANK_INDEX} target="_blank" rel="noreferrer" className="hover:underline">DLS Databank reports index ↗</a>
        </p>
      </div>

      <div className="rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="font-medium">Town budget documents</h3>
          <ReimportButton sources={docs[0]?.source_id ?? "annual-budgets"} label="Check for new budget documents" />
        </div>
        <p className="mt-1 text-sm text-stone-600">
          Read from the town&apos;s Annual Budgets page on every run. New years appear here when the town posts them.
        </p>
        {docs.length ? (
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs text-stone-500">
              <tr><th className="py-1 font-normal">Document</th><th className="font-normal">Figures read</th><th className="font-normal">Updated</th></tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {docs.map((d) => (
                <tr key={d.url}>
                  <td className="py-1.5"><a href={d.url} target="_blank" rel="noreferrer" className="text-[var(--brand)] hover:underline">{d.label}</a></td>
                  <td className={d.figures ? "" : "text-red-700"}>{d.figures || "none recognized"}</td>
                  <td className="text-stone-500">{when(d.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-3 text-sm text-stone-500">None imported yet. Use the button to check now.</p>
        )}
      </div>
    </section>
  );
}
