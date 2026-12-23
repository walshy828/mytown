"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/visual";
import { ADMIN_NAV, type AdminPage, type AdminPageId, adminPageOf } from "@/lib/admin-nav";
import { FindButton, QuickFind } from "./quick-find";

/** How many things wait for the editor on each page (lib/admin-attention.ts), streamed in after the menu. */
export type NavCounts = Promise<Partial<Record<AdminPageId, number>>>;

/**
 * The admin's frame: a sidebar beside the page from `lg` up, and below that a bar under the site header naming the page
 * you're on, which opens the same menu as a sheet.
 */
export function AdminShell({ counts, account, children }: { counts: NavCounts; account: React.ReactNode; children: React.ReactNode }) {
  return <AdminShellView path={usePathname()} counts={counts} account={account}>{children}</AdminShellView>;
}

/** Also the Suspense fallback (no page highlighted, no counts) while the path streams in. */
export function AdminShellView({ path, counts, account, children }: {
  path: string | null; counts: NavCounts | null; account?: React.ReactNode; children?: React.ReactNode;
}) {
  const [find, setFind] = useState(false);
  const page = adminPageOf(path);
  return (
    <div data-admin-shell className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden border-r border-stone-200 bg-white lg:block">
        <div className="sticky top-14 flex h-[calc(100dvh-3.5rem)] flex-col">
          <div className="p-3 pb-2"><FindButton onClick={() => setFind(true)} /></div>
          <nav aria-label="Admin" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4"><NavList page={page} counts={counts} /></nav>
          <div className="border-t border-stone-200 px-4 py-2.5">{account}</div>
        </div>
      </aside>
      <PhoneBar path={path} page={page} counts={counts} account={account} onFind={() => setFind(true)} />
      <div className="mx-auto w-full min-w-0 max-w-[88rem] px-4 py-5 lg:px-8 lg:py-6">{children}</div>
      <QuickFind open={find} setOpen={setFind} />
    </div>
  );
}

function NavList({ page, counts, big = false }: { page: AdminPage | null; counts: NavCounts | null; big?: boolean }) {
  return (
    <div className="space-y-3">
      {ADMIN_NAV.map((g) => (
        <div key={g.heading ?? "top"}>
          {g.heading && <p className="px-2.5 pb-0.5 pt-1 text-xs font-semibold text-stone-500">{g.heading}</p>}
          <ul>
            {g.items.map((p) => {
              const on = page?.id === p.id;
              return (
                <li key={p.id}>
                  <Link href={p.href} aria-current={on ? "page" : undefined} title={p.note}
                    className={`flex items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors ${big ? "py-2.5" : "py-1.5"} ${on
                      ? "bg-[var(--brand)]/10 font-semibold text-[var(--brand)]" : "text-stone-700 hover:bg-stone-100 hover:text-stone-900"}`}>
                    <Icon name={p.icon} size={16} className={on ? "" : "text-stone-500"} />
                    <span className="min-w-0 flex-1 truncate">{p.label}</span>
                    {counts && <Suspense fallback={null}><Count id={p.id} counts={counts} /></Suspense>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The number of things waiting for you on that page. Only ever that: nothing else in the menu carries a number. */
function Count({ id, counts }: { id: AdminPageId; counts: NavCounts }) {
  const n = use(counts)[id] ?? 0;
  if (!n) return null;
  return (
    <span className="rounded-full bg-[var(--status-attention)]/20 px-1.5 text-xs font-semibold leading-5 tabular-nums text-stone-900">
      {n > 999 ? "999+" : n}<span className="sr-only"> waiting for you</span>
    </span>
  );
}

function PhoneBar({ path, page, counts, account, onFind }: {
  path: string | null; page: AdminPage | null; counts: NavCounts | null; account: React.ReactNode; onFind: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <div className="sticky top-14 z-20 flex items-center gap-2 border-b border-stone-200 bg-white px-2 py-1.5 lg:hidden">
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}
        className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-left hover:bg-stone-50">
        <Icon name="Menu" size={18} className="text-[var(--brand)]" />
        <span className="min-w-0 truncate text-sm"><span className="text-stone-500">Admin</span> <span className="font-semibold">{page?.label ?? "menu"}</span></span>
        {counts && <Suspense fallback={null}><Count id="overview" counts={counts} /></Suspense>}
      </button>
      <button type="button" onClick={onFind} className="flex min-h-10 items-center gap-1.5 rounded-md px-3 text-sm text-stone-700 hover:bg-stone-50">
        <Icon name="Search" size={16} />Find
      </button>
      <dialog ref={ref} aria-label="Admin menu" onClose={() => setOpen(false)} onMouseDown={(e) => { if (e.target === ref.current) setOpen(false); }}
        className="m-0 h-dvh max-h-none w-[min(20rem,88vw)] max-w-none flex-col bg-white p-0 shadow-2xl backdrop:bg-stone-900/50 open:flex">
        <div className="flex items-center justify-between border-b border-stone-200 py-1.5 pl-5 pr-2">
          <p className="font-semibold">Admin</p>
          <button type="button" onClick={() => setOpen(false)} className="flex min-h-10 items-center gap-1.5 rounded-md px-3 text-sm hover:bg-stone-50">
            <Icon name="X" size={16} />Close
          </button>
        </div>
        <nav aria-label="Admin" className="min-h-0 flex-1 overflow-y-auto px-3 py-2"><NavList page={page} counts={counts} big /></nav>
        <div className="border-t border-stone-200 px-4 py-2.5">{account}</div>
      </dialog>
    </div>
  );
}
