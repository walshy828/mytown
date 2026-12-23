import { Suspense } from "react";
import { NoViewMark } from "@/components/view-beacon";
import { Icon } from "@/components/visual";
import { getNavCounts } from "@/lib/admin-attention";
import { requireEditor } from "@/lib/auth";
import { logout } from "../login/actions";
import { AdminShell, AdminShellView } from "./shell";

export const metadata = { title: { default: "Admin", template: "%s · Admin" } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <NoViewMark />
      <Suspense fallback={<AdminShellView path={null} counts={null} />}>
        <Guard>{children}</Guard>
      </Suspense>
    </>
  );
}

/** Pages render only for a signed-in editor (src/proxy.ts is the quick check; this one asks the database). */
async function Guard({ children }: { children: React.ReactNode }) {
  const editor = await requireEditor();
  return (
    <AdminShell counts={getNavCounts()} account={<Account name={editor.name} />}>
      <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}>{children}</Suspense>
    </AdminShell>
  );
}

function Account({ name }: { name: string }) {
  return (
    <form action={logout} className="flex items-center justify-between gap-2 text-sm text-stone-600">
      <span className="inline-flex min-w-0 items-center gap-1.5"><Icon name="UserCheck" size={15} /><span className="truncate">{name}</span></span>
      <button className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 font-medium hover:bg-stone-100">
        <Icon name="LogOut" size={14} />Sign out
      </button>
    </form>
  );
}
