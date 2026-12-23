import { Suspense } from "react";
import { AdminHeader } from "../admin-header";
import { BudgetData } from "../budget-data";

export const metadata = { title: "Budget data" };

export default function BudgetAdminPage() {
  return (
    <>
      <AdminHeader title="Budget data" intro="The state and town figures behind the money pages: what is loaded, what is missing, and where to load a file by hand." />
      <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><BudgetData /></Suspense>
    </>
  );
}
