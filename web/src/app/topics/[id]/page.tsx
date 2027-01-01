import Link from "next/link";
import { ViewBeacon } from "@/components/view-beacon";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SearchBox } from "@/components/search-box";
import { EditorNote, HeatBadge, ScoreHelp, ScoreWorking, Sparkline, TrendTag } from "@/components/priority";
import { firstSentence, nextStep, shortDecider } from "@/components/topic-bits";
import { Fold, FoldLine } from "@/components/fold";
import { PathNow } from "@/components/path-now";
import { RankMove, RankTrail, weekWords } from "@/components/topic-row";
import { AreaMark, BodyIcon, BodyName, Icon, StatusPill, VoteDots } from "@/components/visual";
import { StanceGridView, StoryChapters, StoryDrivers, StoryIssues, StoryLatestList } from "@/components/topic-story";
import { newerThanStory } from "@/lib/story";
import { meetingsAfter, WrittenNote } from "@/components/written-note";
import { byDocument, ENTRY_KIND, type EntryStep, isMilestone, latestEntries, numberThreads, stepFor } from "@/lib/topic-story";
import type { IconName } from "@/lib/visual";
import { Badge, CATEGORY, fmtDate, Loading, Section, usd } from "@/components/ui";
import { getTopic } from "@/lib/dashboard";
import { nextOf, offRoadmap, stepDate, topicPath, type Step } from "@/lib/decision-path";
import type { ItemRow } from "@/lib/dashboard";
import { type Area, getAreas, inArea } from "@/lib/areas";
import { getTopicAliases, getTopicScore, getTopicScores, isActive, type TopicScore, TRAIL_WEEKS } from "@/lib/priority";
import { getPossiblyRelated } from "@/lib/related";
import { waitingPageForTopic } from "@/lib/waiting";
import { getView } from "@/lib/view";
import { schoolPagesForTopic } from "@/lib/schools";
import { figureHref, type NumberSource } from "@/lib/source";
import { Source, SourceList } from "@/components/source";
import { More } from "@/components/more";
import { SectionNav } from "@/components/section-nav";
import { SimpleFoot } from "@/components/view";
import { OpenGaps } from "@/components/open-gaps";
import { TmArticleList, tmRows } from "@/components/tm-article-list";
import { getGaps } from "@/lib/gaps";
import { ComingUp, Elsewhere } from "@/components/connections";
import { agendaStep, byBoard, getTopicActivity, shiftDay } from "@/lib/activity";
import { DeciderSeats } from "@/components/board-seats";
import { AmountBars, BodyBars, TimelineLanes } from "@/components/topic-visuals";
import { OpenOnHash } from "@/components/open-on-hash";
import { Cited, SourceNotes } from "@/components/cited";
import { sourceCtx, type SourceCtx } from "@/lib/sentence-cites";
import { getEditor } from "@/lib/auth";
import { citeLines, type Curation, curationIndex, type EditorItem, getCiteTitles, figure, getCurations, getEditorContent } from "@/lib/curation";
import { CurateMenu, UndoCuration } from "@/components/curate";
import { docTypeWord, getKeyDocuments, type KeyDocument } from "@/lib/reading";
import { getSharedRecord } from "@/lib/links";
import { docTypeIcon } from "@/lib/visual";
import { AddContent, ContentActions, type ContentValues } from "@/components/editor-content";
import { CiteLinks, EditorCard, EditorMark } from "@/components/editor-blocks";
import { LeadPicture, PictureStrip } from "@/components/topic-picture";
import { getTopicPictures } from "@/lib/pictures";
import { TopicLoan } from "@/components/debt-rise";
import { getMoneyPlan } from "@/lib/money-plan";

