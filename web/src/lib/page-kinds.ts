import type { IconName } from "@/lib/visual";

/** What kind of page a search result is (shared by the server search and the suggestion list in the browser). */
export type PageKind = "page" | "school" | "board" | "department" | "explainer";
export type Suggestion = { kind: PageKind | "topic"; href: string; title: string; icon: IconName };

export const PAGE_KIND: Record<PageKind | "topic", string> = {
  page: "Page", school: "School", board: "Board", department: "Department", explainer: "Explainer", topic: "Topic",
};
