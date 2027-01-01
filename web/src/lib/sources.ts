/** Source groups, run kinds and plain-language explanations for the admin pages (safe for client components). */

export type SourceGroup = "meetings" | "documents" | "money" | "data" | "news";

export type SourceInfo = {
  id: string; type: string; enabled: boolean; label: string; group: SourceGroup;
  lookback: number | null; lookahead: number | null;
};

export const GROUPS: { key: SourceGroup; label: string; note: string }[] = [
  { key: "meetings", label: "Meetings", note: "Agendas, packets, minutes and videos. The date range decides which meetings are checked." },
  { key: "documents", label: "Town documents and pages", note: "Pages and the document catalog. Each check looks at the whole page or list, whatever the dates." },
  { key: "money", label: "Budget and finance", note: "Budget books and state finance data. Whole documents, whatever the dates." },
  { key: "data", label: "Town data", note: "Census, school and housing figures, by year. Whatever the dates." },
  { key: "news", label: "News", note: "Recent headlines from the feed." },
];

const TYPE_GROUP: Record<string, SourceGroup> = {
  civicplus_agendacenter: "meetings", youtube_channel: "meetings", drive_meeting_folders: "meetings", zoom_meetings: "meetings",
  page_watch: "documents", pdf_watch: "documents", civicplus_documents: "documents",
  budget_documents: "money", school_budget_books: "money", ma_databank_import: "money",
  dese_profiles: "data", census: "data", census_permits: "data", shi_import: "data",
  rss: "news",
};

export const groupOf = (type: string): SourceGroup => TYPE_GROUP[type] ?? "documents";

/** Source types that keep to the run's dates (the others check everything each time). */
export const DATED_TYPES = new Set(["civicplus_agendacenter", "youtube_channel", "drive_meeting_folders"]);
/** Sources that read files someone uploads to the worker's inbox, rather than the web. */
export const INBOX_TYPES = new Set(["ma_databank_import", "shi_import"]);

export type RunKind = "daily" | "manual" | "custom" | "catalog" | "import" | "enrich";

export const KINDS: { key: RunKind; label: string; note: string }[] = [
  { key: "daily", label: "Daily", note: "The scheduled run every morning" },
  { key: "manual", label: "Run now", note: "Started from the admin page or command line with the daily settings" },
  { key: "custom", label: "Custom", note: "Chosen dates and sources (includes older 180-day backfills)" },
  { key: "catalog", label: "Catalog", note: "Document catalog runs on their own" },
  { key: "import", label: "Import", note: "Uploaded Databank or housing files" },
  { key: "enrich", label: "Enrichment", note: "AI summaries, topic matching and the daily topic ranking (after each daily run, or started by hand)" },
];

/** The steps of an enrichment run (worker/towndigest/enrich.py), shown where a collection run shows sources. */
/** Every enrichment step the worker knows (worker/towndigest/enrich.py STEPS), in the order it runs them. Keep in step. */
export const ENRICH_STEPS: { id: string; label: string; note: string; nightly: boolean; ai: boolean }[] = [
  { id: "sort-titles", label: "Sort titles", note: "Sort new document titles the rules can't place: read, search only or leave out. The ones worth a second look wait on the Document catalog page", nightly: false, ai: true },
  { id: "download", label: "Download kept files", note: "Fetch the kept files that wait (up to 25), as a catalog run of its own; the OCR service then reads them (no AI)", nightly: false, ai: false },
  { id: "roles", label: "Speaker roles", note: "Work out each speaker's role in enhanced transcripts from rosters and minutes (no AI; runs first because summaries read it)", nightly: true, ai: false },
  { id: "summaries", label: "Meeting summaries", note: "Summarize meetings whose agenda, minutes or transcript changed", nightly: true, ai: true },
  { id: "headlines", label: "Meeting headlines", note: "Write a short newspaper headline for summarized meetings that have none, from the stored summary", nightly: true, ai: true },
  { id: "previews", label: "Meeting previews", note: "Read the agenda and packet of meetings in the next two weeks, item by item, for the meeting page's prep view", nightly: true, ai: true },
  { id: "agenda-links", label: "Agenda links", note: "Link newly posted agendas to topics by their wording and search terms, so topic pages show what's coming up before any preview is written (no AI)", nightly: true, ai: false },
  { id: "links", label: "Links by rule", note: "Find which board sends what to which, and the addresses, warrant articles and case numbers that tie meetings together (no AI)", nightly: true, ai: false },
  { id: "projects", label: "Development projects", note: "Find addresses and permits in Planning, ZBA and ConCom records and queue new project topics (no AI)", nightly: true, ai: false },
  { id: "related", label: "Possibly related", note: "Compare the wording of recent meeting items with every topic, for \"Possibly related\" on topic pages and as hints for the filing check (no AI)", nightly: true, ai: false },
  { id: "filing", label: "Filing check", note: "Read new items in broad and routine topics, and ones whose wording points elsewhere, and suggest where they belong; draft missing search terms; suggest topics to close or reopen. Meant for once a week; you decide each one in the Review queue", nightly: false, ai: true },
  { id: "match", label: "Topic matching", note: "Index new documents and match them against every topic's search terms (no AI). Run this after adding search terms to a topic", nightly: true, ai: false },
  { id: "judge", label: "Judge matches", note: "Decide whether matched passages are really about their topic (up to 300 passages a run)", nightly: false, ai: true },
  { id: "rank", label: "Topic ranking", note: "Save today's scores and note topics new to the Five (no AI)", nightly: true, ai: false },
  { id: "radar", label: "Under the radar picks", note: "Choose this week's high-stakes, low-attention cards for Home (no AI)", nightly: true, ai: false },
  { id: "school-five", label: "Each school's Five", note: "Rebuild this week's Five for every school from the newsletters (no AI)", nightly: true, ai: false },
  { id: "budget", label: "AI work budget", note: "Count what every AI pass has waiting and its token cost (no AI, about half a minute)", nightly: true, ai: false },
  { id: "freshness", label: "What's behind", note: "List AI-written sections that are behind the record and alert when a Five topic's page is a week behind; also works out which hand-kept pages are due (no AI)", nightly: true, ai: false },
];

