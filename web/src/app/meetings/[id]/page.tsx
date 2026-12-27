import Link from "next/link";
import { dayOfStamp } from "@/lib/dates";
import { notFound } from "next/navigation";
import { dbId } from "@/lib/db";
import { Suspense } from "react";
import { SummaryView } from "@/components/summary";
import { getItemDiscussions } from "@/lib/discussion";
import { BodyIcon, BodyName } from "@/components/visual";
import { BoardSeats } from "@/components/board-seats";
import { boardPageFor, getBoardDef, getJointMeetings } from "@/lib/boards";
import { getMeeting, getMeetingSummary } from "@/lib/data";
import { parseN } from "@/lib/highlight";
import { Icon, StatusPill } from "@/components/visual";
import { ScrollTo } from "@/components/scroll-to";
import { MeetingVideo, type Chapter, type VideoPart } from "@/components/meeting-video";
import { seekLink, toSeconds, meetingVideos, youtubeId } from "@/lib/video";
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

const docBtn = "inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 hover:bg-stone-100";

export default function MeetingPage({ params, searchParams }: PageProps<"/meetings/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Meeting params={params} searchParams={searchParams} />
    </Suspense>
  );
}

import { WhoIsSpeaking } from "@/components/meeting-time";
import { SpeakerEditor, type EditableSpeaker } from "@/components/speaker-editor";
import { FlagTranscript } from "@/components/flag-transcript";
import { isFlagged, getMeetingRange, type MeetingRange } from "@/lib/transcripts-admin";
import { MeetingRangeEditor } from "@/components/meeting-range";
import { getSpeakerEdits, type SpeakerEdit, type SpeakerFix } from "@/lib/speaker-edits";
import { getTownMeetingOn, type TownMeeting } from "@/lib/town-meeting";
import { TownMeetingView } from "@/components/town-meeting";
import { endOf, itemWindows, LINE_RE, mainVoices, parseSpeakerLines, SPEAKER_RE, speakerGroups, speakerRoles, whoSpoke, type ItemVoices, type SpeakerRole, type SpeakerStat } from "@/lib/speaking";

export async function generateMetadata({ params }: PageProps<"/meetings/[id]">) {
  const id = dbId((await params).id);
  if (id == null) return {};
  const [m, ai] = await Promise.all([getMeeting(id), getMeetingSummary(id)]);
  const headline = ai?.summary.news_headline?.trim();
  return m ? { title: headline ? `${headline} · ${m.board}` : m.board } : {};
}

