import { Suspense } from "react";
import { NoViewMark } from "@/components/view-beacon";
import { AdminTabs, AdminTabsView } from "./tabs";

export const metadata = { title: { default: "Admin", template: "%s · Admin" } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="space-y-6">
      <NoViewMark />
      <div>
        <h1 className="text-2xl font-semibold">Admin</h1>
        <div className="mt-3">
          <Suspense fallback={<AdminTabsView path={null} />}>
            <AdminTabs />
          </Suspense>
        </div>
      </div>
      {children}
    </div>
  );
}
