/** The site's mark, "the path": an S made of connected steps, the last one still open, like the Last / Next steps on a topic.
 *  A rounded square on purpose: a round emblem reads as a town seal. Source file: docs/brand/mark.svg. */
export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 100" className={className}>
      <rect width="100" height="100" rx="22" fill="#1f3a5f" />
      <path d="M70 26H42a12 12 0 0 0 0 24h16a12 12 0 0 1 0 24H30" fill="none" stroke="#c8a23c" strokeWidth="8" strokeLinecap="round" />
      <circle cx="30" cy="74" r="8.5" fill="#f6efdc" />
      <circle cx="50" cy="50" r="8.5" fill="#f6efdc" />
      <circle cx="70" cy="26" r="8" fill="#1f3a5f" stroke="#f6efdc" strokeWidth="5" />
    </svg>
  );
}
