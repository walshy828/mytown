import { Suspense } from "react";
import { CatalogProgress } from "../catalog-progress";

export const metadata = { title: "Document catalog" };

export default function DocumentsAdminPage() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600">
        Every file in the town&apos;s Document Center and Archive Center, listed from titles, sorted, and the ones worth
        reading downloaded and read. The daily run checks for new files on its own; use this page to list older IDs or
        download a batch. Its runs also show in the <a href="/admin/runs?kind=catalog" className="text-[var(--brand)] hover:underline">run history</a>.
      </p>
      <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
        <CatalogProgress />
      </Suspense>
    </div>
  );
}
