"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { IconName } from "@/lib/visual";
import { Icon } from "./visual";

export type Tab = { key: string; href: string; label: string; /** On a phone. */ short?: string; icon?: IconName; note?: string };

/** The one tab row of the site's page families (docs/visual-language.md §16). It scrolls sideways on a phone. */
export function TabRow({ label, tabs, at }: { label: string; tabs: Tab[]; at: string | null }) {
  const nav = useRef<HTMLElement>(null);
  // On a phone the row is wider than the screen: start with the current tab in view.
  useEffect(() => {
    const n = nav.current, on = n?.querySelector<HTMLElement>("[aria-current]");
    if (n && on) n.scrollLeft = on.offsetLeft - (n.clientWidth - on.offsetWidth) / 2;
  }, [at]);
  return (
    <nav ref={nav} aria-label={label} className="relative -mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={at === t.key ? "page" : undefined}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-sm transition-colors ${at === t.key
            ? "border-[var(--brand)] bg-[var(--brand)]/5 font-semibold text-[var(--brand)]" : "border-stone-200 bg-white text-stone-700 hover:border-stone-400"}`}>
          {t.icon && <Icon name={t.icon} size={15} className="text-[var(--brand)]" />}
          {t.short ? <><span className="max-sm:hidden">{t.label}</span><span className="sm:hidden">{t.short}</span></> : t.label}
          {t.note && <span className="text-xs font-normal text-stone-500">{t.note}</span>}
        </Link>
      ))}
    </nav>
  );
}
