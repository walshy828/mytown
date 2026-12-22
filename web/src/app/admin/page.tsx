import Link from "next/link";
import { Suspense } from "react";
import { getHolds, getLiveRuns, getNextRun, getRunHistory, getSources, getYouTubeQueue, type RunSummary } from "@/lib/admin";
import { currentFiscalYear, DATABANK_REPORTS } from "@/lib/budget-sources";
import { getCatalogProgress, getOcrQueue } from "@/lib/catalog";
import { getDatabankStatus } from "@/lib/data";
import { dailyWindow, explain, fmtAgo, fmtWhen, kindLabel } from "@/lib/sources";
import { RunNowButton } from "./run-controls";
import { LiveRuns, RunTable, StatusBadge, labelFor } from "./run-views";
import { getCorrectionsToReview } from "@/lib/corrections";

export const metadata = { title: "Overview" };

const Loading = () => <p className="text-sm text-stone-400">Loading…</p>;

export default function AdminOverview() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}

type Attention = { tone: "red" | "amber" | "stone"; title: string; body?: React.ReactNode; href?: string; link?: string };

async function Overview() {
  const sources = await getSources();
  const [live, recent, nextRun, { holds, tooLarge }, catalog, ocr, databank, queued] = await Promise.all([
    getLiveRuns(sources), getRunHistory(sources, { limit: 8 }), getNextRun(), getHolds(), getCatalogProgress(), getOcrQueue(),
    getDatabankStatus(), getYouTubeQueue(),
  ]);
  const lastDaily = recent.find((r) => r.kind === "daily" && r.status !== "running")
    ?? (await getRunHistory(sources, { kind: "daily", limit: 1 }))[0];
  const collecting = live.some((r) => r.kind !== "catalog");

  // What needs a person, most urgent first.
  const items: Attention[] = [];
  if (lastDaily && lastDaily.error_count) {
    items.push({ tone: "red", title: `The last daily run (#${lastDaily.id}) had ${lastDaily.error_count} error${lastDaily.error_count > 1 ? "s" : ""}`,
                 href: `/admin/runs/${lastDaily.id}`, link: "See what failed" });
  }
  for (const h of holds) {
    items.push(h.kind === "youtube_cooldown"
      ? { tone: "amber", title: `YouTube is cooling down until ${fmtWhen(h.until)}`, body: explain("429")?.todo, href: "/admin/youtube", link: "See the queue" }
      : { tone: "amber", title: `${labelFor(sources, h.source_id)} is paused until ${fmtWhen(h.until)}`, body: h.reason });
  }
  if (queued > 0) {
    items.push({ tone: "stone", title: `${queued.toLocaleString()} YouTube video${queued > 1 ? "s" : ""} waiting to be fetched`,
                 body: "The worker takes a few every 20 minutes, the most important boards first. Nothing to do.",
                 href: "/admin/youtube", link: "See the queue" });
  }
  if (tooLarge.length) {
    items.push({ tone: "amber", title: `${tooLarge.length} file${tooLarge.length > 1 ? "s are" : " is"} too large to download`,
                 body: "Skipped until the size limit is raised. They are not retried every run.", href: "/admin/collection#too-large", link: "See the files" });
  }
  if (ocr.queued > 0 && ocr.workers.length === 0) {
    items.push({ tone: "amber", title: `${ocr.queued.toLocaleString()} downloaded files are waiting and no OCR worker is running`,
                 body: <>Start one with <code>docker compose up -d ocr</code>.</>, href: "/admin/documents", link: "Document catalog" });
  }
  const fy = currentFiscalYear();
  const stale = DATABANK_REPORTS.filter((r) => (databank.get(r.file)?.last_year ?? 0) < fy - 1).length;
  if (stale) {
    items.push({ tone: "stone", title: `${stale} of ${DATABANK_REPORTS.length} state Databank reports need an upload`,
                 body: "The state's site only lets a person download them.", href: "/admin/budget", link: "Upload" });
  }
  for (const c of await getCorrectionsToReview()) {
    items.push({ tone: "amber", title: `An editor's correction no longer fits ${c.meeting_id ? `meeting ${c.meeting_id}` : `document ${c.document_id}, page ${c.page}`}`,
                 body: `${c.review_note ?? "The AI rewrote the source."} Check it, then make it again or undo it.`,
                 href: c.meeting_id ? `/meetings/${c.meeting_id}?edit=1` : `/documents/${c.document_id}?page=${c.page}&edit=1`, link: "Review" });
  }
  if (catalog.untriaged) {
    items.push({ tone: "stone", title: `${catalog.untriaged.toLocaleString()} document titles are waiting to be sorted`,
                 body: "Sorted by Haiku triage agents (see CLAUDE.md, Document catalog triage).", href: "/documents?type=untriaged", link: "See them" });
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">{live.length ? "Running now" : "Nothing running"}</h2>
            <p className="text-sm text-stone-600">
              {nextRun.next ? <>Next daily run: <strong>{fmtWhen(nextRun.next)}</strong> (<Link href="/admin/schedule" className="underline">schedule</Link>). </>
                : nextRun.reachable ? <>No daily run is scheduled on this instance (<Link href="/admin/schedule" className="underline">schedule</Link>). </>
                : "The worker isn't answering, so the next run time is unknown. "}
              The daily run checks every source; meetings from the last {dailyWindow(sources)} days.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <RunNowButton busy={collecting} />
            <Link href="/admin/collection#enrichment" className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium hover:bg-stone-50">Run enrichment…</Link>
          </div>
        </div>
        <LiveRuns runs={live} sources={sources} />
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Card title="Last daily run" href={lastDaily ? `/admin/runs/${lastDaily.id}` : undefined}>
          {lastDaily ? <LastRun run={lastDaily} /> : <p className="text-sm text-stone-500">None yet.</p>}
        </Card>
        <Card title="Document catalog" href="/admin/documents">
          <p className="text-sm">{catalog.listed.toLocaleString()} files listed · {catalog.keep.toLocaleString()} worth reading</p>
          <p className="mt-1 text-xs text-stone-500">
            {(catalog.read + catalog.linked).toLocaleString()} read, {catalog.queued.toLocaleString()} in the OCR queue,{" "}
            {catalog.to_read.toLocaleString()} waiting to download · {ocr.workers.length} OCR worker{ocr.workers.length === 1 ? "" : "s"}
          </p>
        </Card>
        <Card title="Budget data" href="/admin/budget">
          <p className="text-sm">{DATABANK_REPORTS.length - stale} of {DATABANK_REPORTS.length} Databank reports current</p>
          <p className="mt-1 text-xs text-stone-500">Town budget PDFs are read on every daily run.</p>
        </Card>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Needs attention</h2>
        {items.length === 0 ? (
          <p className="mt-2 text-sm text-green-800">Nothing. The last daily run went cleanly and nothing is on hold.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {items.map((a, i) => (
              <li key={i} className={`rounded-lg border p-3 text-sm ${a.tone === "red" ? "border-red-200 bg-red-50"
                : a.tone === "amber" ? "border-amber-200 bg-amber-50" : "border-stone-200 bg-white"}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="font-medium">{a.title}</strong>
                  {a.href && <Link href={a.href} className="text-[var(--brand)] hover:underline">{a.link ?? "Open"} →</Link>}
                </div>
                {a.body && <p className="mt-0.5 text-stone-600">{a.body}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Recent runs</h2>
          <Link href="/admin/runs" className="text-sm text-[var(--brand)] hover:underline">All runs →</Link>
        </div>
        <div className="mt-2"><RunTable runs={recent} sources={sources} /></div>
      </section>
    </div>
  );
}

function Card({ title, href, children }: { title: string; href?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-stone-500">{title}</h3>
        {href && <Link href={href} className="text-xs text-[var(--brand)] hover:underline">Open →</Link>}
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function LastRun({ run }: { run: RunSummary }) {
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={run.status} /> {fmtAgo(run.started_at)} · {run.new_items} new or changed
      </p>
      <p className="mt-1 text-xs text-stone-500">
        {kindLabel(run.kind)} run #{run.id}
        {run.error_count ? <span className="text-red-700"> · {run.error_count} errors</span> : null}
        {run.notice_count ? <span className="text-amber-700"> · {run.notice_count} notices</span> : null}
      </p>
    </>
  );
}
