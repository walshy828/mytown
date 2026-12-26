import type { IconName } from "./visual";

/**
 * Every admin page, once: the sidebar, the phone menu and quick find all read this list (docs/admin-design.md).
 * Groups follow the job, not the code: what an editor decides, where the data comes from, what is done to it, when it
 * runs. `words` are other names people type for a page.
 */
export type AdminPageId =
  | "overview" | "review" | "topics" | "areas" | "radar" | "pictures" | "transcripts" | "corrections"
  | "sources" | "documents" | "youtube" | "budget"
  | "pipeline" | "behind" | "refresh" | "ai-budget" | "run" | "runs" | "schedule";
export type AdminPage = { id: AdminPageId; href: string; label: string; note: string; icon: IconName; words: string };
export type AdminGroup = { heading: string | null; items: AdminPage[] };

export const ADMIN_NAV: AdminGroup[] = [
  { heading: null, items: [
    { id: "overview", href: "/admin", label: "Overview", note: "What needs you, and what's running", icon: "Inbox", words: "home inbox tasks to do attention" },
  ] },
  { heading: "Editing", items: [
    { id: "review", href: "/admin/topics/review", label: "Review queue", note: "Decide on new topics and merges, one at a time", icon: "ListChecks", words: "proposals new topics approve reject merge suggestions" },
    { id: "topics", href: "/admin/topics", label: "Topics", note: "Ranking, editor's priority, add or change a topic", icon: "MessagesSquare", words: "five rank boost feature hide close add topic score" },
    { id: "areas", href: "/admin/topics/grouping", label: "Topic areas", note: "Which area and parent each topic sits under", icon: "Network", words: "grouping parent budget schools confirm" },
    { id: "radar", href: "/admin/topics/radar", label: "Under the radar", note: "This week's cards, pin or hide one", icon: "Target", words: "blind spots stakes pin hide weekly picks" },
    { id: "pictures", href: "/admin/topics/pictures", label: "Topic pictures", note: "Approve, add or change the pictures on topic pages", icon: "Image", words: "image photo rendering upload caption site plan lead" },
    { id: "transcripts", href: "/admin/transcripts", label: "Transcripts", note: "Name the speakers, import enhanced transcripts", icon: "NotebookPen", words: "speakers voices whisper mac flagged meetings import clean up" },
    { id: "corrections", href: "/admin/corrections", label: "Corrections", note: "Editors' fixes that stopped fitting their source", icon: "PencilLine", words: "fix wrong figure undo" },
  ] },
  { heading: "Sources", items: [
    { id: "sources", href: "/admin/collection", label: "All sources", note: "How each source is doing, files too large to fetch", icon: "Rss", words: "collection agenda center drive adapters too large errors" },
    { id: "documents", href: "/admin/documents", label: "Document catalog", note: "Listing, sorting, downloading and reading files", icon: "Files", words: "ocr download pdf triage titles" },
    { id: "youtube", href: "/admin/youtube", label: "YouTube", note: "The caption queue: what's next, pauses, what got stuck", icon: "MonitorPlay", words: "video captions cooldown queue 429" },
    { id: "budget", href: "/admin/budget", label: "Budget data", note: "State Databank uploads and budget PDFs", icon: "Calculator", words: "databank upload csv money levy free cash" },
  ] },
  { heading: "Processing", items: [
    { id: "pipeline", href: "/admin/pipeline", label: "Pipeline", note: "Every stage, what is waiting, who moves it on", icon: "Milestone", words: "stages summaries cards claude prompt" },
    { id: "behind", href: "/admin/pipeline/behind", label: "What's behind", note: "Pages whose writing is older than the record", icon: "Hourglass", words: "freshness stale out of date dossier story tonight" },
    { id: "refresh", href: "/admin/pipeline/refresh", label: "Refresh plan", note: "Hand-kept pages and when each needs another look", icon: "CalendarClock", words: "master refresh yearly schedule hand-kept yaml money schools golf assets elections due" },
    { id: "ai-budget", href: "/admin/pipeline/budget", label: "AI work and tokens", note: "Tokens waiting and spent, by impact", icon: "Sparkles", words: "ai budget cost usage tier spend" },
  ] },
  { heading: "Runs", items: [
    { id: "run", href: "/admin/run", label: "Start a run", note: "Collect now, chosen dates, or enrichment steps", icon: "Play", words: "run now custom backfill enrichment steps" },
    { id: "runs", href: "/admin/runs", label: "Run history", note: "Every run and what it found", icon: "History", words: "errors log past" },
    { id: "schedule", href: "/admin/schedule", label: "Schedule", note: "When the timed jobs run, pause them, which copy runs them", icon: "CalendarClock", words: "cron nightly pause system of record digest time" },
  ] },
  { heading: "Site", items: [
  ] },
];

export const ADMIN_PAGES = ADMIN_NAV.flatMap((g) => g.items);

/** The page a path belongs to: the longest href it sits under, so /admin/topics/review isn't Topics. */
export function adminPageOf(path: string | null): AdminPage | null {
  if (path === null) return null;
  if (path === "/admin") return ADMIN_PAGES[0];
  return ADMIN_PAGES.filter((p) => p.href !== "/admin" && (path === p.href || path.startsWith(`${p.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0] ?? null;
}
