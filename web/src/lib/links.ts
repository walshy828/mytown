import "server-only";
/**
 * Links the record states outright, read from the `links` view (migration 0054; worker/towndigest/links.py builds the
 * rule rows nightly). docs/freshness-and-connections-design.md §8.
 */
import { getBoardDef, getJointMeetings } from "./boards";
import { q, TOWN } from "./db";

export type BodyCount = { slug: string; name: string; href: string | null; n: number; latest: { meeting: number; item: number | null; date: string; title: string } };
export type Referrals = { incoming: BodyCount[]; outgoing: BodyCount[] };

const bodyName = (slug: string) => slug === "town-meeting" ? "Town Meeting" : getBoardDef(slug)?.name ?? slug.replace(/-/g, " ");
const bodyHref = (slug: string) => slug === "town-meeting" ? null : getBoardDef(slug) ? `/boards/${slug}` : null;

/** Which bodies send items to this board, and which it sends on to (from summary items' decisions). */
export async function getReferrals(slug: string): Promise<Referrals> {
  // A session it held with the other board is its own meeting: nothing was sent anywhere.
  const mine = getBoardDef(slug)?.meeting_boards ?? [slug];
  const own = (await getJointMeetings()).filter((j) => mine.includes(j.board)).map((j) => j.held_with);
  const rows = await q<{ dir: "in" | "out"; other: string; n: number; meeting: number; item: number | null; date: string; title: string | null }>(
    `WITH r AS (
       SELECT CASE WHEN l.to_id = $2 THEN 'in' ELSE 'out' END AS dir,
              CASE WHEN l.to_id = $2 THEN l.from_id ELSE l.to_id END AS other, l.meeting_id, l.item_idx, l.date
         FROM links l WHERE l.town_slug=$1 AND l.via='referral' AND (l.to_id = $2 OR l.from_id = $2)
          AND (l.meeting_id IS NULL OR l.meeting_id <> ALL($3::int[])))
     SELECT DISTINCT ON (dir, other) dir, other, count(*) OVER (PARTITION BY dir, other)::int AS n,
            r.meeting_id AS meeting, r.item_idx AS item, to_char(r.date,'YYYY-MM-DD') AS date,
            s.summary->'items'->r.item_idx->>'title' AS title
       FROM r LEFT JOIN meeting_summaries s ON s.meeting_id = r.meeting_id
      ORDER BY dir, other, r.date DESC`, [TOWN, slug, own]);
  const to = (dir: "in" | "out") => rows.filter((r) => r.dir === dir && r.other !== slug)
    .map((r) => ({ slug: r.other, name: bodyName(r.other), href: bodyHref(r.other), n: r.n,
      latest: { meeting: r.meeting, item: r.item, date: r.date, title: r.title ?? "" } }))
    .sort((a, b) => b.n - a.n);
  return { incoming: to("in"), outgoing: to("out") };
}

export type SharedRecord = {
  kind: "address" | "article" | "case"; key: string; label: string; meeting_id: number; item_idx: number | null;
  line_no: number | null; date: string; board: string; title: string;
};

/**
 * Other meetings that share an address, warrant article or case number with this topic's own items (or that a rule
 * ties to the topic), but that aren't tagged to it: the record says they are connected even if the summary didn't.
 */
export async function getSharedRecord(topicIds: string[], limit = 12): Promise<SharedRecord[]> {
  if (!topicIds.length) return [];
  return q<SharedRecord>(
    `WITH mine AS (
       SELECT DISTINCT e.kind, e.key FROM entity_links e
         JOIN topic_mentions tm ON tm.meeting_id = e.meeting_id AND tm.source = 'meeting_item' AND tm.status = 'accepted'
          AND split_part(tm.ref, ':', 3)::int = e.item_idx AND tm.topic_id = ANY($2)
        WHERE e.town_slug=$1 AND e.kind <> 'referral'
       UNION SELECT DISTINCT kind, key FROM entity_links WHERE town_slug=$1 AND topic_id = ANY($2))
     SELECT DISTINCT ON (e.meeting_id, coalesce(e.item_idx, -e.line_no)) e.kind, e.key, e.label, e.meeting_id, e.item_idx,
            e.line_no, to_char(e.event_date,'YYYY-MM-DD') AS date, b.name AS board,
            coalesce(s.summary->'items'->e.item_idx->>'title', e.quote, '') AS title
       FROM entity_links e JOIN mine USING (kind, key)
       JOIN meetings m ON m.id = e.meeting_id JOIN boards b ON b.id = m.board_id
       LEFT JOIN meeting_summaries s ON s.meeting_id = e.meeting_id
      WHERE e.town_slug=$1
        AND NOT EXISTS (SELECT 1 FROM topic_mentions tm WHERE tm.meeting_id = e.meeting_id AND tm.topic_id = ANY($2)
                          AND tm.status = 'accepted' AND (e.item_idx IS NULL OR tm.source <> 'meeting_item'
                          OR split_part(tm.ref, ':', 3)::int = e.item_idx))
      ORDER BY e.meeting_id, coalesce(e.item_idx, -e.line_no), e.event_date DESC
      LIMIT $3`, [TOWN, topicIds, limit]);
}
