import { FAMILIES, type FamilyId } from "@/lib/site-pages";
import { TabRow } from "./tab-row";

/**
 * The top of every page in a family: the family's name and its tabs in the same place. The page's own title goes on the
 * line below (`name`, with `line` beside it), or in the page's own header. On a family's front page (`front`) the name
 * of the family is the page's title.
 */
export function FamilyBar({ label, tabs, front = false, name, line, side, className = "pb-3" }: {
  label: string; tabs: React.ReactNode; front?: boolean; name?: React.ReactNode; line?: React.ReactNode; side?: React.ReactNode; className?: string;
}) {
  const cls = "text-2xl font-semibold tracking-tight text-stone-900";
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        {front ? <h1 className={cls}>{label}</h1> : <p aria-hidden className={`${cls} max-sm:hidden`}>{label}</p>}
        <div className="min-w-0 max-sm:w-full">{tabs}</div>
        {side && <div className="ml-auto max-lg:ml-0">{side}</div>}
      </div>
      {name && (
        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-3">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--brand-ink)]">{name}</h1>
          {line && <div className="text-sm text-stone-600">{line}</div>}
        </div>
      )}
    </div>
  );
}

/** `FamilyBar` for a family listed in lib/site-pages.ts. `at`: the tab's address, null on a page under none of them. */
export function FamilyHead({ family, at, ...rest }: {
  family: Exclude<FamilyId, "schools">; at: string | null; front?: boolean; name?: React.ReactNode; line?: React.ReactNode; side?: React.ReactNode; className?: string;
}) {
  const f = FAMILIES[family];
  return <FamilyBar {...rest} label={f.label} tabs={<TabRow label={f.label} at={at}
    tabs={f.pages.map((p) => ({ key: p.href, href: p.href, label: p.tab ?? p.label, short: p.short, icon: p.icon }))} />} />;
}
