/**
 * Does a search name a page? Used for the "Go to" results and the suggestions under the search box (lib/pages.ts).
 * Pure functions. A match is on names only, never on a page's text, and has to cover most of the name, so "budget"
 * finds the Money page (which lists it as a name) and not every page about money.
 */
const DROP = new Set(["the", "a", "an", "of", "and", "for", "in", "on", "to", "town", "southborough", "page", "s"]);
/** Words that say what kind of thing it is: they count a little, so "planning" is most of "Planning Board". */
const GENERIC = new Set(["board", "committee", "commission", "department", "school", "council", "trust", "subcommittee", "authority", "elementary", "middle", "high"]);

const stem = (w: string) => {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  return w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;
};

/** Lowercase, plain letters, singular, without filler words. "Town Meeting" is one word: it isn't a meeting of a board. */
export function words(s: string): string[] {
  const all = s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\btown meetings?\b/g, "townmeeting").replace(/['’]s\b/g, "").replace(/['’.]/g, "")
    .split(/[^a-z0-9½]+/).filter(Boolean).map(stem);
  const kept = all.filter((w) => !DROP.has(w));
  return kept.length ? kept : all;
}

const weight = (ws: string[]) => ws.reduce((n, w) => n + (GENERIC.has(w) ? 0.25 : 1), 0);

/** The ways a search can be read: each side of "or", without quotes and -excluded words. */
export const readings = (query: string): string[][] =>
  query.split(/\s+or\s+/i).map((part) => words(part.replace(/(^|\s)-\S+/g, " "))).filter((w) => w.length);

/**
 * 0 (no match) to 100 (the name itself).
 * - every search word is in the name and covers at least `cover` of it ("planning" → Planning Board)
 * - or the whole name is in the search ("golf course irrigation" → Golf course), for names of two words up,
 *   or of one word when `distinct` ("neary roof" → Neary)
 * `typing`: the last word may be unfinished.
 */
export function matchName(query: string[], name: string, opts: { typing?: boolean; distinct?: boolean; cover?: number } = {}): number {
  const { typing = false, distinct = false, cover = 0.5 } = opts;
  const has = words(name);
  if (!query.length || !has.length) return 0;
  const left = [...has];
  let whole = true;
  const every = query.every((w, i) => {
    let at = left.indexOf(w);
    if (at < 0 && typing && i === query.length - 1) { at = left.findIndex((x) => x.startsWith(w)); whole = false; }
    if (at < 0) return false;
    left.splice(at, 1);
    return true;
  });
  if (every) {
    if (!left.length) return whole ? 100 : 95;
    const share = 1 - weight(left) / weight(has);
    // While typing, a name that starts with what's typed is worth offering however long the name is.
    const starts = typing && query.every((w, i) => (i === query.length - 1 ? has[i]?.startsWith(w) : has[i] === w));
    if (starts) return 60 + 30 * share;
    return share >= cover ? 50 + 40 * share : 0;
  }
  // side by side: "school building committee" doesn't name the School Committee
  const inQuery = query.some((_, i) => has.every((w, j) => query[i + j] === w));
  return inQuery && (has.length > 1 || distinct) ? 45 : 0;
}
