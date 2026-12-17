import { permanentRedirect } from "next/navigation";

/**
 * Retired (docs/headlines-and-navigation-design.md): the calendar and decisions ahead live on /calendar, recent votes
 * on /headlines (Votes only).
 * A search goes to the Headlines search (meetings' summaries and votes).
 */
export default async function DecisionsPage({ searchParams }: PageProps<"/decisions">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  if (q) permanentRedirect(`/headlines?${new URLSearchParams({ q })}`);
  permanentRedirect(sp.cal === "grid" ? "/calendar?cal=grid" : "/calendar");
}
