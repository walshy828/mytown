import "server-only";
import { cookies } from "next/headers";

/** Two ways to read the same page: Simple (plain language, the so-what) and Research (scores, sources, every detail). */
export type View = "simple" | "research";

/** The reader's chosen level of detail (request-time; render inside <Suspense>). "deep" is the old name for research. */
export async function getView(): Promise<View> {
  const v = (await cookies()).get("view")?.value;
  return v === "research" || v === "deep" ? "research" : "simple";
}

export type Dollars = "nominal" | "real";

/** Whether dollar charts are shown as reported ("nominal") or adjusted for inflation ("real"). */
export async function getDollars(): Promise<Dollars> {
  return (await cookies()).get("dollars")?.value === "real" ? "real" : "nominal";
}
