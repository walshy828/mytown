import Link from "next/link";
import { dayOfStamp } from "@/lib/dates";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SummaryView } from "@/components/summary";
import { BodyIcon } from "@/components/visual";
import { BoardSeats } from "@/components/board-seats";
import { getMeeting, getMeetingSummary } from "@/lib/data";
import { parseN } from "@/lib/highlight";
import { Icon, StatusPill } from "@/components/visual";
import { ScrollTo } from "@/components/scroll-to";
import { safeFrom } from "@/lib/source";
import { getEditor } from "@/lib/auth";
import { getMeetingCorrections, type Correction } from "@/lib/corrections";
import { CorrectSource, UndoCorrection } from "@/components/corrections";
import { SectionNav } from "@/components/section-nav";
import { ConnectionsGrid, Elsewhere } from "@/components/connections";
import { byBoard, getTopicActivity, shiftDay } from "@/lib/activity";
import { Section } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { getView } from "@/lib/view";
import { AgendaItems, BoardNeighbors, OpenItems, PrepGlance, RawAgenda, StageRail, TopicsBackground } from "@/components/meeting-prep";
import {
  agendaLines, getAliases, getBoardNeighbors, getBoardOpenItems, getMeetingPreview, getMeetingTopics, meetingStage, STAGE,
} from "@/lib/meeting-page";

export default function MeetingPage({ params, searchParams }: PageProps<"/meetings/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Meeting params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const LINE_RE = /^\[(\d+):(\d{2}):(\d{2})\]\s?(.*)$/;
// "Speaker 2: ..." or "Kathryn Cook: ..." at the start of an enhanced (Whisper) transcript line
const SPEAKER_RE = /^(Speaker \d+|[A-Z][\w.'’-]*(?: [A-Z][\w.'’-]*){0,3}): (.*)$/;
type SpeakerStat = { label: string; name: string | null; seconds: number | null; turns: number | null };

