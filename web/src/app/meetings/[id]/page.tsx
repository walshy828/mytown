import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SummaryView } from "@/components/summary";
import { BodyIcon } from "@/components/visual";
import { getMeeting, getMeetingSummary } from "@/lib/data";
import { parseN } from "@/lib/highlight";
import { Icon } from "@/components/visual";
import { ScrollTo } from "@/components/scroll-to";
import { safeFrom } from "@/lib/source";

export default function MeetingPage({ params, searchParams }: PageProps<"/meetings/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Meeting params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const LINE_RE = /^\[(\d+):(\d{2}):(\d{2})\]\s?(.*)$/;

async function Meeting({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const n = parseN(sp.n);
  const itemNo = Number(Array.isArray(sp.item) ? sp.item[0] : sp.item);
  const focus = n != null && Number.isInteger(itemNo) && itemNo >= 0 ? { item: itemNo, n } : null;
  const from = safeFrom(sp.from);
  if (!Number.isInteger(id)) notFound();
  const [m, ai] = await Promise.all([getMeeting(id), getMeetingSummary(id)]);
  if (!m) notFound();
  const date = new Date(m.meeting_date + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric",
  });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const transcripts = m.docs.filter((d) => d.kind === "transcript");
  const others = m.docs.filter((d) => d.kind !== "transcript");

  return (
    <article className="space-y-6">
      <div>
        {from
          ? <Link href={from.href} className="text-sm text-stone-500 hover:underline">← Back to {from.label}</Link>
          : <Link href="/" className="text-sm text-stone-500 hover:underline">← Overview</Link>}
        <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-semibold"><BodyIcon name={m.board} size={24} />{m.board}</h1>
        <p className="text-stone-600">{date}{m.status === "canceled" && " · canceled"}</p>
      </div>

      <section className="flex flex-wrap gap-3 text-sm">
        {others.map((d) => (
          <a key={d.id} href={d.url} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100">
            {d.kind === "agenda" ? "Agenda" : d.kind === "packet" ? "Packet" : d.kind === "minutes" ? "Minutes" : d.kind}
            {d.meta?.revised ? " (revised)" : ""}
            {(d.meta?.text_method === "ocr" || d.meta?.text_method === "mixed") && (
              <span className="ml-1.5 rounded bg-stone-100 px-1 py-0.5 text-xs text-stone-600"
                title="This document was posted as a scan. Its text was read by OCR, so names and numbers may contain errors.">
                scan
              </span>
            )}
          </a>
        ))}
        {m.video_urls.map((v, i) => (
          <a key={v} href={v} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100">
            Video{m.video_urls.length > 1 ? ` ${i + 1}` : ""}
          </a>
        ))}
      </section>

      {m.zoom && m.status !== "canceled" && m.meeting_date >= today && (
        <section className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm">
          <h2 className="font-medium text-sky-900">Join by Zoom{m.zoom.time ? ` · ${m.zoom.time}` : ""}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-stone-700">
            {m.zoom.url && (
              <a href={m.zoom.url} className="rounded-md bg-sky-700 px-3 py-1.5 font-medium text-white hover:bg-sky-800">
                Open Zoom link
              </a>
            )}
            {m.zoom.webinar_id && <span>Webinar ID <strong className="font-mono">{m.zoom.webinar_id}</strong></span>}
            {m.zoom.passcode && <span>Passcode <strong className="font-mono">{m.zoom.passcode}</strong></span>}
          </div>
          <p className="mt-2 text-xs text-stone-500">
            From the town&apos;s <a className="underline" href="https://www.southboroughma.gov/674/Virtual-Meetings">Virtual Meetings</a> page.
            By phone: 312-626-6799, then the ID and passcode (audience only). Public comment is not offered at every meeting.
          </p>
        </section>
      )}

      {m.flags.includes("multiple-videos") && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This meeting was uploaded more than once; both transcripts are shown.
        </p>
      )}

      {focus && ai && <ScrollTo id={`item-${focus.item}`} />}
      {focus && ai && (
        <p className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-stone-800">
          <Icon name="SearchCheck" size={15} />The figure you came to check is marked in the highlighted item below.
        </p>
      )}

      {ai ? (
        <SummaryView
          focus={focus}
          s={ai.summary}
          videoId={transcripts[0] ? String(transcripts[0].meta?.video_id ?? "") || null : null}
          credit={`AI summary (${ai.source === "claude_desktop" ? "Claude Desktop" : `${ai.provider}${ai.model ? ` · ${ai.model}` : ""}`}), ${new Date(ai.created_at).toLocaleDateString()}. May contain errors; check the documents and video.`}
        />
      ) : (
        transcripts.length > 0 && <p className="text-sm text-stone-500">No AI summary yet.</p>
      )}

      {transcripts.length === 0 && (
        <p className="text-sm text-stone-500">No transcript yet. Captions can take a few days to appear after a livestream.</p>
      )}

      {transcripts.map((t) => {
        const vid = String(t.meta?.video_id ?? "");
        return (
          <section key={t.id}>
            <h2 className="mb-1 text-lg font-semibold text-[var(--brand)]">Full transcript</h2>
            {t.meta?.caption_kind === "auto" && (
              <p className="mb-3 text-xs text-stone-500">
                Automatic captions: names and numbers are often wrong. Click a timestamp to check the video.
              </p>
            )}
            <div className="max-h-[70vh] space-y-1 overflow-y-auto rounded-lg border border-stone-200 bg-white p-4 text-sm leading-relaxed">
              {(t.body ?? "").split("\n").map((line, i) => {
                const mm = LINE_RE.exec(line);
                if (!mm) return <p key={i}>{line}</p>;
                const secs = Number(mm[1]) * 3600 + Number(mm[2]) * 60 + Number(mm[3]);
                return (
                  <p key={i} className="flex gap-3">
                    <a href={`https://www.youtube.com/watch?v=${vid}&t=${secs}s`}
                      className="shrink-0 font-mono text-xs leading-6 text-[var(--brand)] hover:underline">
                      {mm[1]}:{mm[2]}:{mm[3]}
                    </a>
                    <span>{mm[4]}</span>
                  </p>
                );
              })}
            </div>
          </section>
        );
      })}
    </article>
  );
}
