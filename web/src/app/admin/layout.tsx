import { Suspense } from "react";
import { NoViewMark } from "@/components/view-beacon";
import { Icon } from "@/components/visual";
import { requireEditor } from "@/lib/auth";
import { logout } from "../login/actions";
import { AdminTabs, AdminTabsView } from "./tabs";

export const metadata = { title: { default: "Admin", template: "%s · Admin" } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="space-y-6">
      <NoViewMark />
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Admin</h1>
          <Suspense fallback={null}><SignedIn /></Suspense>
        </div>
        <div className="mt-3">
          <Suspense fallback={<AdminTabsView path={null} />}>
            <AdminTabs />
          </Suspense>
        </div>
      </div>
      <Suspense fallback={null}><Guard>{children}</Guard></Suspense>
    </div>
  );
}

/** Pages render only for a signed-in editor (src/proxy.ts is the quick check; this one asks the database). */
async function Guard({ children }: { children: React.ReactNode }) {
  await requireEditor();
  return <>{children}</>;
}

async function SignedIn() {
  const e = await requireEditor();
  return (
    <form action={logout} className="flex items-center gap-3 text-sm text-stone-600">
      <span className="inline-flex items-center gap-1.5"><Icon name="UserCheck" size={15} />{e.name}</span>
      <button className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium hover:bg-stone-50">
        <Icon name="LogOut" size={14} />Sign out
      </button>
    </form>
  );
}
