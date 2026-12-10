/** Town Dashboard mark: navy disc, gold ring and S, with a cream dot on the ring at July (month 7 of 12) for the 1727 founding.
 *  An original mark, not the town seal. Source files: docs/brand/. */
export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 100" className={className}>
      <circle cx="50" cy="50" r="50" fill="#1f3a5f" />
      <circle cx="50" cy="50" r="42.5" fill="none" stroke="#c8a23c" strokeWidth="2.6" />
      <path d="M63 35 C63 25 37 25 37 38 C37 50 63 50 63 62 C63 75 37 75 37 65" fill="none" stroke="#c8a23c" strokeWidth="9" strokeLinecap="round" />
      <circle cx="28.75" cy="86.8" r="5.2" fill="#f6efdc" stroke="#1f3a5f" strokeWidth="2.4" />
    </svg>
  );
}
