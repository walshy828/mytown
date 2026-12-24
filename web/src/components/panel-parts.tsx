import Link from "next/link";
import type { IconName } from "@/lib/visual";
import { BodyIcon, Icon } from "./visual";

/** One column of a menu panel (components/nav.tsx, components/menu-panels.tsx). */
export function PanelColumn({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 py-1">
      <p className="px-4 pb-0.5 pt-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{heading}</p>
      {children}
    </div>
  );
}

/** One line of a panel: icon, name, and what is there. `slug` draws a board's own icon. */
export function PanelLink({ href, icon, slug, label, note, aside }: { href: string; icon?: IconName; slug?: string; label: string; note?: string; aside?: string }) {
  return (
    <Link href={href} className="flex items-start gap-2.5 px-4 py-1.5 hover:bg-stone-50">
      {slug ? <BodyIcon slug={slug} name={label} size={17} className="mt-0.5 shrink-0 text-[var(--brand)]" />
        : icon && <Icon name={icon} size={17} className="mt-0.5 shrink-0 text-[var(--brand)]" />}
      <span className="min-w-0 flex-1">
        <span className="block font-medium leading-snug">{label}</span>
        {note && <span className="block text-xs leading-snug text-stone-500">{note}</span>}
      </span>
      {aside && <span className="shrink-0 pt-0.5 text-xs tabular-nums text-stone-500">{aside}</span>}
    </Link>
  );
}
