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

/** `from` carries the page the reader came from, so the source page can link back. Only our own topic and school paths. */
export function safeFrom(v: string | string[] | undefined): { href: string; label: string } | null {
  const s = Array.isArray(v) ? v[0] : v;
  if (s && /^\/topics\/[A-Za-z0-9%_.-]+$/.test(s)) return { href: `${s}#key-numbers`, label: "the topic" };
  if (s && /^\/schools(\/[a-z0-9-]+)?$/.test(s)) return { href: s, label: s === "/schools" ? "Schools" : "the school page" };
  return null;
}

const tail = (n: number, from?: string) => `n=${n}${from ? `&from=${encodeURIComponent(from)}` : ""}`;

export function meetingHref(s: NumberSource, n: number, from?: string): string {
  return `/meetings/${s.meeting_id}?item=${s.item ?? 0}&${tail(n, from)}#item-${s.item ?? 0}`;
}

export function docHref(documentId: number, page: number, n: number, from?: string): string {
  return `/documents/${documentId}?page=${page}&${tail(n, from)}#hl`;
}
