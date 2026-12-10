import type { ReactNode } from "react";

/**
 * Highlighting a figure inside a source (meeting item, document page): the topic page links with `?n=<value>` and the
 * page marks every place the text prints that number. Same idea as the worker's `number_in_quote`: separators are ignored
 * (OCR prints 2,498,035 as 2.498.035) and "$1.4 million", "$1.4M", "$156k" count.
 */
const SCALE: Record<string, number> = { billion: 1e9, million: 1e6, thousand: 1e3, k: 1e3, m: 1e6 };
const TOKEN = /\$?\d(?:[\d,.]*\d)?(?:\s?(?:billion|million|thousand|k|m)\b)?/gi;

/** The number in the URL (?n=1400000), or null. */
export function parseN(v: string | string[] | undefined): number | null {
  const x = Number(Array.isArray(v) ? v[0] : v);
  return Number.isFinite(x) && x !== 0 ? x : null;
}

/** Keep in step with `_token_is` in worker/towndigest/ai/number_sources.py (which decides where the link points). */
function matches(token: string, value: number): boolean {
  const v = Math.abs(value);
  const m = /^\$?(\d[\d,.]*)\s?(billion|million|thousand|k|m)?$/i.exec(token);
  if (!m) return false;
  const [, num, unit] = m;
  const x = Number(num.replace(/,/g, ""));
  if (unit) return Number.isFinite(x) && Math.abs(x * SCALE[unit.toLowerCase()] - v) <= SCALE[unit.toLowerCase()] * 0.006;
  if (Number.isFinite(x) && Math.abs(x - v) < (v >= 100 ? 0.5 : 0.005)) return true;
  return v >= 1000 && Number.isInteger(v) && num.replace(/[,.]/g, "") === String(v);
}

/** The text with every printed occurrence of `value` in a <mark>. `first` gives the first mark an id to scroll to. */
export function Hl({ text, n, first }: { text: string; n: number | null; first?: string }): ReactNode {
  if (n == null || !text) return text;
  const out: ReactNode[] = [];
  let last = 0, k = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (!matches(m[0], n)) continue;
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<Mark key={k} id={first && k === 0 ? first : undefined}>{m[0]}</Mark>);
    last = at + m[0].length;
    k++;
  }
  if (!k) return text;
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export function Mark({ children, id }: { children: ReactNode; id?: string }) {
  return <mark id={id} className="scroll-mt-28 rounded bg-amber-200 px-0.5 text-stone-900 ring-1 ring-amber-400">{children}</mark>;
}

/** How many places in the text print the number (to say "not found on this page" instead of showing nothing). */
export function countHits(text: string, n: number | null): number {
  if (n == null) return 0;
  let c = 0;
  for (const m of text.matchAll(TOKEN)) if (matches(m[0], n)) c++;
  return c;
}
