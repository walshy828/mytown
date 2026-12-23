import Link from "next/link";
import { Suspense } from "react";
import { AdminHeader, BTN } from "../admin-header";
import { CatalogProgress } from "../catalog-progress";
import { Sorting } from "./sorting";

export const metadata = { title: "Document catalog" };

export default function DocumentsAdminPage() {
  return (
    <>
      <AdminHeader title="Document catalog" intro="Every file in the town's Document Center and Archive Center: listed by title, sorted, and the ones worth reading downloaded and read. New files are found by the daily run; list older ones or download a batch here."
        actions={<Link href="/admin/runs?kind=catalog" className={BTN}>Its runs</Link>} />
      <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><CatalogProgress /></Suspense>
      <Suspense fallback={null}><Sorting /></Suspense>
    </>
  );
}