/** Why a run nobody scheduled or pressed a button for happened (worker/towndigest/api.py starts these after an import). */
export const causeText = (startedBy?: string) => (startedBy === "transcribe" ? "After transcript import" : null);

export const kindLabel = (k: RunKind) => KINDS.find((x) => x.key === k)?.label ?? k;

const sqlList = (ids: string[]) => (ids.length ? `ARRAY[${ids.map((i) => `'${i.replace(/'/g, "''")}'`).join(",")}]::text[]` : `ARRAY[]::text[]`);

/** SQL expression giving a runs row its kind. Source ids come from the town config, not from users. */
export function runKindSql(sources: SourceInfo[]): string {
  const catalog = sources.filter((s) => s.type === "civicplus_documents").map((s) => s.id);
  const inbox = sources.filter((s) => INBOX_TYPES.has(s.type)).map((s) => s.id);
  return `(CASE WHEN trigger = 'enrich' THEN 'enrich'
                WHEN trigger = 'schedule' THEN 'daily'
                WHEN trigger IN ('custom', 'backfill') THEN 'custom'
                WHEN cardinality(sources) > 0 AND sources <@ ${sqlList(catalog)} THEN 'catalog'
                WHEN cardinality(sources) > 0 AND sources <@ ${sqlList(inbox)} THEN 'import'
                ELSE 'manual' END)`;
}

/** A plain-language reading of a run error or notice, with what to do about it. */
export function explain(message: string): { what: string; todo?: string } | null {
  let m = message.match(/too large: (\d+) bytes > (\d+)/);
  if (m) {
    const mb = (n: string) => `${Math.round(Number(n) / 1024 / 1024)} MB`;
    return { what: `The file is ${mb(m[1])}, over the ${mb(m[2])} download limit.`,
             todo: "Newer runs note this once and stop asking. To read it, raise max_pdf_mb for the source in the town config." };
  }
  if (/Skipped .*over the \d+ MB limit/.test(message)) {
    return { what: "Too large to download at the current limit.", todo: "Raise max_pdf_mb for the source in the town config to read it; the next run will try again." };
  }
  if (/429|rate-limit/i.test(message)) {
    return { what: "YouTube is limiting how fast this network can ask for captions.",
             todo: "Nothing to do. All YouTube sources wait out a pause (2 hours, longer if it happens again), then start with one video and speed up. Admin → YouTube shows the queue." };
  }
  if (/refusing connections|Paused until/.test(message)) {
    return { what: "The town site dropped our connections, which usually means a short firewall block.",
             todo: "Nothing to do. The source pauses for 12 hours so retries don't make the block last longer." };
  }
  if (/interrupted: the worker restarted/.test(message)) {
    return { what: "The worker restarted (a rebuild or a crash) while this run was going.", todo: "Start the run again; finished sources keep what they collected." };
  }
  if (/HTTP 404/.test(message)) return { what: "The town took the page or file down.", todo: "Usually nothing to do." };
  if (/no_files|no files/.test(message)) return { what: "No uploaded file was waiting." };
  return null;
}

export function fmtDuration(fromIso: string, toIso?: string | null): string {
  const s = Math.max(0, ((toIso ? new Date(toIso).getTime() : Date.now()) - new Date(fromIso).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  const h = Math.floor(s / 3600);
  return `${h} h ${Math.round((s - h * 3600) / 60)} min`;
}

export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return `${Math.round(s)} seconds ago`;
  if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
  if (s < 172800) return `${Math.round(s / 3600)} hours ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const fmtDay = (ymd: string) =>
  new Date(ymd + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export const STATUS_STYLE: Record<string, string> = {
  ok: "bg-green-100 text-green-900", partial: "bg-amber-100 text-amber-900", failed: "bg-red-100 text-red-900",
  running: "bg-sky-100 text-sky-900", stopped: "bg-stone-200 text-stone-800", notice: "bg-amber-50 text-amber-900",
  error: "bg-red-100 text-red-900", paused: "bg-stone-200 text-stone-800", waiting: "bg-stone-100 text-stone-500",
  skipped: "bg-stone-100 text-stone-500",
};

/** "10 days through the next 14", from the Agenda Center settings the daily run uses. */
export function dailyWindow(sources: { type: string; lookback: number | null; lookahead: number | null }[]) {
  const a = sources.find((s) => s.type === "civicplus_agendacenter");
  return `${a?.lookback ?? 10} days through the next ${a?.lookahead ?? 14}`;
}
