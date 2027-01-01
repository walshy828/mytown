import "server-only";
import { cache } from "react";
import { getHolds, getNextRun, getRunHistory, getSources, getYouTubeQueue } from "./admin";
import type { AdminPageId } from "./admin-nav";
import { getEditor } from "./auth";
import { currentFiscalYear, DATABANK_REPORTS } from "./budget-sources";
import { getCatalogProgress, getOcrQueue } from "./catalog";
import { getCorrectionsToReview } from "./corrections";
import { getDatabankStatus } from "./data";
import { q, TOWN } from "./db";
import { getBehind } from "./freshness";
import { NIGHTLY_DEFAULT } from "./pipeline";
import { getRefreshPlan, refreshPrompt } from "./refresh-plan";
import { readSchedules, runs, type SavedSchedules, scheduledSteps } from "./schedule-shape";
import { ENRICH_STEPS, explain, fmtWhen } from "./sources";
import { getFlagged, getOutputs } from "./transcripts-admin";
import type { StatusKind } from "./visual";

/**
 * What waits for a person, in one place: the Overview's list, the numbers in the sidebar and "Next" at the end of a
 * review all read these (docs/admin-design.md). `who` says who moves it on: `you` (an editor decides, here),
 * `handoff` (Claude Code or the Mac does it, you start it), `auto` (the worker is on it; nothing to do).
 */
export type Task = {
  id: string; page: AdminPageId; who: "you" | "handoff" | "auto"; tone: StatusKind;
  title: string; why: string; n: number;
  /** Where the button goes; for a queue, straight to its first item. */
  href: string; cta: string;
  /** A step-through queue: finishing another one can lead here. */
  flow?: boolean;
  /** To paste into Claude Code. */
  prompt?: string;
};

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;

