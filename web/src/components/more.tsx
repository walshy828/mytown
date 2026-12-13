/**
 * "Show 5 more" that opens in place (native <details>, no JavaScript). Replaces "+5 more in Research view": nobody
 * should have to find a global switch to read the rest of a list. Research view still shows everything open.
 */
export function More({ count, noun, children, className = "" }: { count: number; noun: string; children: React.ReactNode; className?: string }) {
  if (count <= 0) return null;
  return (
    <details className={`group mt-3 ${className}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md py-1 text-sm font-medium text-[var(--brand)] hover:underline [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">Show {count} more{noun ? ` ${noun}` : ""}</span>
        <span className="hidden group-open:inline">Show fewer</span>
        <span aria-hidden className="transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}
