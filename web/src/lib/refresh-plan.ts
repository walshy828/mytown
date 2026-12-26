import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";

/**
 * The master refresh plan: hand-kept pages and when each needs another look (docs/refresh-plan-design.md). The worker works it
 * out from towns/<slug>/refresh.yaml in the nightly `freshness` step (worker/towndigest/refresh_plan.py) and stores it here.
 */
export type RefreshEntry = {
  id: string; title: string; pages: string[]; files: string[]; checked: string; state: "due" | "soon" | "ok"; why: string[];
  links: { label: string; href: string }[]; next: string | null; next_what: string | null; effort: "small" | "medium" | "large"; steps: string[];
};

export const getRefreshPlan = cache(async (): Promise<{ at: string; entries: RefreshEntry[] } | null> => {
  const [r] = await q<{ value: { at: string; entries: RefreshEntry[] } }>(`SELECT value FROM app_settings WHERE town_slug=$1 AND key='refresh_plan'`, [TOWN]);
  return r?.value ?? null;
});

/** What to paste into Claude Code: the skill reads the entry's own steps from the plan file. */
export const refreshPrompt = (es: RefreshEntry[]) =>
  `Refresh the hand-kept pages in the refresh plan (town-refresh skill, step 10), one at a time: ${es.map((e) => e.id).join(", ")}. `
  + "For each, compare the page with what the record says since its last check, show me what you would change, then mark it done.";
