import { Suspense } from "react";
import { BudgetData } from "../budget-data";

export const metadata = { title: "Budget data" };

export default function BudgetAdminPage() {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <BudgetData />
    </Suspense>
  );
}
