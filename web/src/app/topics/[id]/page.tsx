import Link from "next/link";
import { ViewBeacon } from "@/components/view-beacon";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SearchBox } from "@/components/search-box";
import { EditorNote, HeatBadge, ScoreHelp, ScoreWorking, Sparkline, TrendTag } from "@/components/priority";
import { nextStep, shortDecider } from "@/components/topic-bits";
import { AreaMark, BodyChain, BodyIcon, BodyName, GoalTag, Icon, StatusPill } from "@/components/visual";
import type { IconName } from "@/lib/visual";
import { Badge, CATEGORY, fmtDate, Loading, Section, usd } from "@/components/ui";
import { getTopic } from "@/lib/dashboard";
import { nextOf, offRoadmap, stepDate, topicPath, type Step } from "@/lib/decision-path";
import type { ItemRow } from "@/lib/dashboard";
import { type Area, getAreas, inArea } from "@/lib/areas";
import { getGoalTitles, getTopicAliases, getTopicRankHistory, getTopicScore, getTopicScores, type TopicScore } from "@/lib/priority";
import { getView } from "@/lib/view";
import { schoolPagesForTopic } from "@/lib/schools";
import { type NumberSource } from "@/lib/source";
import { Source, SourceList } from "@/components/source";
import { More } from "@/components/more";
import { SectionNav } from "@/components/section-nav";
import { SimpleFoot } from "@/components/view";
import { OpenGaps } from "@/components/open-gaps";
import { getGaps } from "@/lib/gaps";
import { ComingUp, Elsewhere } from "@/components/connections";
import { byBoard, getTopicActivity, shiftDay } from "@/lib/activity";
import { DeciderSeats } from "@/components/board-seats";
import { Clamp } from "@/components/clamp";
import { AmountBars, BodyBars, TimelineLanes } from "@/components/topic-visuals";
import { OpenOnHash } from "@/components/open-on-hash";
import { Cited, SourceNotes } from "@/components/cited";
import { sourceCtx, type SourceCtx } from "@/lib/sentence-cites";
import { getEditor } from "@/lib/auth";
import { citeLines, type Cite, type Curation, curationIndex, type EditorItem, getCiteTitles, figure, getCurations, getEditorContent } from "@/lib/curation";
import { CurateMenu, UndoCuration } from "@/components/curate";
import { docTypeWord, getKeyDocuments, type KeyDocument } from "@/lib/reading";
import { docTypeIcon } from "@/lib/visual";
import { AddContent, ContentActions, type ContentValues } from "@/components/editor-content";
import { CiteLinks, EditorCard, EditorMark } from "@/components/editor-blocks";

