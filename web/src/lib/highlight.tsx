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

/**
 * Highlighting a quoted passage (`?q=<quote>`): a school newsletter summary links to the words it rests on. Matching
 * ignores case, punctuation and line breaks (the worker's validator compares quotes the same way); "..." splits a quote
 * into parts that are each marked.
 */
function quoteRegexes(quote: string): RegExp[] {
  return quote.split(/\.\.\.|…/).map((f) => f.match(/[A-Za-z0-9]+/g) ?? []).filter((w) => w.length > 0)
    .map((w) => new RegExp(w.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^A-Za-z0-9]+"), "i"));
}

export function quoteSpans(text: string, quote: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const re of quoteRegexes(quote)) {
    const m = re.exec(text);
    if (m) spans.push([m.index, m.index + m[0].length]);
  }
  return spans.sort((a, b) => a[0] - b[0]);
}

export function parseQ(v: string | string[] | undefined): string | null {
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s.slice(0, 400) : null;
}

/** How many parts of the quote were found in the text (0 = not on this page). */
export const quoteHits = (text: string, quote: string | null) => (quote ? quoteSpans(text, quote).length : 0);

/** The text with each found part of the quote in a <mark>; the first gets `first` as its id. */
export function HlQuote({ text, quote, first }: { text: string; quote: string | null; first?: string }): ReactNode {
  if (!quote || !text) return text;
  const spans = quoteSpans(text, quote);
  if (!spans.length) return text;
  const out: ReactNode[] = [];
  let last = 0;
  spans.forEach(([a, b], k) => {
    if (a < last) return;
    if (a > last) out.push(text.slice(last, a));
    out.push(<Mark key={k} id={first && k === 0 ? first : undefined}>{text.slice(a, b)}</Mark>);
    last = b;
  });
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/**
 * For posts we summarize but don't republish (school newsletters): only the lines holding the quote, one line either
 * side, with student names replaced. Returns null when the quote isn't found (the page then shows no text at all).
 */
export function excerptFor(text: string, quote: string | null, mask: string[] = []): string | null {
  if (!quote) return null;
  const spans = quoteSpans(text, quote);
  if (!spans.length) return null;
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  const lineOf = (pos: number) => { let l = 0; while (l + 1 < starts.length && starts[l + 1] <= pos) l++; return l; };
  const lines = text.split("\n");
  const keep = new Set<number>();
  for (const [a, b] of spans) for (let l = lineOf(a) - 1; l <= lineOf(Math.max(a, b - 1)) + 1; l++) if (l >= 0 && l < lines.length) keep.add(l);
  const out: string[] = [];
  let prev = -2;
  for (const l of [...keep].sort((x, y) => x - y)) {
    if (l > prev + 1 && out.length) out.push("…");
    out.push(lines[l]);
    prev = l;
  }
  let s = out.join("\n");
  for (const name of mask) s = s.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"), "[student]");
  return s;
}