/** Decisions and repairs only an editor can make, most pressing first. Cached per request. */
export const getYourTasks = cache(async (): Promise<Task[]> => {
  if (!(await getEditor())) return [];
  const sources = await getSources();
  const [[daily], next, [queue], outputs, corrections, [areas], ocr, databank, [sched], [toCheck], [pictures], [changes]] = await Promise.all([
    getRunHistory(sources, { kind: "daily", limit: 2 }).then((r) => r.filter((x) => x.status !== "running")),
    getNextRun(),
    q<{ n: number; first: number | null }>(
      `SELECT count(*)::int AS n, (SELECT p.id::int FROM topic_proposals p
                 LEFT JOIN LATERAL (SELECT count(*)::int AS n FROM topic_mentions m
                    WHERE m.town_slug=p.town_slug AND m.topic_id=p.topic_id AND m.status='accepted') e ON true
                WHERE p.town_slug=$1 AND p.status='pending'
                ORDER BY p.payload ? 'model' DESC, p.kind = 'merge' DESC, e.n DESC NULLS LAST, p.topic_id LIMIT 1) AS first
         FROM topic_proposals WHERE town_slug=$1 AND status='pending'`, [TOWN]),
    getOutputs(), getCorrectionsToReview(),
    q<{ n: number }>(`SELECT count(*)::int AS n FROM topics WHERE town_slug=$1 AND NOT hidden AND (area_id IS NULL OR grouping_by='proposed')`, [TOWN]),
    getOcrQueue(), getDatabankStatus(),
    q<{ value: SavedSchedules }>(`SELECT value FROM app_settings WHERE town_slug=$1 AND key='schedules'`, [TOWN]),
    q<{ n: number }>(`SELECT count(*)::int AS n FROM doc_catalog WHERE town_slug=$1 AND sort_review AND status='live'`, [TOWN]),
    q<{ n: number }>("SELECT count(*)::int AS n FROM topic_pictures WHERE town_slug=$1 AND status='proposed'", [TOWN]),
    q<{ n: number }>(`SELECT count(*)::int AS n FROM topic_suggestions WHERE town_slug=$1 AND status='pending'`, [TOWN]),
  ]);
  const out: Task[] = [];
  const add = (t: Omit<Task, "who">) => out.push({ who: "you", ...t });

  if (!next.reachable) add({ id: "worker", page: "schedule", tone: "urgent", n: 1, title: "The worker isn't answering",
    why: "Nothing can be saved, collected or run until it does. Check that its container is up.", href: "/admin/schedule", cta: "Check again" });
  if (daily?.error_count) add({ id: "run-errors", page: "runs", tone: "urgent", n: daily.error_count,
    title: `The last daily run had ${many(daily.error_count, "error")}`, why: `Run #${daily.id}, ${fmtWhen(daily.started_at)}. Its page says what failed and what to do.`,
    href: `/admin/runs/${daily.id}`, cta: "See what failed" });
  if (ocr.queued > 0 && !ocr.workers.length) add({ id: "ocr", page: "documents", tone: "urgent", n: 1,
    title: `${many(ocr.queued, "downloaded file")} waiting and nothing is reading them`,
    why: "The OCR service isn't running. Start it with: docker compose up -d ocr", href: "/admin/documents", cta: "Open the catalog" });

  if (queue?.n) add({ id: "review", page: "review", tone: "attention", n: queue.n, flow: true,
    title: `${many(queue.n, "new topic")} to review`, why: "Merge each into a topic, make it a new one, or say it isn't a topic. Deciding opens the next.",
    href: `/admin/topics/review?item=${queue.first}`, cta: "Start reviewing" });
  if (changes?.n) add({ id: "topic-changes", page: "review", tone: "open", n: changes.n,
    title: `${many(changes.n, "suggested change")} to topics`, why: "From the weekly check: items that belong elsewhere, topics to close or reopen, and search terms.",
    href: "/admin/topics/review#changes", cta: "Look at them" });
  const ready = outputs.ok ? outputs.data.outputs.filter((o) => !o.error && o.meeting_id && o.state !== "imported") : [];
  ready.sort((a, b) => String(b.date).localeCompare(String(a.date)));   // the order the review steps through
  if (ready.length) add({ id: "transcripts", page: "transcripts", tone: "attention", n: ready.length, flow: true,
    title: `${many(ready.length, "transcript")} ready to review`, why: "Name the voices beside the video, then import. The next transcript opens after each import.",
    href: `/admin/transcripts/review?file=${encodeURIComponent(ready[0].file)}`, cta: "Name the speakers" });
  if (corrections.length) add({ id: "corrections", page: "corrections", tone: "attention", n: corrections.length, flow: true,
    title: `${many(corrections.length, "correction")} to check again`, why: "The AI rewrote the source since, so the fix no longer fits. Make it again, or drop it.",
    href: "/admin/corrections", cta: "Check them" });
  if (pictures?.n) add({ id: "pictures", page: "pictures", tone: "attention", n: pictures.n, flow: true,
    title: `${many(pictures.n, "picture")} to approve`, why: "Found in the town's documents for a topic. Check the caption, then approve or decline.",
    href: "/admin/topics/pictures", cta: "Look at them" });
  if (areas?.n) add({ id: "areas", page: "areas", tone: "attention", n: areas.n, flow: true,
    title: `${many(areas.n, "topic")} to file under an area`, why: "Each has a suggested area. Confirm it or pick another, one after the other.",
    href: "/admin/topics/grouping?step=1", cta: "Confirm areas" });
  const fy = currentFiscalYear();
  const stale = DATABANK_REPORTS.filter((r) => (databank.get(r.file)?.last_year ?? 0) < fy - 1).length;
  if (stale) add({ id: "databank", page: "budget", tone: "open", n: stale, title: `${many(stale, "state report")} to download and upload`,
    why: "The state's Databank only lets a person download them. Each has its link and an upload button.", href: "/admin/budget", cta: "Upload reports" });
  if (toCheck?.n) add({ id: "sorted", page: "documents", tone: "open", n: toCheck.n, title: `${many(toCheck.n, "sorted title")} to check`,
    why: "The API sorted them and they are already in use. A quick look catches a file it should have kept, or shouldn't have.", href: "/admin/documents#sorting", cta: "Check them" });
  const list = readSchedules(sched?.value), collects = !list || list.some((x) => x.kind === "collect" && runs(x, list));
  if (sched?.value.paused || !collects) add({ id: "paused", page: "schedule", tone: "open", n: 1,
    title: sched?.value.paused ? "Every schedule is paused" : "No collection is scheduled",
    why: "New agendas, minutes and videos only come in when you start a run.", href: "/admin/schedule", cta: "Open the schedule" });
  const unknown = [...new Set((list ?? []).flatMap((x) => (x.kind === "enrich" && x.enabled ? x.steps ?? [] : [])))].filter((id) => !ENRICH_STEPS.some((e) => e.id === id));
  if (unknown.length) add({ id: "unknown-steps", page: "schedule", tone: "attention", n: unknown.length, title: `${many(unknown.length, "scheduled step")} this version can't run`,
    why: `A schedule lists ${unknown.join(", ")}, which is skipped.`, href: "/admin/schedule", cta: "Open the schedule" });
  const steps = list && scheduledSteps(list), missing = steps ? NIGHTLY_DEFAULT.filter((x) => !steps.includes(x)) : [];
  if (missing.length) add({ id: "steps", page: "schedule", tone: "open", n: missing.length, title: `${many(missing.length, "usual step")} not in any schedule`,
    why: `Your schedules leave out ${missing.join(", ")}, so they don't run on their own.`, href: "/admin/schedule", cta: "Tick them" });
  return out;
});

