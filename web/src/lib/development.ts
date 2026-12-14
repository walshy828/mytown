import { getTopicScores, type TopicScore } from "@/lib/priority";

/**
 * Development projects: topics in the Development area whose title names a street address
 * ("0 Southville Road (60 apartments, MBTA Communities)"). They come from the project sweep
 * (worker/towndigest/projects.py) or were made by hand. Design: docs/blind-spots-design.md.
 */
const ADDRESS = /\b\d{1,4}[A-Z]?(-\d{1,4})?\s+(?:[A-Z][a-z]+\.?\s+){1,3}(?:Road|Rd|Street|St|Drive|Dr|Avenue|Ave|Lane|Ln|Way|Court|Ct|Circle|Place|Highway|Terrace|Turnpike)\b/;

export const isProject = (t: Pick<TopicScore, "title" | "area_id" | "also_area_ids">) =>
  ADDRESS.test(t.title) && (t.area_id === "development" || t.also_area_ids.includes("development"));

/** The size the topic's own key numbers give (apartments, units, homes, square feet), if any. */
export function projectSize(t: Pick<TopicScore, "data">): string | null {
  const k = (t.data.key_numbers ?? []).find((n) => /apartments?|units?|homes|townhouses?|lots|square f/i.test(n.label));
  if (!k || typeof k.value !== "number") return null;
  const what = /square f/i.test(k.label) ? "sq ft" : /lots?/i.test(k.label) ? "lots"
    : /townhouse/i.test(k.label) ? "townhouses" : /apartment/i.test(k.label) ? "apartments" : "homes";
  return `${k.value.toLocaleString()} ${what}`;
}

/** How much attention it has had: meetings, the boards, and whether the Select Board has taken it up or is about to. */
export function attention(t: Pick<TopicScore, "meetings" | "bodies" | "data">) {
  const sb = t.bodies.find((b) => b.name === "Select Board")?.n ?? 0;
  const nd = t.data.next_deadline;
  const sbNext = nd?.body === "Select Board" && nd.date && nd.date >= new Date().toISOString().slice(0, 10) ? nd.date : null;
  return { meetings: t.meetings, boards: t.bodies.map((b) => b.name), selectBoard: sb, selectBoardNext: sbNext };
}

export async function getProjects() {
  const all = (await getTopicScores()).filter((t) => t.status !== "closed");
  const projects = all.filter(isProject);
  const today = new Date().toISOString().slice(0, 10);
  const next = (t: TopicScore) => {
    const d = t.data.next_deadline?.date;
    return d && d >= today ? d : null;
  };
  // upcoming decisions first (soonest first), then the rest by latest activity
  projects.sort((a, b) => {
    const na = next(a), nb = next(b);
    if (na && nb) return na.localeCompare(nb);
    if (na || nb) return na ? -1 : 1;
    return (b.last_date ?? "").localeCompare(a.last_date ?? "");
  });
  const related = all.filter((t) => !isProject(t) && (t.area_id === "development" || t.also_area_ids.includes("development")));
  return { projects, related, upcoming: projects.filter((t) => next(t)).length };
}
