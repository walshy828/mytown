import { Icon } from "./visual";

/**
 * The site's rule for condensing (docs/visual-language.md §10): show the newest or the current thing, and put the rest
 * one tap away in place. Three sizes of the same control, all native <details> with the chevron on the left:
 *   Fold      a whole section: its heading stays, with a line saying what is inside
 *   FoldLine  one line of a list, opening to its detail
 *   More      the rest of a list ("Show 5 more", components/more.tsx)
 * A link to #id opens whatever it sits in (OpenOnHash). Simple starts folded, Research starts open.
 */
// suppressHydrationWarning: a browser that lands on a link inside a fold opens it before React loads, which is fine.
const SUMMARY = "cursor-pointer list-none [&::-webkit-details-marker]:hidden";

export function Fold({ id, title, gist, open = false, sub = false, children }: {
  id: string; title: string; /** What is inside, in a few words: counts, dates, the main figure. */ gist?: React.ReactNode; open?: boolean;
  /** Detail inside a section that already has its heading: a smaller heading, less air. */ sub?: boolean; children: React.ReactNode;
}) {
  const Head = sub ? "h3" : "h2";
  return (
    <details id={id} open={open} suppressHydrationWarning className="group/fold scroll-mt-28 border-b border-stone-200">
      <summary className={`${SUMMARY} flex items-start gap-2.5 ${sub ? "py-3" : "py-4"} hover:bg-stone-100/60`}>
        <Icon name="ChevronRight" size={18} className={`${sub ? "mt-0.5" : "mt-1"} text-[var(--brand)] transition-transform group-open/fold:rotate-90`} />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5">
          <Head className={`${sub ? "text-base" : "text-lg"} font-semibold text-[var(--brand)]`}>{title}</Head>
          {gist && <span className="text-sm text-stone-600">{gist}</span>}
        </span>
      </summary>
      <div className={sub ? "pb-6 pt-1" : "pb-8 pt-1"}>{children}</div>
    </details>
  );
}

export function FoldLine({ line, open = false, children, className = "" }: { line: React.ReactNode; open?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <details open={open} suppressHydrationWarning className={`group/line ${className}`}>
      <summary className={`${SUMMARY} flex items-start gap-1.5 rounded py-0.5 hover:underline`}>
        <Icon name="ChevronRight" size={15} className="mt-[3px] text-[var(--brand)] transition-transform group-open/line:rotate-90" />
        <span className="min-w-0">{line}</span>
      </summary>
      <div className="pb-1 pl-[21px] pt-0.5">{children}</div>
    </details>
  );
}
