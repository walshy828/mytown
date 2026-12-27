import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";

export type RosterMember = { name: string; role: string | null; is_chair: boolean; email: string | null };
export type Roster = {
  board: string; members: RosterMember[]; chair: RosterMember | null;
  group_email: string | null; office_email: string | null; as_of: string; url: string | null;
};

/**
 * Who sits on each board now, read from the town's own board page (worker adapter `board_roster`). The annual report
 * names whoever chaired in the report year, so where a roster exists it wins for "who leads this board".
 * Keyed by board slug, which is also the department id on the government pages.
 */
export const getRosters = cache(async (): Promise<Map<string, Roster>> => {
  const out = new Map<string, Roster>();
  try {
    const rows = await q<{ slug: string; kind: string; name: string; role: string | null; is_chair: boolean; email: string | null; last_seen: string; source_url: string | null }>(
      `SELECT b.slug, m.kind, m.name, m.role, m.is_chair, m.email, m.last_seen::text, m.source_url
         FROM board_members m JOIN boards b ON b.id = m.board_id
        WHERE m.town_slug = $1 AND m.current ORDER BY b.slug, m.position`, [TOWN]);
    for (const r of rows) {
      const x = out.get(r.slug) ?? { board: r.slug, members: [], chair: null, group_email: null, office_email: null, as_of: r.last_seen, url: r.source_url };
      if (r.kind === "member") {
        const m = { name: r.name, role: r.role, is_chair: r.is_chair, email: r.email };
        x.members.push(m);
        if (r.is_chair) x.chair = m;
      } else if (r.kind === "group") x.group_email = r.email;
      else if (r.kind === "office") x.office_email = r.email;
      if (r.last_seen > x.as_of) x.as_of = r.last_seen;
      out.set(r.slug, x);
    }
  } catch { /* table not migrated yet: fall back to the annual report */ }
  return out;
});

