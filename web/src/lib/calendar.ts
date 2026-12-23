/** Shared by the Calendar page and Home's week strip. */

import { shortBoardName } from "./board-order";

/** "Southborough Select Board" and "Select Board meeting" are the same body; so are the two names of the Regional School Committee. */
export const bodyKey = (b: string | null | undefined) =>
  shortBoardName(b ?? "").toLowerCase().replace(/&/g, "and").replace(/\b(meeting|the|town of|southborough)\b/g, "").replace(/[^a-z]+/g, " ").trim();

/** Summaries of joint meetings name the neighbouring town's boards; say so rather than mix them in silently. */
export const otherTown = (b: string | null) => !!b && /northborough/i.test(b) && !/southborough/i.test(b);

/** Same plan written down by several meetings in slightly different words: one key. */
export const itemKey = (what: string) => what.toLowerCase().replace(/[^a-z0-9]+/g, " ").slice(0, 48);

/** "Board of Health meeting, 9:30 a.m." only restates the row it sits in. */
export const restatesRow = (what: string, body: string | null) =>
  !!bodyKey(body) && itemKey(what).replace(/^(next|regular) /, "").startsWith(`${bodyKey(body)} meeting`);

/** The Monday of a date's week, YYYY-MM-DD. */
export function weekOf(date: string) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** "7:30 p.m." and "7:30 pm" both read "7:30 PM". */
export const clockTime = (t: string | null | undefined) => t?.replace(/\b([ap])\.?m\b\.?/i, (_, x: string) => `${x.toUpperCase()}M`) ?? null;

/** "This week", "Last week", "Next week", else "Week of January 11". `monday` as `weekOf` gives it. */
export function weekTitle(monday: string, today: string) {
  const n = Math.round((Date.parse(monday) - Date.parse(weekOf(today))) / (7 * 864e5));
  return n === 0 ? "This week" : n === -1 ? "Last week" : n === 1 ? "Next week"
    : `Week of ${new Date(monday + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric" })}`;
}
