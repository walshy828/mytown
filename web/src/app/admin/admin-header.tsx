import Link from "next/link";
import { Icon } from "@/components/visual";

/** The top of every admin page: its name, one line on what it's for, and its main buttons on the right. */
export function AdminHeader({ title, intro, actions, back }: {
  title: React.ReactNode; intro?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string };
}) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-3xl">
        {back && <Link href={back.href} className="mb-1 inline-flex items-center gap-1 text-sm text-[var(--brand)] hover:underline"><Icon name="ArrowLeft" size={14} />{back.label}</Link>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {intro && <p className="mt-1 text-sm text-stone-600">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Admin buttons. One solid button per view: the next thing to do. */
export const BTN = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-50 disabled:opacity-50";
export const BTN_MAIN = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white hover:bg-[var(--brand-ink)] disabled:opacity-50";
