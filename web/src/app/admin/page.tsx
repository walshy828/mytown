import { Suspense } from "react";
import { getRuns } from "@/lib/data";
import { RunButtons } from "./run-buttons";

export default function AdminPage() {
  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold">Collection runs</h1>
        <p className="mt-1 text-sm text-stone-600">
          The worker collects on its own schedule (daily at 5:17am). Use these to run it now.
        </p>
        <div className="mt-4"><RunButtons /></div>
      </section>
      <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
        <Runs />
      </Suspense>
    </div>
  );
}

const STATUS: Record<string, string> = {
  ok: "bg-green-100 text-green-900", partial: "bg-amber-100 text-amber-900",
  failed: "bg-red-100 text-red-900", running: "bg-sky-100 text-sky-900",
};

async function Runs() {
  const runs = await getRuns();
  if (!runs.length) return <p className="text-sm text-stone-500">No runs yet.</p>;
  return (
    <ul className="space-y-3">
      {runs.map((r) => (
        <li key={r.id} className="rounded-lg border border-stone-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">#{r.id}</span>
            <span className={`rounded px-1.5 py-0.5 text-xs ${STATUS[r.status] ?? ""}`}>{r.status}</span>
            <span className="text-stone-500">{r.trigger}</span>
            <span className="text-stone-500">{new Date(r.started_at).toLocaleString()}</span>
            <span className="ml-auto text-stone-600">{r.items.length} new or changed</span>
          </div>
          {r.items.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm">
              {r.items.slice(0, 10).map((it, i) => (
                <li key={i}><span className="text-stone-500">{it.type}:</span> {it.title}</li>
              ))}
            </ul>
          )}
          {r.errors.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-red-800">
              {r.errors.map((e, i) => (
                <li key={i}><strong>{e.source}:</strong> {e.error}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