async function Meeting({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const research = (await getView()) === "research";
  const id = Number((await params).id);
  const sp = await searchParams;
  const n = parseN(sp.n);
  const itemNo = Number(Array.isArray(sp.item) ? sp.item[0] : sp.item);
  const focus = n != null && Number.isInteger(itemNo) && itemNo >= 0 ? { item: itemNo, n } : null;
  const from = safeFrom(sp.from);
  if (!Number.isInteger(id)) notFound();
  const [m, ai, editor, pv] = await Promise.all([getMeeting(id), getMeetingSummary(id), getEditor(), getMeetingPreview(id)]);
  if (!m) notFound();
  const editing = !!editor && sp.edit === "1";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const { stage, steps } = meetingStage(m, !!ai, today);
  const before = STAGE[stage].before;
  const preview = pv?.preview ?? null;
  const topicIds = [...(preview?.items.map((i) => i.topic_id) ?? []), ...(ai?.summary.items.filter((i) => !i.editor_removed).map((i) => i.topic_id) ?? [])];
  const [corrections, topics, aliases, near, open] = await Promise.all([
    editor ? getMeetingCorrections(id) : Promise.resolve([] as Correction[]),
    getMeetingTopics(id, m.meeting_date, topicIds, m.board),
    getAliases(topicIds),
    getBoardNeighbors(id, m.board, m.meeting_date),
    stage === "planning" ? getBoardOpenItems(m.board, m.meeting_date) : Promise.resolve([]),
  ]);
  // Every board's activity on these topics, 90 days back and three weeks ahead (Elsewhere chips, Connections grid).
  const activity = await getTopicActivity(topics.map((t) => t.topic_id), shiftDay(m.meeting_date, -90), shiftDay(m.meeting_date, 21), id);
  const elsewhereFor = (topicId: string | null | undefined) => {
    const real = topicId ? aliases.get(topicId) ?? topicId : null;
    const groups = real ? byBoard(activity, real, today, m.board) : [];
    return real && groups.length ? <Elsewhere groups={groups} topicId={real} today={today} /> : null;
  };
  const date = new Date(m.meeting_date + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric",
  });
  // YouTube captions that an enhanced (Whisper) transcript replaced are kept in the database but not shown
  const transcripts = m.docs.filter((d) => d.kind === "transcript" && !d.meta?.superseded_by);
  const others = m.docs.filter((d) => d.kind !== "transcript");
  const agendaDoc = m.docs.find((d) => d.kind === "agenda") ?? null;
  const packet = m.docs.find((d) => d.kind === "packet") ?? null;
  const backTo = `from=${encodeURIComponent(`/meetings/${m.id}`)}`;
  const time = preview?.start_time ?? m.zoom?.time ?? null;
  const previewCredit = pv ? !research ? `Written by AI from the agenda${packet ? " and packet" : ""}; may contain errors.` : `Agenda guide written by AI (${pv.source === "agent" ? "Claude" : pv.provider ?? "AI"}${pv.model ? ` · ${pv.model}` : ""}) from the agenda${packet ? " and packet" : ""}, ${new Date(pv.created_at).toLocaleDateString()}. May contain errors; check the documents.` : "";
  // After the meeting: an agenda item links to the summary item on the same topic.
  const summaryFor = ai ? (topicId: string | null) => {
    if (!topicId) return null;
    const real = aliases.get(topicId) ?? topicId;
    const idx = ai.summary.items.findIndex((it) => !it.editor_removed && (aliases.get(it.topic_id) ?? it.topic_id) === real);
    return idx >= 0 ? { idx, title: ai.summary.items[idx].title } : null;
  } : undefined;
  // Each summary item's topic after aliasing, and its page when the topic is one we show (SummaryView groups by it).
  const topicOf = ai ? Object.fromEntries(ai.summary.items.map((it, i) => {
    const real = aliases.get(it.topic_id) ?? it.topic_id;
    const t = topics.find((x) => x.topic_id === real);
    return [i, { id: real, title: t?.title ?? it.topic, href: t ? `/topics/${t.topic_id}` : null }];
  })) : undefined;
  const nav = before
    ? [{ id: "prep", label: "Before you go" }, { id: "agenda", label: "Agenda" }, { id: "topics", label: "Background" }, { id: "connections", label: "Connections" }, { id: "open", label: "Still open" }]
    : [{ id: "summary", label: "Summary" }, { id: "outcomes", label: "Outcomes" }, { id: "happened", label: "What happened" },
       { id: "open-after", label: "Still open" }, { id: "details", label: "Dates and people" },
       { id: "agenda", label: "On the agenda" }, { id: "topics", label: "Background" }, { id: "connections", label: "Connections" },
       { id: "transcript", label: "Transcript" }]
    // Simple has no Connections or Transcript sections, so their nav links would go nowhere.
    .filter((x) => research || !["connections", "transcript"].includes(x.id));

  const zoomBox = m.zoom && m.status !== "canceled" && m.meeting_date >= today ? (
    <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm">
      <h3 className="font-medium text-sky-900">Join by Zoom{m.zoom.time ? ` · ${m.zoom.time}` : ""}</h3>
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
    </div>
  ) : null;

  const agendaBody = preview && preview.items.length > 0
    ? <AgendaItems preview={preview} meetingId={m.id} packetId={packet?.id ?? null} topics={topics} aliases={aliases} credit={previewCredit}
        summaryFor={summaryFor} activity={activity} board={m.board} today={today} />
    : agendaDoc?.body
      ? <RawAgenda lines={agendaLines(agendaDoc.body)} href={`/documents/${agendaDoc.id}?${backTo}`} />
      : null;


  const connections = research && topics.length > 0 && stage !== "canceled" && (
    <Section id="connections" title="Connections">
      <p className="-mt-1 mb-3 text-sm text-stone-600">Which boards are working on the same topics: discussed at a meeting, on an upcoming agenda, or mentioned in their documents.</p>
      <ConnectionsGrid topics={topics} activity={activity} board={m.board} today={today} />
    </Section>
  );

  return (
    <article className="space-y-6">
      <div>
        {from
          ? <Link href={from.href} className="text-sm text-stone-500 hover:underline">← Back to {from.label}</Link>
          : <Link href="/meetings" className="text-sm text-stone-500 hover:underline">← All meetings</Link>}
        <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-semibold"><BodyIcon name={m.board} size={24} />{m.board}</h1>
        <BoardSeats name={m.board} size={18} className="mt-2" />
        <p className="text-stone-600">{date}{time ? ` · ${time}` : ""}</p>
      </div>

      <StageRail stage={stage} steps={steps} />

      <section aria-label="Documents and video" className="flex flex-wrap gap-3 text-sm">
        {others.map((d) => (
          <a key={d.id} href={d.body !== undefined || d.chars ? `/documents/${d.id}?${backTo}` : d.url}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100">
            <Icon name={d.kind === "agenda" ? "ListChecks" : d.kind === "packet" ? "Files" : d.kind === "minutes" ? "NotebookPen" : "FileText"} size={15} className="text-stone-500" />
            {d.kind === "agenda" ? "Agenda" : d.kind === "packet" ? "Packet" : d.kind === "minutes" ? "Minutes" : d.kind}
            {d.meta?.revised ? " (revised)" : ""}
            {research && (d.meta?.text_method === "ocr" || d.meta?.text_method === "mixed") && (
              <span className="ml-1.5 rounded bg-stone-100 px-1 py-0.5 text-xs text-stone-600"
                title="This document was posted as a scan. Its text was read by OCR, so names and numbers may contain errors.">
                scan
              </span>
            )}
          </a>
        ))}
        {m.video_urls.map((v, i) => (
          <a key={v} href={v} className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100">
            <Icon name="Video" size={15} className="text-stone-500" />Video{m.video_urls.length > 1 ? ` ${i + 1}` : ""}
          </a>
        ))}
      </section>

      {stage !== "canceled" && <SectionNav items={nav} />}

      {before ? (
        <>
          <PrepGlance meetingId={m.id} date={m.meeting_date} preview={preview} time={time} packetId={packet?.id ?? null} prev={near.prev} zoom={zoomBox} />

          <Section id="agenda" title="Agenda">
            {agendaBody ?? (
              <p className="text-sm text-stone-600">The agenda isn&apos;t posted yet. It will appear here, with a plain-language guide to each item, once the board posts it.</p>
            )}
          </Section>

          {topics.length > 0 && (
            <Section id="topics" title="Background">
              <p className="-mt-1 mb-3 text-sm text-stone-600">The topics on this agenda: what each is, what happened last time and what comes next.</p>
              <TopicsBackground topics={topics} meetingId={m.id} />
            </Section>
          )}

          {connections}

          {open.length > 0 && (
            <Section id="open" title="Still open from earlier meetings">
              <p className="-mt-1 mb-3 text-sm text-stone-600">Matters this board left with a next step at its recent meetings. Some may come back at this one.</p>
              <OpenItems items={open} />
            </Section>
          )}
        </>
      ) : (
        <>
          {research && m.flags.includes("multiple-videos") && (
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

          {editor && ai && <MeetingEditorBar id={id} editing={editing} corrections={corrections} items={ai.summary.items.map((it) => it.title)} />}

          {ai ? (
            <div id="summary" className="scroll-mt-28">
              <SummaryView
                research={research}
                controls={editing ? Object.fromEntries(ai.summary.items.map((it, i) => [i, it.editor_removed
                  ? <UndoCorrection id={it.editor_removed.id} />
                  : <CorrectSource target={{ meeting_id: id, item_idx: i }} />])) : undefined}
                focus={focus}
                extras={Object.fromEntries(ai.summary.items.map((it, i) => [i, it.editor_removed ? null : elsewhereFor(it.topic_id)]))}
                s={ai.summary}
                topicOf={topicOf}
                videoId={transcripts[0] ? String(transcripts[0].meta?.video_id ?? "") || null : null}
                credit={`AI summary (${ai.source === "claude_desktop" ? "Claude Desktop" : `${ai.provider}${ai.model ? ` · ${ai.model}` : ""}`}), ${new Date(ai.created_at).toLocaleDateString()}. May contain errors; check the documents and video.`}
              />
            </div>
          ) : stage !== "canceled" && (
            <p id="summary" className="scroll-mt-28 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600">
              {transcripts.length ? "The transcript is in; the summary is being written." : "No transcript yet. Captions can take a few days to appear after a livestream; the summary follows."}
            </p>
          )}

          {agendaBody && stage !== "canceled" && (
            <Section id="agenda" title="On the agenda">
              {ai ? (
                <details className="group">
                  <summary className="cursor-pointer text-sm text-stone-600">
                    {preview?.items.length ? `${preview.items.length} agenda items, with the packet pages behind each` : "The agenda as posted"}
                    <span className="text-stone-400"> (show)</span>
                  </summary>
                  <div className="mt-3">{agendaBody}</div>
                </details>
              ) : agendaBody}
            </Section>
          )}

          {topics.length > 0 && stage !== "canceled" && (
            <Section id="topics" title="Background">
              <TopicsBackground topics={topics} meetingId={m.id} />
            </Section>
          )}

          {connections}

          {research && transcripts.map((t) => {
            const vid = String(t.meta?.video_id ?? "");
            return (
              <section key={t.id} id="transcript" className="scroll-mt-28">
                <details>
                  <summary className="cursor-pointer text-lg font-semibold text-[var(--brand)]">Full transcript</summary>
                  {t.meta?.caption_kind === "auto" && (
                    <p className="mb-3 mt-1 text-xs text-stone-500">
                      Automatic captions: names and numbers are often wrong. Click a timestamp to check the video.
                    </p>
                  )}
                  {t.meta?.caption_kind === "whisper" && <WhisperNote meta={t.meta} />}
                  <div className="mt-2 max-h-[70vh] space-y-1 overflow-y-auto rounded-lg border border-stone-200 bg-white p-4 text-sm leading-relaxed">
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
                          <TranscriptText text={mm[4]} labelled={t.meta?.diarized === true} />
                        </p>
                      );
                    })}
                  </div>
                </details>
              </section>
            );
          })}
        </>
      )}

      <BoardNeighbors prev={near.prev} next={near.next} />
      <SimpleFoot research={research} />
    </article>
  );
}

