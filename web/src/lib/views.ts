import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { q, TOWN } from "./db";

/**
 * Reader interest (docs/enrichment-design.md §4.3): unique readers per topic page per day.
 *
 * A reader is the random `vid` cookie, hashed with a salt that changes daily, so stored rows can't link one person's
 * days together. No IP, user agent or user id is stored; hashes are deleted after 2 days, leaving daily counts.
 */

const BOT = /bot|crawl|spider|slurp|preview|fetch|monitor|headless|lighthouse|curl|wget|python|httpclient/i;

export type ViewSkip = "privacy" | "admin" | "bot" | "from_home" | "unknown_topic" | "repeat";

export function skipReason(h: { gpc: string | null; dnt: string | null; ua: string | null; noview: boolean; from: string | null }):
  ViewSkip | null {
  if (h.gpc === "1" || h.dnt === "1") return "privacy";        // Global Privacy Control / Do Not Track: not counted
  if (h.noview) return "admin";
  if (!h.ua || BOT.test(h.ua)) return "bot";
  if (h.from === "/") return "from_home";                      // a click from the Five doesn't feed the Five
  return null;
}

export const newViewerId = () => randomBytes(16).toString("hex");

/** Count one reader for a topic today. Returns false when it was already counted, or the topic isn't shown. */
export async function recordView(topicId: string, viewerId: string): Promise<boolean | "unknown_topic"> {
  const [t] = await q<{ ok: boolean }>(
    "SELECT true AS ok FROM topics WHERE town_slug=$1 AND topic_id=$2 AND NOT hidden", [TOWN, topicId]);
  if (!t) return "unknown_topic";
  await q("INSERT INTO view_salts (day, salt) VALUES (current_date, $1) ON CONFLICT (day) DO NOTHING", [randomBytes(32).toString("hex")]);
  const [{ salt }] = await q<{ salt: string }>("SELECT salt FROM view_salts WHERE day = current_date");
  const viewer = createHash("sha256").update(`${salt}|${viewerId}|${topicId}`).digest("hex");
  const added = await q<{ day: string }>(
    `INSERT INTO topic_view_hits (town_slug, day, topic_id, viewer) VALUES ($1, current_date, $2, $3)
     ON CONFLICT DO NOTHING RETURNING day::text`, [TOWN, topicId, viewer]);
  if (!added.length) return false;
  await q(`INSERT INTO topic_views_daily (town_slug, topic_id, day, uniques) VALUES ($1, $2, current_date, 1)
           ON CONFLICT (town_slug, topic_id, day) DO UPDATE SET uniques = topic_views_daily.uniques + 1`, [TOWN, topicId]);
  // Forget hashes and salts after 2 days; only the daily counts stay.
  await q("DELETE FROM topic_view_hits WHERE day < current_date - 1");
  await q("DELETE FROM view_salts WHERE day < current_date - 1");
  return true;
}