export default function TopicPage({ params, searchParams }: PageProps<"/topics/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Topic params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const unitFmt = (v: number, unit: string) =>
  unit === "usd" ? usd(v) : unit === "pct" ? `${v}%` : unit === "usd_per_1000" ? `$${v.toFixed(2)} per $1,000` : v.toLocaleString("en-US");

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const long = (d: string) => fmtDate(d, { month: "long", day: "numeric", year: "numeric" });
/** "Dec 9, 2026"; a figure's date can be only a month ("Jun 2026") or a year. */
const short = (d: string) => /^\d{4}-\d{2}-\d{2}/.test(d) ? fmtDate(d.slice(0, 10), { month: "short", day: "numeric", year: "numeric" })
  : /^\d{4}-\d{2}$/.test(d) ? fmtDate(`${d}-15`, { month: "short", year: "numeric" }) : d;

/** Where a key number is printed: the meeting item (and packet page) that opens with the figure highlighted. */
function SourceLinks({ src, n, from }: { src: NumberSource | null; n: number; from: string }) {
  if (!src) return <p className="mt-2 border-t border-stone-100 pt-2 text-xs text-stone-400">No source page found yet.</p>;
  return (
    <SourceList>
      {src.kind === "meeting"
        ? <Source to={{ meeting: src.meeting_id!, item: src.item ?? 0 }} kind="Meeting summary" label={src.label} n={n} from={from} />
        : <Source to={{ doc: src.document_id!, page: src.page }} label={src.label} n={n} from={from} />}
      {src.kind === "meeting" && src.doc && (
        <Source to={{ doc: src.doc.document_id, page: src.doc.page }} kind={`Packet page ${src.doc.page}`} icon="Files" label={src.doc.title} n={n} from={from} />
      )}
    </SourceList>
  );
}

async function Topic({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const topicId = decodeURIComponent(id);
  const merged = (await getTopicAliases()).get(topicId);
  if (merged) redirect(`/topics/${encodeURIComponent(merged)}`);
  const [raw, s, all, view, areas, editor, curations, sp] = await Promise.all([getTopic(topicId), getTopicScore(topicId), getTopicScores(),
    getView(), getAreas(), getEditor(), getCurations(topicId), searchParams]);
  const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const [added, activity, gaps, shelfAll, shared, pictures, maybe] = await Promise.all([getEditorContent(topicId), getTopicActivity([topicId], shiftDay(todayIso, -90), shiftDay(todayIso, 21)),
    getGaps({ topicId }), getKeyDocuments(topicId, 10), getSharedRecord([topicId]), getTopicPictures(topicId), getPossiblyRelated(topicId)]);
  const lead = pictures[0]?.is_lead ? pictures[0] : null, others = lead ? pictures.slice(1) : pictures;
  const comingUp = activity.filter((a) => a.kind === "agenda" && a.date >= todayIso);
  const lately = byBoard(activity.filter((a) => a.date < todayIso), topicId, todayIso);
  const cites = await getCiteTitles(added);
  if (!raw) notFound();
  // A board's routine business (licenses, minutes, donations) lives on the board's page.
  if (raw.topic?.routine_board) redirect(`/boards/${raw.topic.routine_board}`);
  // Not a topic yet, or taken off the list and watched (docs/topic-promotion-design.md): the newest meeting item says what there is to know.
  if (!raw.topic || raw.topic.data?.watch) {
    const [, meeting, item] = (raw.items[0]?.ref ?? "").split(":");
    if (!meeting) notFound();
    redirect(`/meetings/${meeting}?item=${item}#item-${item}`);
  }
  // What an editor removed or hid is off the page for everyone (docs/admin-curation-design.md).
  const cur = curationIndex(curations);
  const t = { ...raw, items: raw.items.filter((r) => !cur.mention(r.ref)), docs: raw.docs.filter((d) => !cur.mention(d.ref)) };
  const editing = !!editor && sp.edit === "1";
  const research = view === "research";
  const shelf = shelfAll.slice(0, research ? 10 : 5);
  const data = t.topic?.data ?? {};
  const title = t.topic?.title ?? t.items[0]?.item.topic ?? id;

  // The timeline is written with the topic page, so meetings since then aren't in it yet: their items are added as
  // entries of their own ("fresh"), so the latest never stops at the last rewrite.
  const lastEvent = t.events.reduce((m, e) => (e.event_date > m ? e.event_date : m), "");
  const timeline = [
    ...t.events.map((e) => ({ date: e.event_date, body: e.body, entry: e.entry, meeting_id: e.meeting_id, fresh: false })),
    ...t.items.filter((r) => r.meeting_date > lastEvent)
      .map((r) => ({ date: r.meeting_date, body: r.board as string | null, entry: t.events.length ? r.item.summary : `${r.item.title}: ${r.item.summary}`, meeting_id: r.meeting_id as number | null, fresh: t.events.length > 0 })),
  ].filter((e) => !cur.event(e.date, e.meeting_id, e.entry));
  // A figure revised over time (a shortfall estimated in September, again in November) is one card with an "earlier" line.
  const numbers = numberThreads((data.key_numbers?.length
    ? data.key_numbers.map((k) => ({ label: k.label, unit: k.unit, value: unitFmt(k.value, k.unit), raw: k.value, est: k.is_estimate, as_of: k.as_of, source: k.source ?? null, role: k.role ?? null }))
    : t.items.flatMap((r) => r.item.amounts.map((a) => ({ label: a.label, unit: "usd", value: usd(a.amount_usd), raw: a.amount_usd, est: a.is_estimate, as_of: r.meeting_date as string | null, source: null as NumberSource | null, role: null as string | null }))))
    .filter((n) => !cur.figure(n.unit, n.raw)));
  // The figure the topic leads with on Home comes first here too (lib/headline-number.ts).
  const isHeadline = (n: { unit: string; raw: number }) => n.unit === "usd" && s?.headline?.value === n.raw;
  numbers.sort((a, b) => Number(isHeadline(b)) - Number(isHeadline(a)));
  // What the editor added: shown first, marked, never overwritten by AI rewrites.
  const notes = added.filter((a) => a.kind === "summary" || a.kind === "note");
  const slides = added.filter((a) => a.kind === "slides" || a.kind === "chart" || a.kind === "image");
  const editorNumbers = added.filter((a) => a.kind === "key_number");
  const editorEvents = added.filter((a) => a.kind === "timeline_event");
  const fullTimeline = [
    ...timeline.map((e) => ({ ...e, added: null as EditorItem | null })),
    ...editorEvents.map((a) => ({ date: a.data.date!, body: a.data.body ?? null, entry: a.body ?? "", meeting_id: null as number | null, fresh: false, added: a as EditorItem | null })),
  ].sort((a, b) => b.date.localeCompare(a.date))
    // What kind of step each entry was (vote, presentation, ...), from the meeting item behind it.
    .map((e) => ({ ...e, step: e.added ? null : stepFor(e, t.items) }));
  const latest = latestEntries(fullTimeline, t.items);
  // The story pass (lib/story.ts), when written: it replaces the rule-picked latest, adds the choices and stances.
  const story = data.story?.latest?.length ? data.story : null;
  const newer = story ? newerThanStory(story, t.items) : [];
  const hasLatest = !!story || latest.entries.length > 0;
  // Simple starts folded, Research (and an editor at work) starts open; the control is the same (components/fold.tsx).
  const open = research || editing;
  const warrant = await tmRows((r) => r.topic_id === id);
  const milestones = fullTimeline.filter((e) => isMilestone(e.step?.kind ?? null)).length;
  const from =`/topics/${encodeURIComponent(topicId)}`;
  const ctx = await sourceCtx(data.sources, from);
  const risks = data.risks ?? [...new Set(t.items.flatMap((r) => r.item.risks))];
  const opps = data.opportunities ?? [...new Set(t.items.flatMap((r) => r.item.opportunities))];
  const questions = data.open_questions ?? [];
  const roadmap = data.roadmap?.stages?.length ? data.roadmap : null;
  const path = topicPath(roadmap, t.items, nextStep({ data }), research);
  // With a roadmap, "What happens next" is its next stage, so the box and the rail agree.
  const written = nextOf(path) ?? nextStep({ data });
  const next = written && !written.past ? written : agendaStep(activity, todayIso) ?? written;
  const done = path.filter((p) => p.done), ahead = path.filter((p) => !p.done);
  // Where it sits: its area (and others it is listed under), its parent project, its sub-projects, its neighbours.
  const area = s?.area_id ? areas.find((a) => a.area_id === s.area_id) ?? null : null;
  const alsoAreas = (s?.also_area_ids ?? []).map((a) => areas.find((x) => x.area_id === a)).filter((a): a is Area => !!a);
  const parent = s?.parent_topic_id ? all.find((x) => x.topic_id === s.parent_topic_id) ?? null : null;
  const subs = all.filter((x) => x.parent_topic_id === topicId && x.status !== "closed");
  const near = area ? all.filter((x) => x.topic_id !== topicId && x.topic_id !== parent?.topic_id && !subs.includes(x)
    && x.status !== "closed" && inArea(x, area.area_id)).slice(0, 4) : [];

  // One renderer per list, so the first few and the "Show more" rest look the same.
  const numberCard = (n: (typeof numbers)[number], i: number) => (
    <li key={i} id={`kn-${i}`} className="scroll-mt-28 rounded-xl border border-stone-200 bg-white p-4">
      <p className="font-display text-2xl font-semibold text-stone-900">
        {figureHref(n.source, n.raw)
          ? <Link href={figureHref(n.source, n.raw, from)!} title="See where this figure is printed" className="underline decoration-stone-300 decoration-dotted underline-offset-4 hover:text-[var(--brand)] hover:decoration-solid">{n.est ? "~" : ""}{n.value}</Link>
          : <>{n.est ? "~" : ""}{n.value}</>}
      </p>
      <p className="mt-0.5 text-sm text-stone-600">{n.label}</p>
      <p className="text-xs text-stone-400">{n.est ? "estimate" : ""}{n.est && n.as_of ? " · " : ""}{n.as_of ? `as of ${short(n.as_of)}` : ""}</p>
      {n.earlier.length > 0 && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-stone-600">
          <Icon name="History" size={13} className="mt-px text-stone-500" />
          <span>Earlier: {n.earlier.map((e) => `${e.est ? "~" : ""}${e.value}${e.as_of ? ` (${short(e.as_of)})` : ""}`).join(", ")}</span>
        </p>
      )}
      {research && <SourceLinks src={n.source} n={n.raw} from={from} />}
      {n.unit === "usd" && cur.headlinePin?.target_key === `usd:${figure(n.raw)}` && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-stone-700"><Icon name="Pin" size={12} />Headline number</p>
      )}
      {editing && (n.unit === "usd" && cur.headlinePin?.target_key === `usd:${figure(n.raw)}`
        ? <div className="mt-2"><UndoCuration id={cur.headlinePin.id} label="Unpin" icon="PinOff" /></div>
        : <CurateMenu className="mt-2" target={{ target_kind: "key_number", topic_id: topicId, unit: n.unit, value: n.raw, label: n.label }} />)}
    </li>
  );
  const timelineItem = (e: (typeof fullTimeline)[number], i: number) => (
    <li key={i} id={`tl-${i}`} className="relative scroll-mt-28">
      <span className={`absolute -left-[37px] grid h-6 w-6 place-items-center rounded-full bg-white ${isMilestone(e.step?.kind ?? null) ? "border-2 border-[var(--brand)]" : "border border-stone-300"}`} aria-hidden>
        <BodyIcon name={e.body} size={13} />
      </span>
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-stone-500">
        <span>{short(e.date)}{e.body ? ` · ${e.body}` : ""}</span>
        {e.step && <StepTag step={e.step} />}
        {e.fresh && <FreshTag />}
      </p>
      <p className={`leading-relaxed ${isMilestone(e.step?.kind ?? null) ? "font-medium text-stone-900" : "text-stone-800"}`}>{e.entry}</p>
      {e.added && <><div className="mt-1"><EditorMark kind="timeline_event" /></div>{research && <CiteLinks cites={e.added.citations} titles={cites} />}</>}
      {e.added && editing && <ContentActions v={values(e.added)} topicId={topicId} />}
      {research && e.meeting_id && <Source to={{ meeting: e.meeting_id }} kind="Read the meeting summary" className="mt-1" />}
      {editing && !e.added && <CurateMenu className="mt-1" target={{ target_kind: "timeline", topic_id: topicId, date: e.date, meeting_id: e.meeting_id, entry: e.entry }} />}
    </li>
  );
  // "What to read": whole documents, ranked by rules (lib/reading.ts). In Simple it replaces the passage list below.
  const shelfItem = (d: KeyDocument) => (
    <li key={d.document_id} className="flex items-start gap-2.5 text-sm">
      <Icon name={docTypeIcon(d.doc_type)} size={16} className="mt-[3px] shrink-0 text-stone-500" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-stone-900">
          <Source variant="bare" to={{ doc: d.document_id, page: d.first_page }}
            q={d.first_quote && d.first_quote.length <= 300 ? d.first_quote : null} from={from} label={d.title} />
          {d.pinned && (
            <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-stone-300 bg-stone-50 px-2 py-0.5 align-middle text-xs font-medium text-stone-700">
              <Icon name="Pin" size={12} />Editor&apos;s pick
            </span>
          )}
        </p>
        {d.headline && <p className="mt-0.5 line-clamp-2 text-stone-600">{d.headline}</p>}
        <p className="mt-0.5 text-xs text-stone-500">{docTypeWord(d.doc_type)}{d.year ? ` · ${d.year}` : ""}</p>
        {research && (
          <>
            {d.pages.length > 0 && <p className="mt-0.5 text-xs text-stone-500">{d.pages.length === 1 ? "page" : "pages"} {d.pages.join(", ")}</p>}
            <p className="mt-0.5 text-xs text-stone-500/90">why: {d.why.join(", ")} · score {d.score}</p>
          </>
        )}
        {editing && (
          <div className="mt-1.5 flex flex-wrap items-start gap-2">
            {d.pinned && d.pin_id != null
              ? <UndoCuration id={d.pin_id} label="Unpin" icon="PinOff" />
              : <CurateMenu target={{ target_kind: "document", topic_id: topicId, document_id: d.document_id, label: d.title }} />}
          </div>
        )}
      </div>
    </li>
  );
  // Passages grouped under their document; Simple shows the documents with an "about" passage first.
  const docGroups = byDocument(research ? t.docs : [...t.docs.filter((d) => d.relevance === "about"), ...t.docs.filter((d) => d.relevance !== "about")]);
  const docGroup = (g: (typeof docGroups)[number]) => (
    <li key={`${g.document_id}-${g.title}`}>
      <p className="flex items-start gap-2 font-medium text-stone-900">
        <Icon name="FileText" size={16} className="mt-[3px] text-stone-500" />
        <span>{g.title ?? "Document"}<span className="ml-2 text-xs font-normal text-stone-500">{g.passages.length} passage{g.passages.length === 1 ? "" : "s"}</span></span>
      </p>
      <ul className="mt-2 space-y-3 border-l-2 border-stone-200 pl-4">{g.passages.map(docItem)}</ul>
    </li>
  );
  const latestItem = (e: (typeof latest.entries)[number], i: number) => (
    <li key={i} className="flex gap-3">
      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-stone-200 bg-stone-50" aria-hidden><BodyIcon name={e.body} size={14} /></span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-stone-500">
          <span className="font-medium text-stone-700">{fmtDate(e.date, { month: "short", day: "numeric" })}{e.body ? ` · ${e.body}` : ""}</span>
          {e.step && <StepTag step={e.step} />}
          {e.fresh && <FreshTag />}
        </p>
        <p className="leading-relaxed text-stone-800">{e.entry}</p>
        {e.step && <Link href={itemHref(e.step.item)} className="text-xs text-[var(--brand)] hover:underline">Meeting record →</Link>}
      </div>
    </li>
  );
  const docItem = (d: (typeof t.docs)[number], i: number) => (
    <li key={i} className="text-sm">
      {d.title && <p className="text-stone-800">{d.title}</p>}
      {d.quote && <blockquote className="mt-1 border-l-2 border-stone-300 pl-3 text-stone-600">&ldquo;{d.quote}&rdquo;</blockquote>}
      <p className="mt-1 text-xs text-stone-500">
        <Source variant="bare" to={d.document_id ? { doc: d.document_id, page: d.page } : { url: d.url, page: d.page }}
          q={d.quote && d.quote.length <= 300 ? d.quote : null} from={from}
          label={d.page ? `Page ${d.page}` : "Open the document"} />
        {d.date ? ` · ${short(d.date)}` : ""}
        {research && ` · ${d.source === "card" ? "document card" : "search match"}${d.relevance === "mention" ? ", passing mention" : ""}`}
      </p>
      {editing && <CurateMenu className="mt-1" target={{ target_kind: "mention", topic_id: topicId, ref: d.ref, label: `${d.doc_title ?? "Document"}${d.page ? `, page ${d.page}` : ""}` }} />}
    </li>
  );

  return (
    <article className="space-y-8 md:space-y-10">
      <OpenOnHash />
      <ViewBeacon topicId={topicId} />
      {/* Above the fold: title, catch me up, next step and the at-a-glance strip, kept close together */}
      <div className="space-y-4 md:space-y-5">
      <div className={lead ? "grid items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_23rem]" : ""}>
      <div className="min-w-0">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-1.5 text-sm text-stone-500">
          <Link href="/topics" className="hover:underline">Topics</Link>
          {area && <><span aria-hidden>›</span><Link href={`/topics?area=${area.area_id}`} className="inline-flex items-center gap-1.5 hover:underline"><AreaMark area={area} size={20} />{area.title}</Link></>}
          {parent && <><span aria-hidden>›</span><Link href={`/topics/${parent.topic_id}`} className="hover:underline">{parent.title}</Link></>}
          {alsoAreas.length > 0 && <span className="text-stone-400">· also in {alsoAreas.map((a, i) => (
            <span key={a.area_id}>{i ? ", " : ""}<Link href={`/topics?area=${a.area_id}`} className="hover:underline">{a.title}</Link></span>))}</span>}
        </nav>
        {s && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
            <HeatBadge heat={s.heat} score={research ? s.score : undefined} />
            {s.status === "closed" ? <span>Closed: decided and done</span> : s.asleep ? <span className="inline-flex items-center gap-1"><Icon name="Clock" size={13} />Asleep: no meeting in three months and nothing dated ahead</span> : <span>#{s.rank} of {all.filter(isActive).length} active topics <RankMove t={s} words className="ml-1" />{research && <ScoreHelp />}</span>}
            <TrendTag trend={s.trend} />
            {t.items[0] && <span>Last discussed {short(t.items[0].meeting_date)}</span>}
            <EditorNote t={s} research={research} />
          </div>
        )}
        <h1 className="mt-2 max-w-4xl font-display text-3xl md:text-4xl font-semibold leading-tight tracking-tight text-[var(--brand-ink)]">{title}</h1>
        {hasLatest && (data.what_it_is || t.topic?.brief) && (
          <div className="mt-2 max-w-4xl">
            <p className="leading-relaxed text-stone-700">{firstSentence(data.what_it_is ?? t.topic?.brief, 260)}</p>
            <FoldLine className="mt-1" line={<span className="text-sm font-medium text-[var(--brand)]">What this is and why it matters</span>}>
              <About data={data} brief={t.topic?.brief ?? null} ctx={ctx} research={research} bare />
            </FoldLine>
          </div>
        )}
        {editor && <EditorBar topicId={topicId} editing={editing} off={curations.length} />}
      </div>
      {lead && <LeadPicture p={lead} more={others.length} from={from} />}
      </div>

      {/* Where the decision stands: last done, next, after that; every other step folds under it */}
      <section id="path" data-tour="topic" aria-label="Where it stands" className="scroll-mt-28">
        <PathNow steps={path} next={next} roadmap={!!roadmap} today={todayIso}>
          {path.length > 0 || data.who_decides ? (
            <div className="space-y-5">
              {data.who_decides && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Who has the final say</p>
                  {shortDecider(data.who_decides) && <DeciderSeats names={shortDecider(data.who_decides)!.split(" → ")} className="mt-1.5 font-medium text-stone-900" />}
                  <p className="mt-1 text-sm text-stone-700">{data.who_decides}</p>
                </div>
              )}
              {roadmap && <RoadmapView steps={path} round={roadmap.round} off={offRoadmap(roadmap, t.items)} research={research} />}
              {roadmap && <WrittenNote what="These stages" date={roadmap.written_at} since={meetingsAfter(t.items, roadmap.written_at)} href="#timeline" />}
              {!roadmap && path.length > 0 && <StepList done={done} ahead={ahead} research={research} />}
            </div>
          ) : null}
        </PathNow>
      </section>

      <TopicLoan plan={getMoneyPlan()} topicId={topicId} />

      {/* The latest: the newest development in full, the ones before it folded; beside it, what is driving the change */}
      <section className={`grid gap-4 ${story?.drivers.length ? "lg:grid-cols-[1.6fr_1fr]" : ""}`}>
        <div className="rounded-2xl border border-stone-200 bg-white p-5 md:p-6">
          {story ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">The latest</p>
              <StoryLatestList story={story} newer={newer} research={research} />
              {(() => {
                const at = story.latest_at && (!story.written_at || story.latest_at > story.written_at) ? story.latest_at : story.written_at;
                const since = meetingsAfter(t.items, at);
                return (research || since > 0) && <WrittenNote what={at === story.written_at ? "This story" : "The latest"} date={at} since={since} href="#timeline" className="mt-3" />;
              })()}
            </>
          ) : latest.entries.length > 0 ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">The latest</p>
              <ul className="mt-3 space-y-3">{latest.entries.slice(0, research ? 4 : 1).map(latestItem)}</ul>
              {!research && (
                <More count={latest.entries.length - 1} noun="" label={`Show ${count(latest.entries.length - 1, "earlier update", "earlier updates")}`}>
                  <ul className="space-y-3">{latest.entries.slice(1).map(latestItem)}</ul>
                </More>
              )}
              {(research || meetingsAfter(t.items, t.topic?.dossier_at) > 0) && (
                <WrittenNote what="This page's summary" date={t.topic?.dossier_at} since={meetingsAfter(t.items, t.topic?.dossier_at)} href="#timeline" className="mt-4" />
              )}
            </>
          ) : <About data={data} brief={t.topic?.brief ?? null} ctx={ctx} research={research} />}
        </div>
        {story && story.drivers.length > 0 && (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 md:p-6"><StoryDrivers story={story} research={research} /></div>
        )}
      </section>

      {[...schoolPagesForTopic(topicId), ...waitingPageForTopic(topicId)].map((l) => (
        <Link key={l.href} href={l.href} className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 hover:border-stone-300">
          <Icon name="FileText" size={18} className="shrink-0 text-[var(--brand)]" />
          <span><span className="block font-semibold text-stone-900">{l.label}</span><span className="text-sm text-stone-600">{l.note}</span></span>
          <Icon name="ChevronRight" size={16} className="ml-auto shrink-0 text-stone-400" />
        </Link>
      ))}
      </div>

      <SectionNav items={[
        { id: "path", label: "Where it stands" },
        ...(story?.issues.length ? [{ id: "decided", label: "Being decided" }] : []),
        ...(story?.stances.length ? [{ id: "stands", label: "Where everyone stands" }] : []),
        ...(comingUp.length + lately.length > 0 ? [{ id: "coming-up", label: "Coming up" }] : []),
        ...(risks.length + opps.length + questions.length > 0 ? [{ id: "outlook", label: "Risks and questions" }] : []),
        ...(gaps.length > 0 ? [{ id: "unanswered", label: "Unanswered" }] : []),
        ...(others.length ? [{ id: "pictures", label: "Pictures" }] : []),
        { id: "timeline", label: "How we got here" },
        ...(numbers.length + editorNumbers.length > 0 ? [{ id: "key-numbers", label: "Key numbers" }] : []),
        { id: "sources", label: "Sources" },
      ]} />

      {(notes.length > 0 || editing) && (
        <Section title="From the editor">
          <div className="space-y-4">
            {notes.map((a) => (
              <EditorCard key={a.id} item={a} titles={cites}>{editing && <ContentActions v={values(a)} topicId={topicId} />}</EditorCard>
            ))}
          </div>
          {editing && <AddContent kind="summary" topicId={topicId} />}
        </Section>
      )}

      {(slides.length > 0 || editing) && (
        <Section title="Charts, slides and graphics">
          <div className="space-y-4">
            {slides.map((a) => (
              <EditorCard key={a.id} item={a} titles={cites}>{editing && <ContentActions v={values(a)} topicId={topicId} />}</EditorCard>
            ))}
          </div>
          {editing && <div className="flex flex-wrap gap-3"><AddContent kind="chart" topicId={topicId} /><AddContent kind="slides" topicId={topicId} /><AddContent kind="image" topicId={topicId} /></div>}
        </Section>
      )}

      <div className="border-t border-stone-200">
      {story && story.issues.length > 0 && (
        <Fold title="What's being decided" id="decided" open gist={count(story.issues.length, "choice", "choices")}>
          <StoryIssues story={story} research={research} />
        </Fold>
      )}

      {story && story.stances.length > 0 && (
        <Fold title="Where everyone stands" id="stands" open={open} gist={(() => {
          const voted = story.stances.filter((x) => x.vote).length;
          return <>{count(new Set(story.stances.map((x) => x.body)).size, "board", "boards")}{voted > 0 && <>, {count(voted, "recorded vote", "recorded votes")}</>}</>;
        })()}>
          <StanceGridView story={story} research={research} />
        </Fold>
      )}

      {comingUp.length + lately.length > 0 && (
        <Fold title={comingUp.length ? "Coming up on agendas" : "Across boards"} id="coming-up" open={open}
          gist={comingUp.length ? count(comingUp.length, "agenda in the next three weeks", "agendas in the next three weeks") : `${count(lately.length, "board", "boards")} in the last 90 days`}>
          {comingUp.length > 0 ? <ComingUp items={comingUp} today={todayIso} />
            : <p className="text-sm text-stone-600">Not on any posted agenda in the next three weeks.</p>}
          {lately.length > 0 && (
            <div className="mt-3"><Elsewhere groups={lately} topicId={topicId} today={todayIso} max={8} label="Lately" /></div>
          )}
          <p className="mt-2 text-xs text-stone-500">Boards that discussed this topic, had it on an agenda or mentioned it in their documents in the last 90 days.</p>
        </Fold>
      )}

      {/* Risks / opportunities / questions */}
      {(risks.length > 0 || opps.length > 0 || questions.length > 0) && (
        <Fold title="Risks, opportunities and questions" id="outlook" open={open}
          gist={[risks.length && count(risks.length, "risk", "risks"), opps.length && count(opps.length, "opportunity", "opportunities"), questions.length && count(questions.length, "open question", "open questions")].filter(Boolean).join(", ")}>
          <div className="grid gap-4 lg:grid-cols-3">
          <Column title="Risks" tone="red" items={risks} research={research} field={data.risks ? "risks" : null} ctx={ctx} />
          <Column title="Opportunities" tone="green" items={opps} research={research} field={data.opportunities ? "opportunities" : null} ctx={ctx} />
          <Column title="Open questions" tone="sky" items={questions} research={research} field="open_questions" ctx={ctx} />
          </div>
        </Fold>
      )}

      {gaps.length > 0 && (
        <Fold title="Questions the record doesn't answer yet" id="unanswered" open={open} gist={count(gaps.length, "question", "questions")}>
          <OpenGaps gaps={gaps} research={research} />
        </Fold>
      )}

      {others.length > 0 && (
        <Fold title="Pictures and plans" id="pictures" open gist={count(others.length, "picture", "pictures")}>
          <PictureStrip pictures={others} from={from} />
        </Fold>
      )}

      {maybe.length > 0 && (
        <Fold title="Possibly related" id="possibly-related" open={open} gist={count(maybe.length, "meeting item", "meeting items")}>
          <p className="mb-2 max-w-2xl text-sm text-stone-600">These items read like this topic but are filed elsewhere. A computer matched the wording; nobody has checked them yet.</p>
          <ul className="divide-y divide-stone-100">
            {maybe.map((m) => (
              <li key={m.ref} className="py-2">
                <Link href={`/meetings/${m.meeting_id}?item=${m.idx}#item-${m.idx}`} className="text-sm font-medium hover:underline">{m.title}</Link>
                <p className="text-xs text-stone-500">{m.board}, {fmtDate(m.date)}</p>
              </li>
            ))}
          </ul>
        </Fold>
      )}

      {warrant.length > 0 && (
        <Fold title="At Town Meeting" id="town-meeting" open={open} gist={count(warrant.length, "article", "articles")}>
          <TmArticleList rows={warrant} />
        </Fold>
      )}

      <Fold title="How we got here" id="timeline" open={open}
        gist={[s?.first_date && `Since ${fmtDate(s.first_date, { month: "short", year: "numeric" })}`, count(fullTimeline.length, "step", "steps"), milestones > 0 && count(milestones, "vote or decision", "votes and decisions")].filter(Boolean).join(", ")}>
        {s && (
          <div aria-label="At a glance" className="mb-4 grid gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 grid-cols-2 lg:grid-cols-4">
            <Tile label="First came up">{s.first_date ? long(s.first_date) : "—"}</Tile>
            <Tile label="Last discussed">{t.items[0] ? long(t.items[0].meeting_date) : "—"}</Tile>
            <Tile label="How much talk">
              <span className="flex items-center gap-3"><Sparkline weekly={s.weekly} heat={s.heat} />
                <span className="text-sm text-stone-600">{s.mentions_30d} in 30 days</span></span>
            </Tile>
            <Tile label={`Where (${s.bodies.length} board${s.bodies.length === 1 ? "" : "s"})`}><BodyBars bodies={s.bodies} /></Tile>
          </div>
        )}
        {story && story.chapters.length > 0 && (
          <div className="mb-6"><StoryChapters story={story} research={research} stageLabels={(roadmap?.stages ?? []).map((x) => x.label)} /></div>
        )}
        {story && <h3 className="mb-2 font-semibold text-stone-900">Every step, meeting by meeting</h3>}
        <TimelineLanes events={fullTimeline.map((e, i) => ({ date: e.date, body: e.body, entry: e.entry, anchor: `tl-${i}` }))} />
        <p className="mb-4 text-sm text-stone-600">
          Every meeting step on this topic, newest first{milestones > 0 ? <>. <span className="font-medium text-stone-800">{milestones} {milestones === 1 ? "vote or decision" : "votes and decisions"}</span> in bold</> : ""}.
        </p>
        <ol className="relative ml-3 space-y-5 border-l border-stone-300 pl-6">
          {(research ? fullTimeline : fullTimeline.slice(0, 6)).map(timelineItem)}
        </ol>
        {editing && <AddContent kind="timeline_event" topicId={topicId} />}
        {!research && (
          <More count={fullTimeline.length - 6} noun="earlier entries">
            <ol className="relative ml-3 space-y-5 border-l border-stone-300 pl-6">{fullTimeline.slice(6).map((e, i) => timelineItem(e, i + 6))}</ol>
          </More>
        )}
      </Fold>

      {(numbers.length > 0 || editorNumbers.length > 0 || editing) && (
        <Fold title="Key numbers" id="key-numbers" open={open}
          gist={s?.headline ? <><span className="font-semibold text-stone-900">{usd(s.headline.value)}</span> {s.headline.label}</> : count(numbers.length + editorNumbers.length, "figure", "figures")}>
          <AmountBars items={numbers.map((n, i) => ({ ...n, anchor: `kn-${i}` })).filter((n) => n.unit === "usd")} />
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {editorNumbers.map((a) => (
              <li key={`e${a.id}`} className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="font-display text-2xl font-semibold text-stone-900">{a.data.is_estimate ? "~" : ""}{unitFmt(a.data.value!, a.data.unit!)}</p>
                <p className="mt-0.5 text-sm text-stone-600">{a.data.label}</p>
                <p className="text-xs text-stone-400">{a.data.is_estimate ? "estimate" : ""}{a.data.is_estimate && a.data.as_of ? " · " : ""}{a.data.as_of ? `as of ${short(a.data.as_of)}` : ""}</p>
                <div className="mt-2"><EditorMark kind="key_number" /></div>
                {research && <CiteLinks cites={a.citations} titles={cites} n={a.data.value} from={from} />}
                {editing && <ContentActions v={values(a)} topicId={topicId} />}
              </li>
            ))}
            {(research ? numbers : numbers.slice(0, 6)).map(numberCard)}
          </ul>
          {!research && (
            <More count={numbers.length - 6} noun="key numbers">
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{numbers.slice(6).map((n, i) => numberCard(n, i + 6))}</ul>
            </More>
          )}
          {editing && <AddContent kind="key_number" topicId={topicId} />}
        </Fold>
      )}

      {/* Sources: the record behind the story, at the bottom */}
      <Fold title="Sources" id="sources" open={open} gist={[shelf.length > 0 && count(shelf.length, "document to read", "documents to read"), "search this topic's record"].filter(Boolean).join(", ")}>
        <div className="max-w-xl">
          <SearchBox hidden={{ topic: t.topic.topic_id }} label={`Search within ${t.topic.title}`}
            placeholder="A name, a place, a dollar figure…" />
        </div>
        <p className="mt-1.5 text-xs text-stone-500">Searches the meetings and documents linked to this topic, every page of them.</p>

        {shelf.length > 0 && (
          <div id="read" className="mt-6 scroll-mt-28">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="BookOpen" size={17} className="text-stone-500" />What to read</h3>
            <p className="mb-3 mt-0.5 text-sm text-stone-600">The whole documents worth opening on this topic{research ? ", best first." : "."}</p>
            <ul className="space-y-4">{shelf.map(shelfItem)}</ul>
          </div>
        )}

        {shared.length > 0 && (
          <div id="also" className="mt-6 scroll-mt-28">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="MapPin" size={17} className="text-stone-500" />Also in the record</h3>
            <p className="mb-2 mt-0.5 text-sm text-stone-600">
              Other meetings that name the same address, warrant article or case number as this topic&rsquo;s own items. Found by matching, not read by AI: check before relying on one.
            </p>
            <ul className="divide-y divide-stone-100">
              {(research ? shared : shared.slice(0, 5)).map((r) => (
                <li key={`${r.meeting_id}-${r.item_idx ?? r.line_no}`} className="py-1.5 text-sm">
                  <span className="mr-2 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">{r.label}</span>
                  <Link href={`/meetings/${r.meeting_id}${r.item_idx != null ? `?item=${r.item_idx}` : "#agenda"}`} className="text-[var(--brand)] hover:underline">{r.title || "Agenda item"}</Link>
                  <span className="ml-2 text-stone-500">{r.board} · {short(r.date)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {docGroups.length > 0 && (research || shelf.length === 0) && (
          <div id="documents" className="mt-6 scroll-mt-28">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Files" size={17} className="text-stone-500" />In the town&apos;s documents</h3>
            <p className="mb-3 mt-0.5 text-sm text-stone-600">Passages about this topic, grouped by document.</p>
            <ul className="space-y-5">{docGroups.slice(0, research ? undefined : 5).map(docGroup)}</ul>
            {!research && (
              <More count={docGroups.length - 5} noun="more documents">
                <ul className="space-y-5">{docGroups.slice(5).map(docGroup)}</ul>
              </More>
            )}
          </div>
        )}
      </Fold>

      {research && s && (
        <Fold title="Why it ranks where it does" id="priority" open gist={isActive(s) ? `#${s.rank}, score ${s.score} of 100` : "not ranked now"}>
          {isActive(s) && (
            <div className="mb-4 rounded-xl border border-stone-200 bg-white p-4">
              <p className="text-sm font-medium text-stone-900">Rank over the last {TRAIL_WEEKS} weeks</p>
              <RankTrail trail={s.trail} wide />
              <p className="mt-1 text-sm text-stone-600"><span className="font-medium text-stone-900">New this week:</span> {weekWords(s)}</p>
              <p className="mt-1 text-xs text-stone-500">Each week is worked out with today&apos;s formula from what was on record by then, among the topics tracked now. Editor&apos;s points and reader interest are left out.</p>
            </div>
          )}
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <ScoreWorking t={s} />
            <p className="mt-3 text-xs text-stone-500">Mentions by board (weight × count):{" "}
              {s.bodies.map((b) => `${b.name} ${b.weight}×${b.n}`).join(" · ")}</p>
          </div>
        </Fold>
      )}

      {(subs.length > 0 || near.length > 0) && (
        <Fold title={subs.length ? "Part of this topic" : `More in ${area?.title ?? "this area"}`} id="related" open={open} gist={count(subs.length + near.length, "topic", "topics")}>
          {subs.length > 0 && <RelatedList rows={subs} />}
          {subs.length > 0 && near.length > 0 && <h3 className="mb-3 mt-8 font-display text-xl font-semibold text-[var(--brand-ink)]">More in {area?.title}</h3>}
          {near.length > 0 && <RelatedList rows={near} />}
          {area && <Link href={`/topics?area=${area.area_id}`} className="mt-3 inline-block text-sm text-[var(--brand)] hover:underline">Every topic in {area.title} →</Link>}
        </Fold>
      )}

      {research && t.items.length > 0 && (
        <Fold title="Every mention in meeting summaries" id="mentions" open gist={count(t.items.length, "item", "items")}>
          <ul className="space-y-2">
            {t.items.map((r, i) => {
              const cat = CATEGORY[r.item.category] ?? CATEGORY.nice;
              return (
                <li key={i} className="text-sm">
                  <Link href={`/meetings/${r.meeting_id}`} className="font-medium hover:underline">{r.item.title}</Link>{" "}
                  <Badge tone={cat.tone}>{cat.label}</Badge>
                  <span className="text-stone-500"> · {r.board}, {fmtDate(r.meeting_date)}</span>
                  {editing && r.ref && <CurateMenu className="mt-1" target={{ target_kind: "mention", topic_id: topicId, ref: r.ref, label: `${r.board}, ${r.meeting_date}: ${r.item.title}` }} />}
                </li>
              );
            })}
          </ul>
        </Fold>
      )}
      </div>

      {editing && <TakenOff curations={curations} />}
      <SimpleFoot research={research} />
    </article>
  );
}

/** What kind of meeting step an entry was (icon + word), with the vote's dots when it was a counted vote. */
function StepTag({ step }: { step: EntryStep }) {
  const k = ENTRY_KIND[step.kind];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600">
      <Icon name={k.icon} size={13} className="text-stone-500" />{k.word}
      {step.vote && <VoteDots vote={step.vote} className="font-normal text-stone-500" />}
    </span>
  );
}

/** A timeline entry from a meeting held after the topic page was last written. */
function FreshTag() {
  return <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-active)]"><Icon name="Sparkles" size={12} />New</span>;
}

/** What the topic is and why it matters (the dossier's first two fields), with their sources in Research. */
function About({ data, brief, ctx, research, bare = false }: {
  data: { what_it_is?: string; why_it_matters?: string }; brief: string | null; ctx: SourceCtx; research: boolean; bare?: boolean;
}) {
  return (
    <>
      {!bare && <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">Catch me up</p>}
      {(data.what_it_is ?? brief) && <p className={`${bare ? "" : "mt-2 md:text-lg"} leading-relaxed text-stone-800`}>
        {data.what_it_is ? <Cited text={data.what_it_is} field="what_it_is" ctx={ctx} plain={!research} /> : brief}</p>}
      {!data.what_it_is && brief && (
        <p className="mt-2 text-sm text-stone-500">The editor added this topic to follow. A fuller summary appears as meetings and documents about it are read.</p>
      )}
      {data.why_it_matters && (
        <p className="mt-4 leading-relaxed text-stone-700"><span className="font-semibold text-stone-900">Why it matters. </span><Cited text={data.why_it_matters} field="why_it_matters" ctx={ctx} plain={!research} /></p>
      )}
      {research && <SourceNotes ctx={ctx} fields={["what_it_is", "why_it_matters"]} className="mt-4" />}
    </>
  );
}

/** For signed-in editors: switch edit mode on and off. */
function EditorBar({ topicId, editing, off }: { topicId: string; editing: boolean; off: number }) {
  const href = `/topics/${encodeURIComponent(topicId)}${editing ? "" : "?edit=1"}`;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-600">
      <Link href={href} className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-800 hover:bg-stone-50">
        <Icon name="PencilLine" size={14} />{editing ? "Done editing" : "Edit this page"}
      </Link>
      <Link href={`/admin/topics/pictures?topic=${encodeURIComponent(topicId)}#add`} className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-800 hover:bg-stone-50">
        <Icon name="Image" size={14} />Add a picture
      </Link>
      <span>{editing
        ? "Edit on a key number, timeline entry, source or document to hide or remove it. Research view (top right) shows every item."
        : `Only editors see this.${off ? ` ${off} item${off === 1 ? "" : "s"} taken off this page.` : ""}`}</span>
    </div>
  );
}

const KIND_LABEL: Record<Curation["target_kind"], string> = { key_number: "Key number", timeline: "Timeline", mention: "Source", document: "Document on the shelf" };

/** Everything an editor took off this page, with who, why and Undo. */
function TakenOff({ curations }: { curations: Curation[] }) {
  return (
    <Section title="Taken off this page">
      {curations.length ? (
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white text-sm">
          {curations.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${c.action === "remove" ? "bg-red-50 text-red-800" : "bg-stone-100 text-stone-700"}`}>
                    <Icon name={c.action === "remove" ? "Trash2" : c.action === "pin" ? "Pin" : "EyeOff"} size={12} />{c.action === "remove" ? "Removed" : c.action === "pin" ? "Pinned" : "Hidden"}
                  </span>
                  <span className="text-xs text-stone-500">{KIND_LABEL[c.target_kind]}</span>
                </p>
                <p className="mt-1 text-stone-800">{c.target_kind === "key_number" && c.payload.value != null
                  ? `${c.payload.unit === "usd" ? usd(c.payload.value) : c.payload.value}${c.label ? ` · ${c.label}` : ""}` : c.label}</p>
                <p className="mt-0.5 text-xs text-stone-500">{c.reason ? `“${c.reason}” · ` : ""}{c.author}, {short(c.created_at)}</p>
              </div>
              <UndoCuration id={c.id} />
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-stone-500">Nothing yet. Hidden items stay in the AI&apos;s summaries; removed ones don&apos;t.</p>}
    </Section>
  );
}

function RelatedList({ rows }: { rows: TopicScore[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((x) => (
        <li key={x.topic_id}>
          <Link href={`/topics/${x.topic_id}`} className="flex h-full flex-col gap-1 rounded-xl border border-stone-200 bg-white p-4 hover:border-stone-300">
            <span><HeatBadge heat={x.heat} /></span>
            <span className="font-medium text-stone-900">{x.title}</span>
            {x.last_date && <span className="text-xs text-stone-500">Last discussed {fmtDate(x.last_date, { month: "short", day: "numeric", year: "numeric" })}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-white px-3 py-2.5 md:px-4 md:py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</p>
      <div className="mt-1 font-medium text-stone-900">{children}</div>
    </div>
  );
}

const TONE = {
  red: { bar: "border-t-red-700", title: "text-red-900", dot: "bg-red-700", icon: "TriangleAlert" as IconName },
  green: { bar: "border-t-emerald-700", title: "text-emerald-900", dot: "bg-emerald-700", icon: "Sprout" as IconName },
  sky: { bar: "border-t-sky-700", title: "text-sky-900", dot: "bg-sky-700", icon: "CircleHelp" as IconName },
};

function Column({ title, tone, items, research, field, ctx }: {
  title: string; tone: keyof typeof TONE; items: string[]; research: boolean;
  /** The page field these items are (null: gathered from meeting items, so no sentence sources). */ field: string | null; ctx: SourceCtx;
}) {
  const c = TONE[tone];
  const line = (x: string, i: number) => (
    <li key={i} className="flex gap-2"><span aria-hidden className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${c.dot}`} />
      <span>{field ? <Cited text={x} field={field} index={i} ctx={ctx} plain={!research} /> : x}</span></li>
  );
  const shown = research ? items : items.slice(0, 3);
  return (
    <div className={`rounded-2xl border border-stone-200 border-t-4 ${c.bar} bg-white p-5`}>
      <h2 className={`flex items-center gap-2 font-display text-xl font-semibold ${c.title}`}><Icon name={c.icon} size={20} />{title}</h2>
      {shown.length ? (
        <ul className="mt-3 space-y-3 text-sm leading-relaxed text-stone-700">
          {shown.map(line)}
        </ul>
      ) : <p className="mt-3 text-sm text-stone-500">None noted yet.</p>}
      {!research && (
        <More count={items.length - shown.length} noun="">
          <ul className="space-y-3 text-sm leading-relaxed text-stone-700">
            {items.slice(shown.length).map((x, i) => line(x, i + shown.length))}
          </ul>
        </More>
      )}
      {research && field && <SourceNotes ctx={ctx} fields={[field]} className="mt-4" />}
    </div>
  );
}

/** An editor item as the edit form's starting values. */
function values(a: EditorItem): ContentValues & { id: number } {
  return {
    id: a.id, kind: a.kind, title: a.title, body: a.body, citations: citeLines(a.citations), feeds_ai: a.feeds_ai,
    label: a.data.label, value: a.data.value, unit: a.data.unit, as_of: a.data.as_of, is_estimate: a.data.is_estimate,
    date: a.data.date, board: a.data.body, also_on: a.also_on,
    doc: a.data.doc, pages: a.data.pages?.map((p) => `${p.page} ${p.caption}`.trim()).join("\n"),
    upload_id: a.data.upload_id, alt: a.data.alt, caption: a.data.caption, credit: a.data.credit,
    form: a.data.form, rows: a.data.rows && [
      ...(a.data.series?.length ? [["Item", ...a.data.series].join("\t")] : []),
      ...a.data.rows.map((r) => [r.label, ...r.values].join("\t")),
    ].join("\n"),
  };
}

const itemHref = (r: ItemRow) => {
  const idx = r.idx ?? Number(r.ref?.split(":")[2] ?? 0);
  return `/meetings/${r.meeting_id}?item=${idx}#item-${idx}`;
};

/**
 * The whole roadmap: the same stages as Home's Five card, one card per stage with the meeting records behind it. It sits
 * folded under PathNow, which shows the current step; a link to a stage (/topics/x#stage-3) opens it (OpenOnHash) and
 * marks the card. Items no stage claims are folded at the end.
 */
function RoadmapView({ steps, round, off, research }: { steps: Step[]; round: string | null; off: ItemRow[]; research: boolean }) {
  const now = steps.find((s) => !s.done) ?? null;
  const pill = (s: Step) => s.done ? <StatusPill kind="done" /> : s === now ? <StatusPill kind="active">Next</StatusPill> : <StatusPill kind="quiet">Later</StatusPill>;
  return (
    <div>
      <p className="-mt-1 mb-3 text-sm text-stone-500">
        {round ? <><span className="font-medium text-stone-700">{round}:</span> the</> : "The"} steps to a decision{research ? ", with the meetings behind each one" : ""}.
      </p>
      <ol className="space-y-3">
        {steps.map((s, i) => {
          const isNow = s === now;
          const rows = s.items ?? [];
          return (
            <li key={i} id={s.anchor} className={`scroll-mt-28 rounded-xl border bg-white p-4 target:border-[var(--brand)] target:ring-2 target:ring-[var(--accent)] ${isNow ? "border-[var(--status-active)]/40" : "border-stone-200"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-display text-base font-semibold text-stone-900">{i + 1}. {s.label}</p>
                <span className="flex items-center gap-2 text-sm text-stone-500">{stepDate(s, true)} {pill(s)}</span>
              </div>
              {s.who && <BodyName name={s.who} className="mt-0.5 text-sm text-stone-600" />}
              <p className="mt-1 text-stone-800">{s.what}</p>
              {research && rows.length > 0 && (
                <details className="group mt-2" open={isNow || rows.length <= 2}>
                  <summary className="cursor-pointer text-sm font-medium text-[var(--brand)] hover:underline">
                    {rows.length} meeting record{rows.length === 1 ? "" : "s"}
                  </summary>
                  <ul className="mt-2 space-y-2 border-l-2 border-stone-200 pl-3 text-sm">
                    {rows.map((r, j) => (
                      <li key={j}>
                        <span className="text-stone-500">{fmtDate(r.meeting_date, { month: "short", day: "numeric", year: "numeric" })} · {r.board}</span>
                        <span className="block text-stone-700">{r.item.decision?.outcome ?? r.item.decision?.next_step ?? r.item.title}</span>
                        <Link href={itemHref(r)} className="text-xs text-[var(--brand)] hover:underline">Meeting record →</Link>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {s.overdue && <p className="mt-1 text-xs text-stone-500">The date has passed; no meeting record of it yet.</p>}
              {rows.length === 0 && !s.done && !s.overdue && <p className="mt-1 text-xs text-stone-500">No meeting has taken this up yet.</p>}
            </li>
          );
        })}
      </ol>
      {research && off.length > 0 && (
        <More count={off.length} noun="" label={`${off.length} other vote${off.length === 1 ? "" : "s"} and step${off.length === 1 ? "" : "s"}, not part of this roadmap (routine business, earlier rounds)`} className="mt-4">
          <ul className="space-y-2 border-l-2 border-stone-200 pl-4 text-sm">
            {off.slice(0, research ? 200 : 40).map((r, i) => (
              <li key={i}>
                <span className="text-stone-500">{fmtDate(r.meeting_date, { month: "short", day: "numeric", year: "numeric" })} · {r.board}</span>
                <span className="block text-stone-600">{r.item.decision?.outcome ?? r.item.decision?.next_step ?? r.item.title}</span>
                <Link href={itemHref(r)} className="text-xs text-[var(--brand)] hover:underline">Meeting record →</Link>
              </li>
            ))}
          </ul>
        </More>
      )}
    </div>
  );
}

/** The steps of a topic with no roadmap: votes taken and decisions ahead, read off its meeting items. */
function StepList({ done, ahead, research }: { done: Step[]; ahead: Step[]; research: boolean }) {
  const shownDone = research ? done : done.slice(-3);
  return (
    <div>
      <p className="-mt-1 mb-3 text-sm text-stone-500">Steps already taken and the ones ahead, from meeting records.</p>
      {!research && done.length > shownDone.length && (
        <More count={done.length - shownDone.length} noun={done.length - shownDone.length === 1 ? "earlier step" : "earlier steps"} className="-mt-1 mb-4">
          <ol className="space-y-2 border-l-2 border-stone-200 pl-4 text-sm">
            {done.slice(0, done.length - shownDone.length).map((p, i) => (
              <li key={i}><span className="text-stone-500">{p.date ? short(p.date) : "Date not set"}{p.who ? ` · ${p.who}` : ""}</span>
                <span className="block text-stone-600">{p.what}</span></li>
            ))}
          </ol>
        </More>
      )}
      <ol className="relative ml-3 border-l-2 border-stone-200">
        {[...shownDone, ...ahead].map((p, i) => {
          const firstAhead = !p.done && (i === shownDone.length);
          return (
            <li key={i} className="relative pb-6 pl-7 last:pb-0">
              {firstAhead && (
                <span className="absolute -left-[3px] -top-3 -translate-x-1/2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--brand-ink)]">Now</span>
              )}
              {/* Done: green check. Next: blue arrow. Later: grey ring. (STATUS in lib/visual.ts) */}
              <span aria-hidden className={`absolute -left-[11px] top-0.5 grid h-5 w-5 place-items-center rounded-full ${
                p.done ? "bg-[var(--status-done)] text-white" : firstAhead ? "bg-[var(--status-active)] text-white" : "border-2 border-[var(--status-quiet)] bg-white"}`}>
                {p.done ? <Icon name="Check" size={12} strokeWidth={3} /> : firstAhead ? <Icon name="ArrowRight" size={12} strokeWidth={3} /> : null}
              </span>
              <p className={`flex flex-wrap items-center gap-x-2 text-sm ${p.done ? "text-stone-500" : "font-semibold text-[var(--brand)]"}`}>
                <span>{p.date ? short(p.date) : "Date not set"}</span>
                {p.who && <BodyName name={p.who} className={p.done ? "font-normal text-stone-500" : "font-medium text-stone-700"} />}
              </p>
              <p className={p.done ? "text-stone-600" : "text-stone-900"}>{p.what}</p>
              {research && p.meeting_id && <Link href={`/meetings/${p.meeting_id}`} className="text-xs text-[var(--brand)] hover:underline">Source meeting →</Link>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
