import { quoteSpans } from "@/lib/highlight";

/**
 * Links into the original, as close to the cited words as the original allows:
 *   web pages  a text fragment (#:~:text=…): the browser scrolls to the words and marks them itself (Chrome, Edge,
 *              Safari 16.1+, Firefox 131+; an older one opens the page at the top)
 *   PDFs       #page=N
 *   the rest   (Google Drive, Word and PowerPoint files) the file, from its start
 */

/** encodeURIComponent leaves "-" alone, but a text fragment reads it as syntax. */
const enc = (s: string) => encodeURIComponent(s).replace(/-/g, "%2D");
const LONG = 90;

/** The url with a text fragment for each part of the quote found in `text` (the stored page text, as the site prints it). */
export function atWords(url: string, text: string, quote: string | null): { href: string; exact: boolean } {
  const parts = quote ? quoteSpans(text, quote).flatMap(([a, b]) => [fragment(text, a, b), afterDate(text, a, b)]).filter((x) => x != null) : [];
  if (!parts.length || url.includes("#")) return { href: url, exact: false };
  return { href: `${url}#:~:${parts.map((p) => `text=${p}`).join("&")}`, exact: true };
}

function fragment(text: string, a: number, b: number): string | null {
  // Links carry at most 300 characters of a quote, so the last word can be cut; the browser only matches whole words.
  if (/[A-Za-z0-9]/.test(text[b] ?? "") && /[A-Za-z0-9]/.test(text[b - 1] ?? "")) b = a + text.slice(a, b).replace(/[A-Za-z0-9]+$/, "").length;
  const s = text.slice(a, b).trim();
  if (!s) return null;
  if (s.length <= LONG && !s.includes("\n")) return enc(s);
  // Long, or over several paragraphs: "first words,last words" marks everything between them.
  const lines = s.split("\n").map((l) => l.trim()).filter(Boolean);
  const head = lines[0].split(/\s+/), tail = lines[lines.length - 1].split(/\s+/);
  if (lines.length === 1 && head.length < 10) return enc(s);
  return `${enc(head.slice(0, 5).join(" "))},${enc(tail.slice(-5).join(" "))}`;
}

const DATE = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d[\d&-]*:?\s+/i;

/**
 * Calendar lines ("December 23:  Half Day") are often typed with extra non-breaking spaces after the date, which our stored
 * text folds into one and the browser won't match. So also look for the words after the date, when the post has them once.
 */
function afterDate(text: string, a: number, b: number): string | null {
  const s = text.slice(a, b), rest = s.replace(DATE, "");
  if (rest === s || rest.split(/\s+/).length < 2 || text.toLowerCase().split(rest.toLowerCase()).length !== 2) return null;
  return fragment(text, b - rest.length, b);
}

const TOWN_FILE = /southboroughma\.gov\/(DocumentCenter\/View|AgendaCenter\/ViewFile|ArchiveCenter\/ViewFile)\//i;

export type Original = { href: string; /** Where it lands: on the words, at the page, or at the start. */ lands: "words" | "page" | "start"; host: string };

export function originalOf(doc: { url: string; kind: string; converted: boolean }, page: { n: number; text: string }, quote: string | null): Original {
  let host = "";
  try { host = new URL(doc.url).hostname.replace(/^www\./, ""); } catch { /* keep the bare url */ }
  if (["school_post", "town_post", "news", "watch"].includes(doc.kind)) {
    const { href, exact } = atWords(doc.url, page.text, quote);
    return { href, lands: exact ? "words" : "start", host };
  }
  const pdf = !doc.converted && !doc.url.includes("#") && (/\.pdf(\?|$)/i.test(doc.url) || TOWN_FILE.test(doc.url));
  return pdf ? { href: `${doc.url}#page=${page.n}`, lands: "page", host } : { href: doc.url, lands: "start", host };
}