/** For editors: the way into edit mode, and every correction on this meeting with who, why and Undo. */
function MeetingEditorBar({ id, editing, corrections, items }: { id: number; editing: boolean; corrections: Correction[]; items: string[] }) {
  const review = corrections.filter((c) => c.status === "needs_review");
  return (
    <div className="space-y-2 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-600">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/meetings/${id}${editing ? "" : "?edit=1"}`}
          className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-800 hover:bg-stone-50">
          <Icon name="PencilLine" size={14} />{editing ? "Done editing" : "Correct this summary"}
        </Link>
        <span>{editing
          ? "Correct a wrong figure or phrase in an item, or remove an item that is wrong. It applies everywhere this meeting is used."
          : `Only editors see this.${corrections.length ? ` ${corrections.length} correction${corrections.length === 1 ? "" : "s"} on this meeting.` : ""}`}</span>
      </div>
      {review.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5"><StatusPill kind="attention">Needs review</StatusPill>
          {review.length} correction{review.length === 1 ? " no longer fits" : "s no longer fit"} after the AI summarized this meeting again: check below.</p>
      )}
      {editing && corrections.length > 0 && (
        <ul className="space-y-1.5 text-xs">
          {corrections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {c.status === "needs_review" ? <StatusPill kind="attention">Needs review</StatusPill> : <StatusPill kind="done">Applied</StatusPill>}
              <span>Item {(c.item_idx ?? 0) + 1}{items[c.item_idx ?? -1] ? ` (${items[c.item_idx ?? -1]})` : ""}:{" "}
                {c.action === "remove" ? "removed" : <>“{c.wrong}” → “{c.right_text}”</>}. {c.reason} ({c.author}, {dayOfStamp(c.created_at)})</span>
              {c.review_note && <span>{c.review_note}.</span>}
              <UndoCorrection id={c.id} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Speaker label in bold, then what they said. Only for transcripts with speaker labels. */
function TranscriptText({ text, labelled }: { text: string; labelled: boolean }) {
  const sp = labelled ? SPEAKER_RE.exec(text) : null;
  if (!sp) return <span>{text}</span>;
  return <span><span className="font-semibold text-stone-800">{sp[1]}:</span> {sp[2]}</span>;
}

/** Where an enhanced transcript came from, and who spoke for how long (bar + minutes). */
function WhisperNote({ meta }: { meta: Record<string, unknown> }) {
  const speakers = Object.values((meta.speakers ?? {}) as Record<string, SpeakerStat>)
    .filter((s) => (s.seconds ?? 0) >= 30)
    .sort((a, b) => (b.seconds ?? 0) - (a.seconds ?? 0));
  const max = Math.max(1, ...speakers.map((s) => s.seconds ?? 0));
  const unnamed = speakers.some((s) => !s.name);
  return (
    <div className="mb-3 mt-1 space-y-2 text-xs text-stone-500">
      <p>
        Transcribed from the meeting audio{meta.diarized ? ", with speakers told apart automatically" : ""}.
        {unnamed && meta.diarized ? " Speakers without a name have not been identified yet." : ""} Names and numbers
        can still be wrong: click a timestamp to check the video.
      </p>
      {speakers.length > 0 && (
        <div>
          <p className="font-medium text-stone-600">Who spoke, and for how long</p>
          <ul className="mt-1 space-y-0.5">
            {speakers.slice(0, 12).map((s) => (
              <li key={s.label} className="flex items-center gap-2">
                <span className="w-36 shrink-0 truncate text-stone-700">{s.label}</span>
                <span className="h-2 rounded bg-stone-400" style={{ width: `${Math.max(2, ((s.seconds ?? 0) / max) * 160)}px` }} aria-hidden />
                <span className="tabular-nums">{Math.round((s.seconds ?? 0) / 60)} min</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
