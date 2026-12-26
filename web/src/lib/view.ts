import "server-only";
import { cookies } from "next/headers";

/** Two ways to read the same page: Simple (plain language, the so-what) and Research (scores, sources, every detail). */
export type View = "simple" | "research";

/** The reader's chosen level of detail (request-time; render inside <Suspense>). "deep" is the old name for research. */
export async function getView(): Promise<View> {
  const v = (await cookies()).get("view")?.value;
  return v === "research" || v === "deep" ? "research" : "simple";
}

/** Whether this reader closed Home's disclaimer box in the last 90 days (components/site-notice.tsx). */
export async function noticeClosed(): Promise<boolean> {
  return (await cookies()).has("noticed");
}

/** Whether this reader took the tour or closed Home's offer of it in the last year (components/tour.tsx). */
export async function tourSeen(): Promise<boolean> {
  return (await cookies()).has("toured");
}

export type Dollars = "nominal" | "real";

/** Whether dollar charts are shown as reported ("nominal") or adjusted for inflation ("real"). */
export async function getDollars(): Promise<Dollars> {
  return (await cookies()).get("dollars")?.value === "real" ? "real" : "nominal";
}

/** Southborough's schools a family can follow (the ids of school_fives), in grade order. */
export const FOLLOWABLE_SCHOOLS = ["finn", "woodward", "neary", "trottier", "algonquin"] as const;

/** The schools this reader picked on /schools ("My schools", cookie `myschools`, comma-separated ids). No account. */
export async function getMySchools(): Promise<string[]> {
  const raw = (await cookies()).get("myschools")?.value ?? "";
  const ids = decodeURIComponent(raw).split(",").map((s) => s.trim());
  return FOLLOWABLE_SCHOOLS.filter((s) => ids.includes(s));
}

/**
 * The boards this reader follows ("My boards", cookie `myboards`, comma-separated board file slugs). No account.
 * Pages check each slug against the board files; docs/board-mentions-design.md.
 */
export async function getMyBoards(): Promise<string[]> {
  const raw = (await cookies()).get("myboards")?.value ?? "";
  return [...new Set(decodeURIComponent(raw).split(",").map((s) => s.trim()).filter((s) => /^[a-z0-9-]{2,60}$/.test(s)))].slice(0, 20);
}
