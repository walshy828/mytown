/** Reader text never shows ISO dates (docs/ui-review-2026-12.md §2.10): "2026-08-11" → "Aug 11, 2026". */
export const dayOf = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d)
  ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : d;

/** The same inside running text (AI prose sometimes writes "by 2026-08-11"). */
export const isoInText = (s: string) => s.replace(/\b(20\d\d-[01]\d-[0-3]\d)\b/g, (m) => dayOf(m));

/** A timestamp ("2026-12-13 14:05:22.1+00") as a day. */
export const dayOfStamp = (s: string | null | undefined) => (s ? dayOf(s.slice(0, 10)) : "");

/**
 * Reader text cleanup for AI prose (§2.9): drop the "per the captions" / "according to the transcript" asides that
 * end up in every item, fix doubled periods, and write ISO dates as words. "(captions: three yes, two no)" stays:
 * it quotes what was heard, not a hedge.
 */
export const tidy = (s: string) => isoInText(s
  .replace(/\s*\((?:per|according to|from) (?:the )?(?:auto-)?(?:captions|transcript)\)/gi, "")
  .replace(/,?\s+(?:per|according to) (?:the )?(?:auto-)?(?:captions|transcript)\b/gi, "")
  .replace(/(?<!\.)\.\.(?!\.)/g, ".")
  .replace(/\s+([.,;])/g, "$1"));