/** Work you hand to Claude Code or the Mac, and what the worker is already dealing with. For the Overview only. */
export async function getOtherTasks(): Promise<Task[]> {
  const [{ holds, tooLarge }, videos, catalog, behind, flagged, outputs, [judge], sources, plan] = await Promise.all([
    getHolds(), getYouTubeQueue(), getCatalogProgress(), getBehind(), getFlagged(), getOutputs(),
    q<{ n: number }>(`SELECT count(*)::int AS n FROM topic_candidates WHERE town_slug=$1 AND status='pending'`, [TOWN]), getSources(), getRefreshPlan(),
  ]);
  const out: Task[] = [];
  const urgent = behind.filter((b) => b.urgent).length;
  if (urgent) out.push({ id: "behind", page: "behind", who: "handoff", tone: "attention", n: urgent, title: `${many(urgent, "page section")} over a week behind`,
    why: "On a Five topic, or a topic with a decision due within a week.", href: "/admin/pipeline/behind?show=urgent", cta: "See which",
    prompt: "Refresh the town data: rewrite what the freshness list marks as over a week behind. Report the token estimate before starting." });
  const due = plan?.entries.filter((e) => e.state === "due") ?? [];
  if (due.length) out.push({ id: "refresh", page: "refresh", who: "handoff", tone: "attention", n: due.length, title: `${many(due.length, "hand-kept page")} due for a refresh`,
    why: `${due.slice(0, 3).map((e) => e.title).join("; ")}${due.length > 3 ? ` and ${due.length - 3} more` : ""}.`, href: "/admin/pipeline/refresh?show=due", cta: "See why", prompt: refreshPrompt(due) });
  if (catalog.untriaged) out.push({ id: "untriaged", page: "documents", who: "handoff", tone: "open", n: catalog.untriaged,
    title: `${many(catalog.untriaged, "document title")} to sort`, why: "The rules couldn't place them. Sort them with the API on the Document catalog page, or hand them to Claude Code.", href: "/admin/documents#sorting", cta: "Sort them",
    prompt: "Sort the untriaged document catalog titles with town-triage (Haiku), spot-check, then import." });
  if (judge?.n) out.push({ id: "judge", page: "pipeline", who: "handoff", tone: "open", n: judge.n, title: `${many(judge.n, "matched passage")} to judge`,
    why: "Search terms found them; judging decides which become evidence.", href: "/admin/topics?show=judge", cta: "See the topics",
    prompt: "Refresh the town data: judge the pending topic passages." });
  const done = new Set(outputs.ok ? outputs.data.outputs.map((o) => o.meeting_id) : []);
  const mac = flagged.filter((f) => !done.has(f.meeting_id)).length;
  if (mac) out.push({ id: "mac", page: "transcripts", who: "handoff", tone: "open", n: mac, title: `${many(mac, "flagged meeting")} to transcribe on the Mac`,
    why: "The Transcripts page has the command to run.", href: "/admin/transcripts?show=waiting", cta: "Get the command" });

  for (const h of holds) out.push(h.kind === "youtube_cooldown"
    ? { id: "yt-pause", page: "youtube", who: "auto", tone: "quiet", n: 1, title: `YouTube is paused until ${fmtWhen(h.until)}`, why: explain("429")?.todo ?? h.reason, href: "/admin/youtube", cta: "See the queue" }
    : { id: `hold-${h.source_id}`, page: "sources", who: "auto", tone: "quiet", n: 1, title: `${sources.find((s) => s.id === h.source_id)?.label ?? h.source_id} is paused until ${fmtWhen(h.until)}`, why: h.reason,
        href: "/admin/collection", cta: "See sources" });
  if (videos) out.push({ id: "yt-queue", page: "youtube", who: "auto", tone: "quiet", n: videos, title: `${many(videos, "video")} waiting for captions`,
    why: "The worker takes a few every 20 minutes, the most important boards first.", href: "/admin/youtube", cta: "See the queue" });
  if (tooLarge.length) out.push({ id: "too-large", page: "sources", who: "auto", tone: "quiet", n: tooLarge.length,
    title: `${many(tooLarge.length, "file")} skipped as too large`, why: "They stay skipped until the size limit is raised in the town's settings file.", href: "/admin/collection#too-large", cta: "See the files" });
  return out;
}

/** The numbers beside the sidebar entries: only what waits for you. Overview carries the number of tasks. */
export async function getNavCounts(): Promise<Partial<Record<AdminPageId, number>>> {
  try {
    const tasks = await getYourTasks();
    const out: Partial<Record<AdminPageId, number>> = {};
    for (const t of tasks) out[t.page] = (out[t.page] ?? 0) + t.n;
    if (tasks.length) out.overview = tasks.length;
    return out;
  } catch {
    return {};   // the menu must work even when a count can't be read
  }
}
