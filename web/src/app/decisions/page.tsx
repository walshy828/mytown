import { permanentRedirect } from "next/navigation";

/**
 * Retired (docs/headlines-and-navigation-design.md): the calendar, decisions ahead and recent votes live on /calendar.
 * A search went to the whole-site search until Headlines has its own.
 */
export default async function DecisionsPage({ searchParams }: PageProps<"/decisions">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  if (q) permanentRedirect(`/search?${new URLSearchParams({ q })}`);
  permanentRedirect(sp.cal === "grid" ? "/calendar?cal=grid" : "/calendar");
}
