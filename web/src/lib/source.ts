/** Where a key number on a topic page comes from (worker/towndigest/ai/number_sources.py), and the links that show it. */
export type NumberSource = {
  kind: "meeting" | "document";
  label: string;
  date: string | null;
  meeting_id?: number; item?: number;
  document_id?: number; page?: number;
  /** For a meeting item: the same figure on a page of that meeting's packet or agenda. */
  doc?: { document_id: number; page: number; title: string } | null;
};

/** `from` carries the page the reader came from, so the source page can link back. Only our own topic, school and meeting paths. */
export function safeFrom(v: string | string[] | undefined): { href: string; label: string } | null {
  const s = Array.isArray(v) ? v[0] : v;
  if (s && /^\/topics\/[A-Za-z0-9%_.-]+$/.test(s)) return { href: `${s}#key-numbers`, label: "the topic" };
  if (s && /^\/schools(\/[a-z0-9-]+)?$/.test(s)) return { href: s, label: s === "/schools" ? "Schools" : "the school page" };
  if (s && /^\/meetings\/\d+$/.test(s)) return { href: s, label: "the meeting" };
  return null;
}

const tail = (n: number, from?: string) => `n=${n}${from ? `&from=${encodeURIComponent(from)}` : ""}`;

export function meetingHref(s: NumberSource, n: number, from?: string): string {
  return `/meetings/${s.meeting_id}?item=${s.item ?? 0}&${tail(n, from)}#item-${s.item ?? 0}`;
}

export function docHref(documentId: number, page: number, n: number, from?: string): string {
  return `/documents/${documentId}?page=${page}&${tail(n, from)}#hl`;
}

/** The figure itself as a link: the document page that prints it when we have one (easiest to check), else the meeting item. */
export function figureHref(s: NumberSource | null | undefined, n: number, from?: string): string | null {
  if (s?.kind === "document" && s.document_id) return docHref(s.document_id, s.page ?? 1, n, from);
  if (s?.kind === "meeting" && s.meeting_id) return s.doc ? docHref(s.doc.document_id, s.doc.page, n, from) : meetingHref(s, n, from);
  return null;
}

/**
 * Where a citation points. Every source link on the site goes through `citeHref`, so a reader always lands in the
 * site's own reader (meeting item or document page, with the figure or quote marked) and only falls back to the
 * town's original file when we don't hold the text. `url` cites go through /source, which makes that call.
 */
export type CiteTo =
  | { meeting: number; item?: number | null }
  | { doc: number; page?: number | null }
  | { url: string; page?: number | null };

export type CiteMark = { n?: number | null; q?: string | null; from?: string | null };

export function citeHref(to: CiteTo, mark: CiteMark = {}): string {
  const u = new URLSearchParams();
  const page = "page" in to ? to.page : null;
  if ("item" in to && to.item != null) u.set("item", String(to.item));
  if (page) u.set("page", String(page));
  if (mark.n != null) u.set("n", String(mark.n));
  if (mark.q) u.set("q", mark.q);
  if (mark.from) u.set("from", mark.from);
  const qs = u.size ? `?${u}` : "";
  if ("meeting" in to) return `/meetings/${to.meeting}${qs}${to.item != null ? `#item-${to.item}` : ""}`;
  if ("doc" in to) return `/documents/${to.doc}${qs}${mark.n != null || mark.q ? "#hl" : ""}`;
  u.set("url", to.url);
  return `/source?${u}`;
}

export const citeKind = (to: CiteTo): "meeting" | "document" | "web" => ("meeting" in to ? "meeting" : "doc" in to ? "document" : "web");
