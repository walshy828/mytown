import Link from "next/link";
import { Suspense } from "react";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { OpenOnHash } from "@/components/open-on-hash";
import { Loading } from "@/components/ui";
import { StaffRoles, StaffSource } from "@/components/staff-list";
import { type StaffRow, StaffViews } from "@/components/staff-table";
import { countedCount, getStaff, namedCount, type StaffDepartment } from "@/lib/staff";
import { getView } from "@/lib/view";

export const metadata = { title: "Town staff" };

/** Who works for the town, by department. Names and titles only. */
export default function StaffPage() {
  const { source, departments } = getStaff();
  const named = departments.reduce((n, d) => n + namedCount(d), 0);
  const counted = departments.reduce((n, d) => n + countedCount(d), 0);
  const rows: StaffRow[] = departments.flatMap((d) => [
    ...(d.roles ?? []).flatMap((r) => r.people.map((name) => ({ name, count: 1, role: r.title, department: d.name }))),
    ...(d.counted ?? []).map((c) => ({ name: null, count: c.count, role: c.title, department: d.name })),
  ]);
  return (
    <div>
      <OpenOnHash />
      <FamilyHead family="departments" at="/departments/staff" name="Town staff" line={`Who does what: ${named} people by job title, and ${counted} casual or seasonal workers as counts.`} />
      <StaffSource source={source} />
      <p className="mt-2 mb-6 max-w-3xl text-sm text-stone-500">
        Town departments only: school employees aren&apos;t on this list. Elected boards are on <Link href="/who-serves" className="text-[var(--brand)] hover:underline">People and seats</Link>.
        Pay isn&apos;t shown.
      </p>
      <Suspense fallback={<Loading />}>
        <StaffViews rows={rows} notes={departments.flatMap((d) => (d.note ? [{ department: d.name, note: d.note }] : []))} list={<Suspense fallback={<Loading />}><Departments departments={departments} /></Suspense>} />
      </Suspense>
    </div>
  );
}

/** Folds start open in Research (the reader's setting, so it streams in). */
async function Departments({ departments }: { departments: StaffDepartment[] }) {
  const research = (await getView()) === "research";
  return (
    <>
      {departments.map((d) => {
        const n = namedCount(d), c = countedCount(d);
        return (
          <Fold key={d.name} id={d.name.toLowerCase().replace(/[^a-z]+/g, "-")} title={d.name} open={research}
            gist={[n && `${n} named`, c && `${c} counted`].filter(Boolean).join(", ")}>
            <StaffRoles d={d} />
            {d.page && <p className="mt-2 text-sm"><Link href={`/departments/${d.page}`} className="text-[var(--brand)] hover:underline">About this department →</Link></p>}
          </Fold>
        );
      })}
    </>
  );
}
