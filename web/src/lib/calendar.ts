/** Shared by the Decisions calendar and Home's week strip. */

/** "Southborough Select Board" and "Select Board meeting" are the same body. */
export const bodyKey = (b: string | null | undefined) =>
  (b ?? "").toLowerCase().replace(/&/g, "and").replace(/\b(meeting|the|town of|southborough)\b/g, "").replace(/[^a-z]+/g, " ").trim();

/** Summaries of joint meetings name the neighbouring town's boards; say so rather than mix them in silently. */
export const otherTown = (b: string | null) => !!b && /northborough/i.test(b) && !/southborough/i.test(b);

/** Same plan written down by several meetings in slightly different words: one key. */
export const itemKey = (what: string) => what.toLowerCase().replace(/[^a-z0-9]+/g, " ").slice(0, 48);

/** "Board of Health meeting, 9:30 a.m." only restates the row it sits in. */
export const restatesRow = (what: string, body: string | null) =>
  !!bodyKey(body) && itemKey(what).replace(/^(next|regular) /, "").startsWith(`${bodyKey(body)} meeting`);