async function Meeting({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const research = (await getView()) === "research";
  const id = dbId((await params).id);
  const sp = await searchParams;
  const n = parseN(sp.n);
  const itemNo = Number(Array.isArray(sp.item) ? sp.item[0] : sp.item);
  const focus = n != null && Number.isInteger(itemNo) && itemNo >= 0 ? { item: itemNo, n } : null;
  const from = safeFrom(sp.from);
  if (id == null) notFound();
  const [m, ai, editor, pv, joints] = await Promise.all([getMeeting(id), getMeetingSummary(id), getEditor(), getMeetingPreview(id), getJointMeetings()]);
  if (!m) notFound();
  // Held with another board: the one video and its summary are on that board's meeting.
  const joint = joints.find((j) => j.meeting_id === id);
  // The board's own page; null for a name that isn't a board (Town Meeting has its own section instead).
  const boardHref = boardPageFor(m.board_slug) ?? (/^town meeting/i.test(m.board) ? "/town-meeting" : null);
  // Town Meeting: the warrant's articles, each board's recommendation and the result (docs/town-meeting-design.md)
  const tm: TownMeeting | null = /^town meeting/i.test(m.board) ? await getTownMeetingOn(m.meeting_date) : null;
  const editing = !!editor && sp.edit === "1";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const { stage, steps } = meetingStage(m, !!ai || !!joint, today);
  const before = STAGE[stage].before;
  const preview = pv?.preview ?? null;
  const topicIds = [...(preview?.items.map((i) => i.topic_id) ?? []), ...(ai?.summary.items.filter((i) => !i.editor_removed).map((i) => i.topic_id) ?? [])];
  const [corrections, speakerEdits, topics, aliases, near, open, discussions, flagged, meetingRange] = await Promise.all([
    editor ? getMeetingCorrections(id) : Promise.resolve([] as Correction[]),
    editing ? getSpeakerEdits(id) : Promise.resolve([] as SpeakerEdit[]),
    getMeetingTopics(id, m.meeting_date, topicIds, m.board),
    getAliases(topicIds),
    getBoardNeighbors(id, m.board, m.meeting_date),
    stage === "planning" ? getBoardOpenItems(m.board, m.meeting_date) : Promise.resolve([]),
    ai ? getItemDiscussions(id, ai.summary.items.map((it) => it.title)) : Promise.resolve({}),
    editor ? isFlagged(id) : Promise.resolve(false),
    editor ? getMeetingRange(id) : Promise.resolve(null as MeetingRange | null),
  ]);
  // Every board's activity on these topics, 90 days back and three weeks ahead (Elsewhere chips, Connections grid).
  const activity = await getTopicActivity(topics.map((t) => t.topic_id), shiftDay(m.meeting_date, -90), shiftDay(m.meeting_date, 21), id);
  const elsewhereFor = (topicId: string | null | undefined) => {
    const real = topicId ? aliases.get(topicId) ?? topicId : null;
    const groups = real ? byBoard(activity, real, today, m.board) : [];
    return real && groups.length ? <Elsewhere groups={groups} topicId={real} today={today} /> : null;
  };
  // The meeting's news headline is its title once summarized; the board and date sit under it.
  const headline = ai?.summary.news_headline?.trim() || null;
  const date = new Date(m.meeting_date + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric",
  });
  // YouTube captions that an enhanced (Whisper) transcript replaced are kept in the database but not shown
  const { parts, clips } = meetingVideos(m.video_urls, m.docs);
  const videoLinks = m.video_urls.filter((u) => !clips.has(youtubeId(u) ?? ""));
  const transcripts = m.docs.filter((d) => d.kind === "transcript" && !d.meta?.superseded_by && !clips.has(String(d.meta?.video_id ?? "")));
  const others = m.docs.filter((d) => d.kind !== "transcript");
  // An editor can flag a meeting for an enhanced transcript while it only has YouTube captions (Admin → Transcripts)
  const canEnhance = m.docs.some((d) => d.kind === "transcript" && d.meta?.video_id && d.meta?.caption_kind !== "whisper")
    && !m.docs.some((d) => d.kind === "transcript" && d.meta?.caption_kind === "whisper");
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
  // Time and voices come from the transcript the summary used (the first one shown).
  const tr = transcripts[0];
  const endSec = tr ? endOf(tr.meta?.duration_s, tr.body ?? "") : undefined;
  const diarized = !!tr && tr.meta?.caption_kind === "whisper" && tr.meta?.diarized === true;
  const speakerLines = diarized ? parseSpeakerLines(tr.body ?? "") : [];
  const who = diarized ? whoSpoke(tr.meta?.speakers as Record<string, SpeakerStat> | undefined) : null;
  const roles = diarized ? speakerRoles(tr.meta?.speakers as Record<string, SpeakerStat> | undefined) : undefined;
  const voices: Record<number, ItemVoices> | undefined = ai && diarized && speakerLines.length > 0
    ? Object.fromEntries([...itemWindows(ai.summary.items, endSec)].map(([i, ws]) => [i, mainVoices(speakerLines, ws, endSec, roles)])) : undefined;
  // The video in the page (components/meeting-video.tsx): every YouTube video of the meeting, and the summary's items
  // as chapters on the video its transcript came from. Links that aren't YouTube stay plain links in the header.
  const videos: VideoPart[] = !before && stage !== "canceled" ? parts : [];
  const summaryVideo = tr ? String(tr.meta?.video_id ?? "") || null : null;
  const chapters: Chapter[] = ai && summaryVideo ? ai.summary.items.flatMap((it, i) => {
    const at = Math.min(...it.transcript_times.map(toSeconds).filter((t) => t > 0));
    return !it.editor_removed && Number.isFinite(at) ? [{ at, num: i + 1, title: it.title, item: `item-${i}`, video: summaryVideo }] : [];
  }).sort((a, b) => a.at - b.at) : [];
  const nav = before
    ? [{ id: "prep", label: "Before you go" }, { id: "agenda", label: "Agenda" }, { id: "topics", label: "Background" }, { id: "connections", label: "Connections" }, { id: "open", label: "Still open" }]
    : [{ id: "summary", label: "Summary" }, { id: "outcomes", label: "Outcomes" }, { id: "open-after", label: "Still open" },
       { id: "happened", label: "What happened" }, { id: "time", label: "Time" }, { id: "details", label: "Dates and people" },
       { id: "agenda", label: "On the agenda" }, { id: "topics", label: "Background" }, { id: "connections", label: "Connections" },
       { id: "transcript", label: "Transcript" }]
    // Simple has no Connections or Transcript sections, so their nav links would go nowhere.
    .filter((x) => research || !["connections", "transcript"].includes(x.id));
  if (videos.length) nav.splice(nav.findIndex((x) => x.id === "summary") + 1, 0, { id: "video", label: "Video" });
  // Town Meeting: the articles follow the summary, video and outcomes (before the meeting: right after the prep glance).
  if (tm && stage !== "canceled") {
    const after = before ? "prep" : nav.some((x) => x.id === "outcomes") ? "outcomes" : nav.some((x) => x.id === "video") ? "video" : "summary";
    nav.splice(nav.findIndex((x) => x.id === after) + 1, 0, { id: "articles", label: "Articles" });
  }

  // Under the summary, above the outcomes (or under the "summary is being written" note when there is none yet).
  const videoBlock = videos.length > 0 && (
    <Section id="video" title="Watch the meeting">
      <MeetingVideo videos={videos} chapters={chapters} />
    </Section>
  );

  // A Town Meeting's articles: right after the prep glance before the meeting, right after the outcomes once there is a summary.
  const articlesBlock = tm && stage !== "canceled" && (
    <Section id="articles" title={before ? "On the warrant" : "Article by article"}>
      <TownMeetingView tm={tm} research={research} before={before} backTo={backTo} date={m.meeting_date} />
    </Section>
  );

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
    ? <AgendaItems research={research} preview={preview} meetingId={m.id} packetId={packet?.id ?? null} topics={topics} aliases={aliases} credit={previewCredit}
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
    <article className="space-y-5">
      <header className="space-y-3">
        {from
          ? <Link href={from.href} className="text-sm text-stone-500 hover:underline">← Back to {from.label}</Link>
          : before
            ? <Link href="/calendar" className="text-sm text-stone-500 hover:underline">← Calendar</Link>
            : <Link href="/headlines" className="text-sm text-stone-500 hover:underline">← Headlines</Link>}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            {headline
              ? <h1 className="font-display text-3xl font-semibold leading-tight text-[var(--brand-ink)]">{headline}</h1>
              : <h1 className="flex items-center gap-2.5 text-2xl font-semibold"><BodyIcon name={m.board} size={24} />{boardHref ? <Link href={boardHref} className="hover:underline">{m.board}</Link> : m.board}</h1>}
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-stone-600">
              {headline && <BodyName name={m.board} href={boardHref ?? undefined} className={`font-medium ${boardHref ? "text-[var(--brand)]" : ""}`} />}
              <span>{date}{time ? ` · ${time}` : ""}</span>
              <BoardSeats name={m.board} label="Serving now" />
            </p>
          </div>
          {/* Documents and video sit beside the title, so the page's content starts higher. */}
          <nav aria-label="Documents and video" className="flex flex-wrap gap-2 text-sm">
            {others.map((d) => (
              <a key={d.id} href={d.body !== undefined || d.chars ? `/documents/${d.id}?${backTo}` : d.url} className={docBtn}>
                <Icon name={d.kind === "agenda" ? "ListChecks" : d.kind === "packet" ? "Files" : d.kind === "minutes" ? "NotebookPen" : d.kind === "notice" ? "CircleAlert" : "FileText"} size={15} className="text-stone-500" />
                {d.kind === "agenda" ? "Agenda" : d.kind === "packet" ? "Packet" : d.kind === "minutes" ? "Minutes" : d.kind === "notice" ? "Notice" : d.kind}
                {d.meta?.revised ? " (revised)" : ""}
                {research && (d.meta?.text_method === "ocr" || d.meta?.text_method === "mixed") && (
                  <span className="ml-1 rounded bg-stone-100 px-1 py-0.5 text-xs text-stone-600"
                    title="This document was posted as a scan. Its text was read by OCR, so names and numbers may contain errors.">
                    scan
                  </span>
                )}
              </a>
            ))}
            {videoLinks.map((v, i) => (
              <a key={v} href={videos.some((x) => x.id === youtubeId(v)) ? "#video" : v} className={docBtn}>
                <Icon name="Video" size={15} className="text-stone-500" />Video{videoLinks.length > 1 ? ` ${i + 1}` : ""}
              </a>
            ))}
            {editor && canEnhance && <FlagTranscript meetingId={m.id} flagged={flagged} />}
            {editor && (ai || diarized) && !before && (
              <Link href={`/meetings/${id}${editing ? "" : "?edit=1"}`} title="Only editors see this"
                className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-stone-400 bg-stone-50 px-2.5 py-1 font-medium text-stone-800 hover:bg-white">
                <Icon name="PencilLine" size={14} />{editing ? "Done editing" : `Correct${corrections.length ? ` (${corrections.length})` : ""}`}
              </Link>
            )}
          </nav>
          {editor && meetingRange && (canEnhance || diarized) && (
            <div className="mt-2"><MeetingRangeEditor meetingId={m.id} videoId={summaryVideo} range={meetingRange} /></div>
          )}
        </div>
        <StageRail stage={stage} steps={steps} />
      </header>

      {stage !== "canceled" && <SectionNav items={nav} />}


      {before ? (
        <>
          <PrepGlance research={research} meetingId={m.id} date={m.meeting_date} preview={preview} time={time} packetId={packet?.id ?? null} prev={near.prev} zoom={zoomBox} />

          {articlesBlock}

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
          {research && m.flags.includes("multiple-videos") && transcripts.length > 1 && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              This meeting was uploaded more than once; each transcript is shown.
            </p>
          )}

          {focus && ai && <ScrollTo id={`item-${focus.item}`} />}
          {focus && ai && (
            <p className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-stone-800">
              <Icon name="SearchCheck" size={15} />The figure you came to check is marked in the highlighted item below.
            </p>
          )}

          {editor && ai && (editing || corrections.some((c) => c.status === "needs_review")) &&
            <MeetingEditorBar id={id} editing={editing} corrections={corrections} items={ai.summary.items.map((it) => it.title)} />}

          {ai ? (
            <div id="summary" className="scroll-mt-28">
              <SummaryView
                research={research}
                controls={editing ? Object.fromEntries(ai.summary.items.map((it, i) => [i, it.editor_removed
                  ? <UndoCorrection id={it.editor_removed.id} />
                  : <CorrectSource target={{ meeting_id: id, item_idx: i }} />])) : undefined}
                deadlineControls={editing ? ai.summary.deadlines.map((_, i) => <CorrectSource key={i} target={{ meeting_id: id, deadline_idx: i }} />) : undefined}
                focus={focus}
                extras={Object.fromEntries(ai.summary.items.map((it, i) => [i, it.editor_removed ? null : elsewhereFor(it.topic_id)]))}
                s={ai.summary}
                topicOf={topicOf}
                endSec={endSec}
                voices={voices}
                discussions={discussions}
                who={who}
                afterSummary={videoBlock}
                afterOutcomes={articlesBlock}
                videoId={transcripts[0] ? String(transcripts[0].meta?.video_id ?? "") || null : null}
                credit={`AI summary (${ai.source === "claude_desktop" ? "Claude Desktop" : `${ai.provider}${ai.model ? ` · ${ai.model}` : ""}`}), ${new Date(ai.created_at).toLocaleDateString()}. May contain errors; check the documents and video.`}
              />
            </div>
          ) : joint ? (
            <p id="summary" className="scroll-mt-28 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700">
              Held together with the {boardPageFor(joint.held_with_board)
                ? <Link href={boardPageFor(joint.held_with_board)!} className="text-[var(--brand)] hover:underline">{getBoardDef(joint.held_with_board)?.name ?? "other board"}</Link>
                : "other board"}. The video and the summary of the session are on{" "}
              <Link href={`/meetings/${joint.held_with}`} className="font-medium text-[var(--brand)] hover:underline">that board&rsquo;s meeting page →</Link>
            </p>
          ) : stage !== "canceled" && (
            <p id="summary" className="scroll-mt-28 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600">
              {transcripts.length ? "The transcript is in; the summary is being written." : "No transcript yet. Captions can take a few days to appear after a livestream; the summary follows."}
            </p>
          )}
          {!ai && videoBlock}
          {!ai && articlesBlock}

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

          {(research || editing) && transcripts.map((t) => {
            const vid = String(t.meta?.video_id ?? "");
            const labelled = t.meta?.diarized === true;
            const tRoles = labelled ? speakerRoles(t.meta?.speakers as Record<string, SpeakerStat> | undefined) : new Map<string, SpeakerRole>();
            const groups = labelled ? speakerGroups(t.meta?.speakers as Record<string, SpeakerStat> | undefined) : null;
            const firstSeen = new Set<string>();     // a speaker's role is shown on their first line only
            return (
              <section key={t.id} id="transcript" className="scroll-mt-28">
                <details open={editing && labelled}>
                  <summary className="cursor-pointer text-lg font-semibold text-[var(--brand)]">Full transcript</summary>
                  {t.meta?.caption_kind === "auto" && (
                    <p className="mb-3 mt-1 text-xs text-stone-500">
                      Automatic captions: names and numbers are often wrong. Click a timestamp to check the video.
                    </p>
                  )}
                  {t.meta?.caption_kind === "whisper" && <WhisperNote meta={t.meta} />}
                  {groups && <WhoIsSpeaking data={groups} />}
                  {editing && labelled && (
                    <SpeakerEditor documentId={t.id} videoId={vid} speakers={editableSpeakers(t.meta?.speakers, t.body ?? "")}
                      log={speakerEdits.filter((e) => e.document_id === t.id).map((e) => ({ ...e, before: fixText(e.before), after: fixText(e.after) }))} />
                  )}
                  <div className="mt-2 max-h-[70vh] space-y-1 overflow-y-auto rounded-lg border border-stone-200 bg-white p-4 text-sm leading-relaxed">
                    {(t.body ?? "").split("\n").map((line, i) => {
                      const mm = LINE_RE.exec(line);
                      if (!mm) return <p key={i}>{line}</p>;
                      const secs = Number(mm[1]) * 3600 + Number(mm[2]) * 60 + Number(mm[3]);
                      return (
                        <p key={i} className="flex gap-3">
                          <a {...seekLink(vid, secs)}
                            className="shrink-0 font-mono text-xs leading-6 text-[var(--brand)] hover:underline">
                            {mm[1]}:{mm[2]}:{mm[3]}
                          </a>
                          <TranscriptText text={mm[4]} labelled={labelled} roles={tRoles} firstSeen={firstSeen} />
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

      <BoardNeighbors prev={near.prev} next={near.next} board={boardHref ? { name: m.board, href: boardHref } : null} />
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
          ? "Correct a wrong figure or phrase in an item or under What's next, or remove an item that is wrong. It applies everywhere this meeting is used."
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
              <span>{c.target_kind === "meeting_deadline" ? "What's next" : <>Item {(c.item_idx ?? 0) + 1}{items[c.item_idx ?? -1] ? ` (${items[c.item_idx ?? -1]})` : ""}</>}:{" "}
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

/** Speaker label in bold, then what they said; the speaker's role at this meeting on their first line. Only for
 * transcripts with speaker labels. */
const fixText = (f: SpeakerFix) => f.name ? `${f.name}${f.role ? ` · ${f.role}` : ""}` : "not identified";

/** Every voice in an enhanced transcript, most talk first, with the first line it speaks (for the editor). */
function editableSpeakers(raw: unknown, body: string): EditableSpeaker[] {
  const speakers = (raw ?? {}) as Record<string, SpeakerStat>;
  const first = new Map<string, { at: string; secs: number; text: string }>();
  for (const line of body.split("\n")) {
    const mm = LINE_RE.exec(line);
    const sp = mm ? SPEAKER_RE.exec(mm[4]) : null;
    if (!mm || !sp || first.has(sp[1]) || sp[2].trim().split(/\s+/).length < 4) continue;
    first.set(sp[1], { at: `${mm[1]}:${mm[2]}:${mm[3]}`, secs: Number(mm[1]) * 3600 + Number(mm[2]) * 60 + Number(mm[3]),
      text: sp[2].length > 140 ? `${sp[2].slice(0, 140)}…` : sp[2] });
  }
  return Object.entries(speakers).map(([id, s]) => ({
    id, label: s.label, name: s.name, role: s.role ?? null, role_kind: s.role_kind ?? null, role_source: s.role_source ?? null,
    seconds: s.seconds ?? 0, sample: first.get(s.label) ?? null, hints: s.hints ?? null,
  })).sort((a, b) => b.seconds - a.seconds);
}

function TranscriptText({ text, labelled, roles, firstSeen }: { text: string; labelled: boolean; roles: Map<string, SpeakerRole>; firstSeen: Set<string> }) {
  const sp = labelled ? SPEAKER_RE.exec(text) : null;
  if (!sp) return <span>{text}</span>;
  const role = !firstSeen.has(sp[1]) ? roles.get(sp[1])?.role : undefined;
  firstSeen.add(sp[1]);
  return (
    <span>
      <span className="font-semibold text-stone-800">{sp[1]}</span>
      {role && <span className="font-normal text-stone-500"> ({role})</span>}
      <span className="font-semibold text-stone-800">:</span> {sp[2]}
    </span>
  );
}

/** Where an enhanced transcript came from. (Who spoke, and for how long, is in the summary's details.) */
function WhisperNote({ meta }: { meta: Record<string, unknown> }) {
  const unnamed = Object.values((meta.speakers ?? {}) as Record<string, SpeakerStat>).some((s) => !s.name && (s.seconds ?? 0) >= 30);
  return (
    <div className="mb-3 mt-1 space-y-2 text-xs text-stone-500">
      <p>
        Transcribed from the meeting audio{meta.diarized ? ", with speakers told apart automatically" : ""}.
        {unnamed && meta.diarized ? " Speakers without a name have not been identified yet." : ""} Names and numbers
        can still be wrong: click a timestamp to check the video.
      </p>
    </div>
  );
}
