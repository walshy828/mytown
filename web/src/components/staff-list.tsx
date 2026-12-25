import type { Staff, StaffDepartment } from "@/lib/staff";

/** One department's jobs: title, then who holds it. Casual jobs are a count. */
export function StaffRoles({ d }: { d: StaffDepartment }) {
  return (
    <>
    {d.note && <p className="py-2 text-sm text-stone-600">{d.note}{d.note_url && <> <a href={d.note_url} className="text-[var(--brand)] hover:underline">Directory →</a></>}</p>}
    <dl className="divide-y divide-stone-100 text-sm">
      {(d.roles ?? []).map((r) => (
        <div key={r.title} className="grid gap-x-4 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <dt className="font-medium text-stone-900">{r.title}{r.people.length > 1 && <span className="ml-1.5 tabular-nums text-stone-500">× {r.people.length}</span>}</dt>
          <dd className="text-stone-700">{r.people.join(", ")}</dd>
        </div>
      ))}
      {(d.counted ?? []).map((c) => (
        <div key={c.title} className="grid gap-x-4 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <dt className="font-medium text-stone-900">{c.title}</dt>
          <dd className="tabular-nums text-stone-500">{c.count}, not named</dd>
        </div>
      ))}
    </dl>
    </>
  );
}

/** Where the names come from and what the list can't tell you. */
export function StaffSource({ source }: { source: Staff["source"] }) {
  return (
    <p className="max-w-3xl text-sm text-stone-500">
      From the town&apos;s <a href={source.url} className="text-[var(--brand)] hover:underline">{source.title} list</a>, released under the public
      records law in {new Date(`${source.released}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}.
      It shows who was on the {source.year} payroll with no end date on the list, so later hires and departures may be missing.
    </p>
  );
}