export default function TopicPage({ params, searchParams }: PageProps<"/topics/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Topic params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const unitFmt = (v: number, unit: string) =>
  unit === "usd" ? usd(v) : unit === "pct" ? `${v}%` : unit === "usd_per_1000" ? `$${v.toFixed(2)} per $1,000` : v.toLocaleString("en-US");

const long = (d: string) => fmtDate(d, { month: "long", day: "numeric", year: "numeric" });
const short = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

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
  const [raw, s, all, goals, view, history, areas, editor, curations, sp] = await Promise.all([getTopic(topicId), getTopicScore(topicId), getTopicScores(),
    getGoalTitles(), getView(), getTopicRankHistory(topicId), getAreas(), getEditor(), getCurations(topicId), searchParams]);
  const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const [added, activity, gaps, shelfAll] = await Promise.all([getEditorContent(topicId), getTopicActivity([topicId], shiftDay(todayIso, -90), shiftDay(todayIso, 21)),
    getGaps({ topicId }), getKeyDocuments(topicId, 10)]);
  const comingUp = activity.filter((a) => a.kind === "agenda" && a.date >= todayIso);
  const lately = byBoard(activity.filter((a) => a.date < todayIso), topicId, todayIso);
  const cites = await getCiteTitles(added);
  if (!raw) notFound();
  // What an editor removed or hid is off the page for everyone (docs/admin-curation-design.md).
  const cur = curationIndex(curations);
  const t = { ...raw, items: raw.items.filter((r) => !cur.mention(r.ref)), docs: raw.docs.filter((d) => !cur.mention(d.ref)) };
  const editing = !!editor && sp.edit === "1";
  const research = view === "research";
  const shelf = shelfAll.slice(0, research ? 10 : 5);
  const data = t.topic?.data ?? {};
  const title = t.topic?.title ?? t.items[0]?.item.topic ?? id;

  const timeline = (t.events.length
    ? t.events.map((e) => ({ date: e.event_date, body: e.body, entry: e.entry, meeting_id: e.meeting_id }))
    : t.items.map((r) => ({ date: r.meeting_date, body: r.board, entry: `${r.item.title}: ${r.item.summary}`, meeting_id: r.meeting_id as number | null })))
    .filter((e) => !cur.event(e.date, e.meeting_id, e.entry));
  const numbers = (data.key_numbers?.length
    ? data.key_numbers.map((k) => ({ label: k.label, unit: k.unit, value: unitFmt(k.value, k.unit), raw: k.value, est: k.is_estimate, as_of: k.as_of, source: k.source ?? null, role: k.role ?? null }))
    : t.items.flatMap((r) => r.item.amounts.map((a) => ({ label: a.label, unit: "usd", value: usd(a.amount_usd), raw: a.amount_usd, est: a.is_estimate, as_of: r.meeting_date as string | null, source: null as NumberSource | null, role: null as string | null }))))
    .filter((n) => !cur.figure(n.unit, n.raw));
  // What the editor added: shown first, marked, never overwritten by AI rewrites.
  const notes = added.filter((a) => a.kind === "summary" || a.kind === "note");
  const slides = added.filter((a) => a.kind === "slides" || a.kind === "chart" || a.kind === "image");
  const editorNumbers = added.filter((a) => a.kind === "key_number");
  const editorEvents = added.filter((a) => a.kind === "timeline_event");
  const fullTimeline = [
    ...timeline.map((e) => ({ ...e, added: null as EditorItem | null })),
    ...editorEvents.map((a) => ({ date: a.data.date!, body: a.data.body ?? null, entry: a.body ?? "", meeting_id: null as number | null, added: a as EditorItem | null })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const from = `/topics/${encodeURIComponent(topicId)}`;
  const ctx = await sourceCtx(data.sources, from);
  const risks = data.risks ?? [...new Set(t.items.flatMap((r) => r.item.risks))];
  const opps = data.opportunities ?? [...new Set(t.items.flatMap((r) => r.item.opportunities))];
  const questions = data.open_questions ?? [];
  const roadmap = data.roadmap?.stages?.length ? data.roadmap : null;
  const path = topicPath(roadmap, t.items, nextStep({ data }), research);
  // With a roadmap, "What happens next" is its next stage, so the box and the rail agree.
  const next = nextOf(path) ?? nextStep({ data });
  const done = path.filter((p) => p.done), ahead = path.filter((p) => !p.done);
  const shownDone = research ? done : done.slice(-3);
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
      <p className="font-display text-2xl font-semibold text-stone-900">{n.est ? "~" : ""}{n.value}</p>
      <p className="mt-0.5 text-sm text-stone-600">{n.label}</p>
      <p className="text-xs text-stone-400">{n.est ? "estimate" : ""}{n.est && n.as_of ? " · " : ""}{n.as_of ? `as of ${short(n.as_of)}` : ""}</p>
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
      <span className="absolute -left-[37px] grid h-6 w-6 place-items-center rounded-full border border-stone-300 bg-white" aria-hidden>
        <BodyIcon name={e.body} size={13} />
      </span>
      <p className="text-sm text-stone-500">{short(e.date)}{e.body ? ` · ${e.body}` : ""}</p>
      <p className="leading-relaxed text-stone-800">{e.entry}</p>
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
  const docsFirst = research ? t.docs : t.docs.filter((d) => d.relevance === "about").slice(0, 5);
  const docItem = (d: (typeof t.docs)[number], i: number) => (
    <li key={i} className="text-sm">
      {d.title && <p className="text-stone-800">{d.title}</p>}
      {d.quote && <blockquote className="mt-1 border-l-2 border-stone-300 pl-3 text-stone-600">&ldquo;{d.quote}&rdquo;</blockquote>}
      <p className="mt-1 text-xs text-stone-500">
        <Source variant="bare" to={d.document_id ? { doc: d.document_id, page: d.page } : { url: d.url, page: d.page }}
          q={d.quote && d.quote.length <= 300 ? d.quote : null} from={from}
          label={<>{d.doc_title ?? "Document"}{d.page ? `, page ${d.page}` : ""}</>} />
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
      <div>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-1.5 text-sm text-stone-500">
          <Link href="/topics" className="hover:underline">Topics</Link>
          {area && <><span aria-hidden>›</span><Link href={`/topics?area=${area.area_id}`} className="inline-flex items-center gap-1.5 hover:underline"><AreaMark area={area} size={20} />{area.title}</Link></>}
          {parent && <><span aria-hidden>›</span><Link href={`/topics/${parent.topic_id}`} className="hover:underline">{parent.title}</Link></>}
          {alsoAreas.length > 0 && <span className="text-stone-400">· also in {alsoAreas.map((a, i) => (
            <span key={a.area_id}>{i ? ", " : ""}<Link href={`/topics?area=${a.area_id}`} className="hover:underline">{a.title}</Link></span>))}</span>}
        </nav>
        {s && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <HeatBadge heat={s.heat} score={research ? s.score : undefined} />
            {research && <span className="text-xs text-stone-500">#{s.rank} of {all.length} topics by priority <ScoreHelp /></span>}
            <TrendTag trend={s.trend} />
            <EditorNote t={s} research={research} />
          </div>
        )}
        <h1 className="mt-2 max-w-4xl font-display text-3xl md:text-4xl font-semibold leading-tight tracking-tight text-[var(--brand-ink)]">{title}</h1>
        {editor && <EditorBar topicId={topicId} editing={editing} off={curations.length} />}
      </div>

      {/* Catch me up */}
      <section className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="rounded-2xl border border-stone-200 bg-white p-5 md:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">Catch me up</p>
          {(data.what_it_is ?? t.topic?.brief) && <p className="mt-2 leading-relaxed text-stone-800 md:text-lg">
            {data.what_it_is ? <Cited text={data.what_it_is} field="what_it_is" ctx={ctx} plain={!research} /> : t.topic?.brief}</p>}
          {!data.what_it_is && t.topic?.brief && (
            <p className="mt-2 text-sm text-stone-500">The editor added this topic to follow. A fuller summary appears as meetings and documents about it are read.</p>
          )}
          {data.why_it_matters && (
            <Clamp lines={3} className="mt-4">
              <p className="leading-relaxed text-stone-700"><span className="font-semibold text-stone-900">Why it matters. </span><Cited text={data.why_it_matters} field="why_it_matters" ctx={ctx} plain={!research} /></p>
            </Clamp>
          )}
          {research && <SourceNotes ctx={ctx} fields={["what_it_is", "why_it_matters"]} className="mt-4" />}
        </div>
        <div className="order-first rounded-2xl bg-[var(--brand)] p-5 text-white md:p-6 lg:order-none">
          {next ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">{next.past ? "Latest step" : "What happens next"}</p>
              {next.date && <p className="mt-2 font-display text-3xl font-semibold">{"month" in next && next.month ? fmtDate(next.date, { month: "long", year: "numeric" }) : fmtDate(next.date, { month: "long", day: "numeric" })}</p>}
              {next.body && <p className="mt-1 text-sm text-white/70">{next.body}</p>}
              <p className="mt-3 leading-relaxed text-white/90">{next.what}</p>
            </>
          ) : (
            <p className="text-white/80">No next step has been announced yet.</p>
          )}
        </div>
      </section>

      {schoolPagesForTopic(topicId).map((l) => (
        <Link key={l.href} href={l.href} className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 hover:border-stone-300">
          <Icon name="FileText" size={18} className="shrink-0 text-[var(--brand)]" />
          <span><span className="block font-semibold text-stone-900">{l.label}</span><span className="text-sm text-stone-600">{l.note}</span></span>
          <Icon name="ChevronRight" size={16} className="ml-auto shrink-0 text-stone-400" />
        </Link>
      ))}

      {/* Status strip */}
      {s && (
        <section aria-label="At a glance" className="grid gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 grid-cols-2 lg:grid-cols-4">
          <Tile label="First came up">{s.first_date ? long(s.first_date) : "—"}</Tile>
          <Tile label="Last discussed">{s.last_date ? long(s.last_date) : "—"}</Tile>
          <Tile label="How much talk">
            <span className="flex items-center gap-3"><Sparkline weekly={s.weekly} heat={s.heat} />
              <span className="text-sm text-stone-600">{s.mentions_30d} in 30 days</span></span>
          </Tile>
          <Tile label={`Where (${s.bodies.length} board${s.bodies.length === 1 ? "" : "s"})`}><BodyBars bodies={s.bodies} /></Tile>
        </section>
      )}
      </div>

      <SectionNav items={[
        ...(comingUp.length + lately.length > 0 ? [{ id: "coming-up", label: "Coming up" }] : []),
        ...(path.length > 0 || data.who_decides ? [{ id: "path", label: "Decision path" }] : []),
        ...(risks.length + opps.length + questions.length > 0 ? [{ id: "outlook", label: "Risks and questions" }] : []),
        ...(shelf.length > 0 ? [{ id: "read", label: "What to read" }] : []),
        ...(gaps.length > 0 ? [{ id: "unanswered", label: "Unanswered" }] : []),
        ...(numbers.length + editorNumbers.length > 0 ? [{ id: "key-numbers", label: "Key numbers" }] : []),
        { id: "timeline", label: "Timeline" },
        ...(t.docs.length > 0 && (research || shelf.length === 0) ? [{ id: "documents", label: "Documents" }] : []),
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

      {comingUp.length + lately.length > 0 && (
        <Section title={comingUp.length ? "Coming up on agendas" : "Across boards"} id="coming-up">
          {comingUp.length > 0 ? <ComingUp items={comingUp} today={todayIso} />
            : <p className="text-sm text-stone-600">Not on any posted agenda in the next three weeks.</p>}
          {lately.length > 0 && (
            <div className="mt-3"><Elsewhere groups={lately} topicId={topicId} today={todayIso} max={8} label="Lately" /></div>
          )}
          <p className="mt-2 text-xs text-stone-500">Boards that discussed this topic, had it on an agenda or mentioned it in their documents in the last 90 days.</p>
        </Section>
      )}

      {/* Decision path */}
      {(path.length > 0 || data.who_decides) && (
        <Section title="The decision path" id="path">
          {data.who_decides && (
            <div className="mb-5 rounded-xl border border-[var(--brand)]/15 bg-sky-50/50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand)]">Who has the final say</p>
              {shortDecider(data.who_decides) && <DeciderSeats names={shortDecider(data.who_decides)!.split(" → ")} size={14} className="mt-1.5 font-medium text-stone-900" />}
              <p className="mt-1 text-sm text-stone-700">{data.who_decides}</p>
            </div>
          )}
          {roadmap ? <RoadmapView steps={path} round={roadmap.round} off={offRoadmap(roadmap, t.items)} research={research} /> : <>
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
          </>}
        </Section>
      )}

      {/* Risks / opportunities / questions */}
      {(risks.length > 0 || opps.length > 0 || questions.length > 0) && (
        <section id="outlook" className="grid scroll-mt-28 gap-4 lg:grid-cols-3">
          <Column title="Risks" tone="red" items={risks} research={research} field={data.risks ? "risks" : null} ctx={ctx} />
          <Column title="Opportunities" tone="green" items={opps} research={research} field={data.opportunities ? "opportunities" : null} ctx={ctx} />
          <Column title="Open questions" tone="sky" items={questions} research={research} field="open_questions" ctx={ctx} />
        </section>
      )}

      {shelf.length > 0 && (
        <Section title="What to read" id="read">
          <p className="mb-3 text-sm text-stone-600">The whole documents worth opening on this topic{research ? ", best first." : "."}</p>
          <ul className="space-y-4">{shelf.map(shelfItem)}</ul>
        </Section>
      )}

      {gaps.length > 0 && (
        <Section title="Questions the record doesn't answer yet" id="unanswered">
          <OpenGaps gaps={gaps} research={research} />
        </Section>
      )}

      {(numbers.length > 0 || editorNumbers.length > 0 || editing) && (
        <Section title="Key numbers" id="key-numbers">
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
        </Section>
      )}

      <Section title="Timeline" id="timeline">
        <TimelineLanes events={fullTimeline.map((e, i) => ({ date: e.date, body: e.body, entry: e.entry, anchor: `tl-${i}` }))} />
        <ol className="relative ml-3 space-y-5 border-l border-stone-300 pl-6">
          {(research ? fullTimeline : fullTimeline.slice(0, 6)).map(timelineItem)}
        </ol>
        {editing && <AddContent kind="timeline_event" topicId={topicId} />}
        {!research && (
          <More count={fullTimeline.length - 6} noun="earlier entries">
            <ol className="relative ml-3 space-y-5 border-l border-stone-300 pl-6">{fullTimeline.slice(6).map((e, i) => timelineItem(e, i + 6))}</ol>
          </More>
        )}
      </Section>

      <Section title="Search this topic's records">
        <div className="max-w-xl">
          <SearchBox hidden={{ topic: t.topic.topic_id }} label={`Search within ${t.topic.title}`}
            placeholder="A name, a place, a dollar figure…" />
        </div>
        <p className="mt-1.5 text-xs text-stone-500">Searches the meetings and documents linked to this topic, every page of them.</p>
      </Section>

      {t.docs.length > 0 && (research || shelf.length === 0) && (
        <Section title="In the town's documents" id="documents">
          <ul className="space-y-4">
            {docsFirst.map(docItem)}
          </ul>
          {!research && (
            <More count={t.docs.length - docsFirst.length} noun="passages">
              <ul className="space-y-4">{t.docs.filter((d) => !docsFirst.includes(d)).map(docItem)}</ul>
            </More>
          )}
        </Section>
      )}

      {research && s && (
        <Section title="How the priority score is worked out">
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <ScoreWorking t={s} />
            <p className="mt-3 text-xs text-stone-500">Mentions by board (weight × count):{" "}
              {s.bodies.map((b) => `${b.name} ${b.weight}×${b.n}`).join(" · ")}</p>
            {history.length > 1 && (
              <p className="mt-1 text-xs text-stone-500">Rank over time:{" "}
                {[90, 60, 30, 7].map((d) => {
                  const day = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
                  const h = [...history].reverse().find((x) => x.day <= day);
                  return h ? `#${h.rank} ${d} days ago` : null;
                }).filter(Boolean).join(" · ")}{" · "}#{s.rank} today</p>
            )}
          </div>
        </Section>
      )}

      {research && s && s.goal_ids.length > 0 && (
        <details className="group rounded-xl border border-stone-200 bg-white px-4 py-3">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded text-xs font-medium text-stone-500 hover:text-stone-800 [&::-webkit-details-marker]:hidden">
            <Icon name="ChevronRight" size={14} className="transition-transform group-open:rotate-90" />
            <Icon name="Target" size={13} />
            May relate to {s.goal_ids.length} Select Board {s.goal_ids.length === 1 ? "goal" : "goals"}
            <span className="text-stone-400 group-open:hidden">· show</span>
            <span className="hidden text-stone-400 group-open:inline">· hide</span>
          </summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {s.goal_ids.map((g) => (
              <Link key={g} href={`/goals#${g}`} className="rounded-full hover:underline">
                <GoalTag>{goals.get(g)?.title ?? g}</GoalTag>
              </Link>
            ))}
          </div>
          <p className="mt-2 text-xs text-stone-400">Matched by AI from meeting records. The Select Board has not reviewed these links.</p>
        </details>
      )}

      {(subs.length > 0 || near.length > 0) && (
        <Section title={subs.length ? "Part of this topic" : `More in ${area?.title ?? "this area"}`}>
          {subs.length > 0 && <RelatedList rows={subs} />}
          {subs.length > 0 && near.length > 0 && <h3 className="mb-3 mt-8 font-display text-xl font-semibold text-[var(--brand-ink)]">More in {area?.title}</h3>}
          {near.length > 0 && <RelatedList rows={near} />}
          {area && <Link href={`/topics?area=${area.area_id}`} className="mt-3 inline-block text-sm text-[var(--brand)] hover:underline">Every topic in {area.title} →</Link>}
        </Section>
      )}

      {research && t.items.length > 0 && (
        <Section title="Every mention in meeting summaries" id="mentions">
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
        </Section>
      )}

      {editing && <TakenOff curations={curations} />}
      <SimpleFoot research={research} />
    </article>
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
 * The roadmap: the same stages as Home's Five card, as a rail you can click, then one card per stage with the meeting
 * records behind it. A rail dot (or a link from Home, /topics/x#stage-3) jumps to its card, which is marked while it
 * is the page's target (OpenOnHash opens it if it is folded). Items no stage claims are folded at the end.
 */
function RoadmapView({ steps, round, off, research }: { steps: Step[]; round: string | null; off: ItemRow[]; research: boolean }) {
  const now = steps.find((s) => !s.done) ?? null;
  const pill = (s: Step) => s.done ? <StatusPill kind="done" /> : s === now ? <StatusPill kind="active">Next</StatusPill> : <StatusPill kind="quiet">Later</StatusPill>;
  return (
    <div>
      <p className="-mt-1 mb-3 text-sm text-stone-500">
        {round ? <><span className="font-medium text-stone-700">{round}:</span> the</> : "The"} steps to a decision{research ? ", from meeting records. Click a step for the meetings behind it" : ""}.
      </p>
      <ol className="mb-5 grid gap-x-1 gap-y-3 rounded-xl border border-stone-200 bg-white p-4" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Roadmap">
        {steps.map((s, i) => {
          const isNow = s === now;
          return (
            <li key={i} className="relative min-w-0">
              {i > 0 && <span aria-hidden className={`absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2 ${s.done || isNow ? "bg-[var(--status-done)]" : "bg-stone-200"}`} style={{ marginRight: 12 }} />}
              <a href={`#${s.anchor}`} className="group relative flex flex-col items-center text-center">
                <span className={`relative z-10 grid h-6 w-6 place-items-center rounded-full border-2${s.done ? "border-[var(--status-done)] bg-[var(--status-done)] text-white"
                  : isNow ? "border-[var(--status-active)] bg-[var(--status-active)] text-white ring-2 ring-[var(--accent)] ring-offset-2" : "border-dashed border-stone-300 bg-white text-stone-500"}`}>
                  {s.done ? <Icon name="Check" size={13} strokeWidth={3} /> : isNow ? <Icon name="ArrowRight" size={13} strokeWidth={3} /> : <BodyIcon name={s.who} size={12} className="" />}
                </span>
                <span className={`mt-1.5 line-clamp-2 text-xs leading-snug group-hover:underline sm:text-[13px] ${isNow ? "font-semibold text-[var(--brand)]" : s.done ? "text-stone-600" : "text-stone-700"}`}>{s.label}</span>
                <span className="text-[11px] text-stone-500">{stepDate(s)}</span>
              </a>
            </li>
          );
        })}
      </ol>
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
