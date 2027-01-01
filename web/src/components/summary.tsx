import type { MeetingSummary, SummaryItem } from "@/lib/data";
import { Hl, Mark } from "@/lib/highlight";
import { Icon, IconHeading, MoneyTag, StatusPill, VoteDots } from "./visual";
import { CorrectionNotes } from "./correction-notes";
import type { IconName } from "@/lib/visual";
import { TimeByTopic, WhoSpoke } from "./meeting-time";
import { topicMinutes, type ItemVoices, type WhoData } from "@/lib/speaking";

/** "0:02:06" → "2:06"; "1:11:30" stays. */
const clock = (t: string) => t.replace(/^0:0?(?=\d:)/, "").replace(/^0:(?=\d\d:)/, "");
/** Drop a trailing period so "Decided: … ." never doubles up. */
const stop = (t: string) => t.trim().replace(/[.\s]+$/, "");
import { dayOf, tidy } from "@/lib/dates";

/** What kind of item it is: identity, so an icon and a pale tint, never a status color (docs/visual-language.md).
 *  "Good to know" is the default and gets no chip: a label on every item says nothing. */
const CATEGORY: Record<string, { label: string; cls: string; icon: IconName } | null> = {
  must_know: { label: "Must know", cls: "bg-[var(--brand)]/10 text-[var(--brand-ink)] font-medium", icon: "Target" },
  money: { label: "Money", cls: "bg-stone-100 text-stone-800", icon: "Banknote" },
  attention: { label: "Being discussed", cls: "bg-stone-100 text-stone-700", icon: "MessagesSquare" },
  nice: null,
};

const usd = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(n % 1_000_000 ? 2 : 0)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${n}`;

import { seekLink, toSeconds } from "@/lib/video";
import type { ItemDiscussion } from "@/lib/discussion";
import { ItemDiscussionView } from "./item-discussion";

export function Badge({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs ${className}`}>{children}</span>;
}

function Paragraphs({ text }: { text: string }) {
  // detailed_summary is light Markdown; render paragraphs and bullet lines without a Markdown library.
  return (
    <>
      {text.split(/\n{2,}/).map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*[-*] /.test(l)))
          return (
            <ul key={i} className="list-disc pl-5">
              {lines.map((l, j) => <li key={j}>{l.replace(/^\s*[-*] /, "").replace(/\*\*/g, "")}</li>)}
            </ul>
          );
        return <p key={i}>{block.replace(/\*\*/g, "").replace(/^#+\s*/gm, "")}</p>;
      })}
    </>
  );
}

/** A figure the reader came to check (from a topic page's key numbers): the item that prints it, and the number. */
export type Focus = { item: number; n: number };

/** " (Select Board, by Jan 5)": who decides and by when. Names the body only when the sentence doesn't already
 *  ("…ABCC approval is still needed"). Empty when there is neither. */
function nextSuffix(d: SummaryItem["decision"]) {
  const body = d.decided_by_body && !(d.next_step ?? "").toLowerCase().includes(d.decided_by_body.replace(/\s*\(.*\)$/, "").toLowerCase().replace(/^(the |state )/, ""))
    ? d.decided_by_body : null;
  const parts = [body, d.decide_by ? `by ${dayOf(d.decide_by)}` : null].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

/** "4-1-0. The minutes say …" → "4-1-0"; the item card keeps the whole note. */
const voteCount = (v: string | null) => (v ? /^\s*(\d+\s*[-–]\s*\d+(?:\s*[-–]\s*\d+)?)/.exec(v)?.[1].replace(/\s+/g, "") ?? null : null);

/** What comes back after the meeting: scheduled or discussed with a next step or a date. */
const comingBack = (it: SummaryItem) => ["scheduled", "discussed"].includes(it.decision.status) && !!(it.decision.next_step || it.decision.decide_by);

/** The "Still open after this meeting" lists, so the page's section nav and the Glance link agree with the view. */
function openAfter(s: MeetingSummary) {
  const live = s.items.map((it, i) => ({ it, i })).filter((x) => !x.it.editor_removed);
  const back = live.filter((x) => comingBack(x.it))
    .sort((a, b) => (a.it.decision.decide_by ?? "9999").localeCompare(b.it.decision.decide_by ?? "9999"));
  const off = live.filter((x) => x.it.decision.status === "deferred");
  return { back, off, questions: s.open_questions };
}
export function hasStillOpen(s: MeetingSummary) {
  const o = openAfter(s);
  return o.back.length + o.off.length + o.questions.length > 0;
}

function Item({ it, videoId, id, n, controls, num, extra, topicHref, research, voices, discussion }: { research: boolean; voices?: ItemVoices; discussion?: ItemDiscussion; it: SummaryItem; videoId: string | null; id: string; n: number | null; controls?: React.ReactNode; num?: number; extra?: React.ReactNode; topicHref?: string | null }) {
  if (it.editor_removed) {
    // Kept as a stub, so item numbers (and links to them) stay put.
    return (
      <li id={id} className="scroll-mt-24 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-4 py-2.5 text-sm text-stone-500">
        <span className="inline-flex items-center gap-1.5"><Icon name="Trash2" size={13} />Removed by the editor: {it.editor_removed.reason}</span>
        {controls && <div className="mt-2">{controls}</div>}
      </li>
    );
  }
  const cat = CATEGORY[it.category] ?? null;
  const d = it.decision;
  return (
    <li id={id} className={`scroll-mt-24 rounded-lg border bg-white p-4 ${n != null ? "border-amber-400 ring-2 ring-amber-200" : "border-stone-200"}`}>
      <div className="flex flex-wrap items-center gap-2">
        {num != null && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--brand)]/10 px-1 text-[11px] font-semibold tabular-nums text-[var(--brand-ink)]" aria-hidden>{num}</span>}
        <h3 className="font-medium">{it.title}</h3>
        {cat && (research || it.category === "must_know") && <Badge className={`inline-flex items-center gap-1 ${cat.cls}`}><Icon name={cat.icon} size={12} />{cat.label}</Badge>}
        {research && it.tax_impact.level !== "none" && it.tax_impact.level !== "unknown" && <MoneyTag>tax impact: {it.tax_impact.level}</MoneyTag>}
        {d.status === "voted" && <StatusPill kind="done">voted</StatusPill>}
      </div>
      <p className="mt-1 text-sm text-stone-700"><Hl text={tidy(it.summary)} n={n} /></p>
      {it.amounts.length > 0 && (
        <p className="mt-2 text-sm">
          {/* Simple shows two, plus the one a reader followed a link to. */}
          {(research ? it.amounts : it.amounts.filter((a, i) => i < 2 || (n != null && Math.abs(a.amount_usd - n) < 0.5))).map((a, i) => (
            <span key={i} className="mr-4">
              {n != null && Math.abs(a.amount_usd - n) < 0.5
                ? <Mark><strong>{a.is_estimate ? "~" : ""}{usd(a.amount_usd)}</strong></Mark>
                : <strong>{a.is_estimate ? "~" : ""}{usd(a.amount_usd)}</strong>} {tidy(a.label)}{a.is_estimate ? " (estimate)" : ""}
            </span>
          ))}
        </p>
      )}
      {d.vote && (research
        ? <p className="mt-2 text-sm text-stone-500"><VoteDots vote={d.vote} /></p>
        : voteCount(d.vote) && <p className="mt-2 text-sm tabular-nums text-stone-500">Vote {voteCount(d.vote)}</p>)}
      {(d.outcome || d.next_step || (research && it.risks.length > 0)) && (
        <dl className="mt-2 space-y-1 text-sm text-stone-700">
          {d.outcome && (
            <div className="flex gap-2">
              <dt className="flex w-[4.5rem] shrink-0 items-center gap-1 font-medium text-stone-900"><Icon name="Gavel" size={13} className="text-stone-500" />Decided</dt>
              <dd>{stop(tidy(d.outcome))}.</dd>
            </div>
          )}
          {d.next_step && (
            <div className="flex gap-2">
              <dt className="flex w-[4.5rem] shrink-0 items-center gap-1 font-medium text-stone-900"><Icon name="ArrowRight" size={13} className="text-stone-500" />Next</dt>
              <dd>{stop(tidy(d.next_step))}{nextSuffix(d)}.</dd>
            </div>
          )}
          {research && it.risks.length > 0 && (
            <div className="flex gap-2">
              <dt className="flex w-[4.5rem] shrink-0 items-center gap-1 font-medium text-stone-900"><Icon name="TriangleAlert" size={13} className="text-stone-500" />Risks</dt>
              <dd>{it.risks.slice(0, 2).map((r) => `${stop(tidy(r))}.`).join(" ")}</dd>
            </div>
          )}
        </dl>
      )}
      {discussion && <ItemDiscussionView d={discussion} research={research} videoId={discussion.video_id ?? videoId} />}
      {voices && (voices.voices.length > 0 || voices.others) && (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-stone-700">
          <Icon name="Users" size={13} className="shrink-0 text-stone-500" /><span className="font-medium text-stone-900">Main voices:</span>
          <span>{voices.voices.map((v) => {
            const bits = [v.role, research ? `${Math.max(1, Math.round(v.seconds / 60))} min` : null].filter(Boolean);
            return bits.length ? `${v.name} (${bits.join(", ")})` : v.name;
          }).join("; ")}
            {voices.others && (voices.voices.length ? " and others" : "Others, not yet identified")}</span>
        </p>
      )}
      {research && it.tax_impact.note && <p className="mt-1 text-xs text-stone-500">{it.tax_impact.note}</p>}
      {/* Time links play the video in the page (components/meeting-video.tsx); Simple gets one, Research up to five. */}
      {videoId && it.transcript_times.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          {research && <span className="mr-0.5 text-stone-500">Watch it:</span>}
          {(research ? it.transcript_times.slice(0, 5) : it.transcript_times.slice(0, 1)).map((t) => (
            <a key={t} {...seekLink(videoId, toSeconds(t))}
              title={`Plays the meeting video at ${clock(t)}`}
              className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2 py-0.5 tabular-nums text-stone-700 hover:border-[var(--brand)] hover:text-[var(--brand)]">
              <Icon name="Play" size={12} />{research ? clock(t) : `Watch this part (${clock(t)})`}
            </a>
          ))}
        </p>
      )}
      {topicHref && <p className="mt-2 text-xs"><a href={topicHref} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="Tag" size={12} />Topic page →</a></p>}
      {research && extra && <div className="mt-2">{extra}</div>}
      {research && <CorrectionNotes notes={it.editor_corrections} />}
      {controls && <div className="mt-2">{controls}</div>}
    </li>
  );
}

/** The topic a summary item belongs to once aliases are resolved (the meeting page fills this in). */
export type TopicOf = Record<number, { id: string; title: string; href: string | null }>;

export function SummaryView({ s, videoId, credit, focus, controls, deadlineControls, extras, topicOf, research, endSec, voices, who, afterSummary, afterOutcomes, discussions }: {
  /** Research shows everything; Simple leaves out sources, timestamps, caveats and extra detail (docs/visual-language.md §9). */ research: boolean;
  s: MeetingSummary; videoId: string | null; credit: string; focus?: Focus | null;
  /** More per item index, under the item (the meeting page's Elsewhere chips). */ extras?: Record<number, React.ReactNode>;
  /** Editor controls per item index (the meeting page in edit mode). */ controls?: Record<number, React.ReactNode>;
  /** The same for each deadline, by its place in s.deadlines. */ deadlineControls?: React.ReactNode[];
  /** Topic (after aliasing) per item index, to group "What happened" by topic. */ topicOf?: TopicOf;
  /** Meeting length in seconds (the transcript's), for the last item's share of time. */ endSec?: number;
  /** Main voices per item index (enhanced transcripts with speakers only). */ voices?: Record<number, ItemVoices>;
  /** What was argued on each item and why (discussion notes, lib/discussion.ts), by item index. */ discussions?: Record<number, ItemDiscussion>;
  /** Whole-meeting speaking time (enhanced transcripts with speakers only; Research). */ who?: WhoData | null;
  /** Between the summary and the outcomes (the meeting page's video). */ afterSummary?: React.ReactNode;
  /** Right under the outcomes, before time and the item list (a Town Meeting's article by article). */ afterOutcomes?: React.ReactNode;
}) {
  const live = s.items.map((it, i) => ({ it, i })).filter((x) => !x.it.editor_removed);
  const decided = live.filter((x) => x.it.decision.status === "voted");
  // The largest figure of each item, top three items: one item's several figures would crowd out the others.
  const money = live.filter((x) => x.it.amounts.length > 0)
    .map((x) => ({ a: x.it.amounts.reduce((p, q) => (q.amount_usd > p.amount_usd ? q : p)), i: x.i, title: x.it.title }))
    .sort((p, q) => q.a.amount_usd - p.a.amount_usd).slice(0, 3);
  const open = openAfter(s);
  const showOpen = hasStillOpen(s);
  const byDate = s.deadlines.map((d, at) => ({ ...d, at })).sort((p, q) => (p.date ?? "9999").localeCompare(q.date ?? "9999"));
  // Simple: only what has a date, soonest five ("what's next and when").
  // The soonest two dated next steps, repeated under the outcomes; the full list stays under "What's next".
  const next = byDate.filter((d) => d.date).slice(0, 2);
  const deadlines = research || deadlineControls ? byDate : byDate.filter((d) => d.date).slice(0, 5);

  // Groups in meeting order (each group sits where its first item is). Every item keeps its own index, so
  // #item-N links, ?item=N deep links and the video bar still land on it. Removed stubs stay in place in their group.
  const groups: { key: string; title: string; href: string | null; idx: number[] }[] = [];
  s.items.forEach((it, i) => {
    const t = topicOf?.[i] ?? { id: it.topic_id, title: it.topic, href: null };
    const key = t.id || `item-${i}`;
    const g = groups.find((x) => x.key === key);
    if (g) g.idx.push(i); else groups.push({ key, title: t.title || it.topic, href: t.href, idx: [i] });
  });
  const renderItem = (i: number, topicHref?: string | null) => (
    <Item key={i} research={research} it={s.items[i]} videoId={videoId} id={`item-${i}`} num={i + 1} n={focus?.item === i ? focus.n : null}
      voices={voices?.[i]} discussion={discussions?.[i]} controls={controls?.[i]} extra={extras?.[i]} topicHref={topicHref} />
  );

  return (
    <section className="space-y-5">
      <div className="rounded-lg border-l-4 border-[var(--brand)] bg-white p-4">
        {/* The news headline is the page title (meeting page header); the older sentence headline shows here only where there is none. */}
        {!s.news_headline && <p className="text-lg font-medium leading-snug">{s.headline}</p>}
        <p className={`${s.news_headline ? "" : "mt-2 "}leading-relaxed text-stone-700`}>{s.summary}</p>
        <FullSummary text={s.detailed_summary} />
        <p className="mt-3 text-xs text-stone-400">{research ? credit : "Written by AI from the meeting video and documents; may contain errors."}</p>
      </div>

      {afterSummary}

      {live.length > 0 && (
        <div id="outcomes" className="scroll-mt-28 rounded-lg border border-stone-200 bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-stone-100 pb-3">
            <IconHeading icon="Gavel" className="text-lg text-[var(--brand)]">What came out of it</IconHeading>
            <GlanceStats s={s} stillOpen={showOpen} />
          </div>
          <div className={money.length > 0 ? "grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}>
          {decided.length > 0 ? (
            <div>
              <p className="mb-1 text-sm font-medium text-stone-900">Decided</p>
              {/* The outcome box is a digest, not a second item list: main votes get their outcome and count,
                  routine ones ("good to know": minutes, appointments, licenses) fold into one line. */}
              <ul className="space-y-2 text-sm">
                {decided.filter((x) => x.it.category !== "nice").map(({ it, i }) => (
                  <li key={i}>
                    <a href={`#item-${i}`} className="font-medium hover:underline">{it.title}</a>
                    {it.decision.outcome && <span className="text-stone-700">: {stop(tidy(it.decision.outcome))}.</span>}
                    {voteCount(it.decision.vote) && <span className="ml-2 whitespace-nowrap tabular-nums text-stone-500">{voteCount(it.decision.vote)}</span>}
                  </li>
                ))}
              </ul>
              {decided.some((x) => x.it.category === "nice") && (
                <p className="mt-2 text-sm text-stone-600">
                  <span className="font-medium text-stone-800">Also voted: </span>
                  {decided.filter((x) => x.it.category === "nice").map(({ it, i }, k) => (
                    <span key={i}>{k > 0 && " · "}<a href={`#item-${i}`} className="hover:underline">{it.title}</a></span>
                  ))}
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-stone-700">No votes at this meeting: it was discussion and updates.</p>
          )}
          {money.length > 0 && (
            <div className="border-t border-stone-100 pt-3 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <p className="mb-1 flex items-center gap-1.5 text-sm font-medium text-stone-900"><Icon name="Banknote" size={14} className="text-stone-500" />Money</p>
              <ul className="space-y-0.5 text-sm text-stone-700">
                {money.map((m, k) => (
                  <li key={k}><strong className="text-stone-900">{m.a.is_estimate ? "~" : ""}{usd(m.a.amount_usd)}</strong> {tidy(m.a.label)}{" "}
                    <a href={`#item-${m.i}`} className="text-stone-500 hover:underline">({m.title})</a></li>
                ))}
              </ul>
            </div>
          )}
          </div>
          {next.length > 0 && (
            <p className="mt-3 flex flex-wrap items-baseline gap-x-2 border-t border-stone-100 pt-3 text-sm text-stone-700">
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-900"><Icon name="CalendarDays" size={14} className="text-stone-500" />Next:</span>
              {next.map((d, i) => <span key={i}><strong>{dayOf(d.date as string)}</strong> {tidy(d.what)}{i < next.length - 1 ? " ·" : ""}</span>)}
              <a href="#details" className="text-stone-500 hover:underline">all dates</a>
            </p>
          )}
        </div>
      )}

      {afterOutcomes}

      {showOpen && (
        <div id="open-after" className="scroll-mt-28 space-y-3 rounded-lg border border-stone-200 bg-white p-4">
          <IconHeading icon="Hourglass" className="text-lg text-[var(--brand)]">Still open after this meeting</IconHeading>
          {open.back.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-sm font-medium text-stone-900"><Icon name="ArrowRight" size={14} className="text-stone-500" />Coming back</p>
              <ul className="space-y-1.5 text-sm text-stone-700">
                {open.back.map(({ it, i }) => (
                  <li key={i}>
                    <a href={`#item-${i}`} className="font-medium text-stone-900 hover:underline">{it.title}</a>
                    {it.decision.next_step
                      ? <>: {stop(tidy(it.decision.next_step))}{nextSuffix(it.decision)}.</>
                      : nextSuffix(it.decision) && <>{nextSuffix(it.decision)}</>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {open.off.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-sm font-medium text-stone-900"><Icon name="Pause" size={14} className="text-stone-500" />Put off</p>
              <ul className="space-y-1.5 text-sm text-stone-700">
                {open.off.map(({ it, i }) => (
                  <li key={i}>
                    <a href={`#item-${i}`} className="font-medium text-stone-900 hover:underline">{it.title}</a>
                    {it.decision.next_step && <>: {stop(tidy(it.decision.next_step))}.</>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {open.questions.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-sm font-medium text-stone-900"><Icon name="CircleHelp" size={14} className="text-stone-500" />Questions nobody answered yet</p>
              <ul className="list-disc pl-5 text-sm text-stone-700">{(research ? open.questions : open.questions.slice(0, 3)).map((q, i) => <li key={i}>{q}</li>)}</ul>
            </div>
          )}
        </div>
      )}

      {s.items.length > 0 && (
        <div id="happened" className="scroll-mt-28">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold text-[var(--brand)]"><Icon name="ListChecks" size={19} />What happened</h2>
          <div className="space-y-5">
            {groups.map((g) => {
              // A header only where it groups something; a lone item gets a link to its topic page inside the card.
              const many = g.idx.length > 1;
              return (
                <div key={g.key}>
                  {many && (
                    <p className="mb-2 flex items-center gap-2 text-sm font-medium text-stone-900">
                      <Icon name="Tag" size={14} className="text-stone-500" />
                      {g.href ? <a href={g.href} className="hover:underline">{g.title}</a> : g.title}
                      <span className="font-normal text-stone-500">{g.idx.length} items</span>
                    </p>
                  )}
                  <ul className={`space-y-3 ${many ? "border-l-2 border-stone-200 pl-3" : ""}`}>{g.idx.map((i) => renderItem(i, many ? null : g.href))}</ul>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <TimeByTopic id="time" topics={topicMinutes(s.items, topicOf, endSec)} research={research}
        lead={research ? <VideoBar s={s} /> : undefined} />

      <div id="details" className="grid scroll-mt-28 gap-4 sm:grid-cols-2">
        {deadlines.length > 0 && (
          <div>
            <IconHeading icon="CalendarDays" className="mb-1">What&apos;s next</IconHeading>
            <ul className="text-sm">
              {deadlines.map((d, i) => (
                <li key={i}><strong>{d.date ? dayOf(d.date) : "Date not set"}</strong> {tidy(d.what)}{d.body ? ` (${d.body})` : ""}
                  {research && <CorrectionNotes notes={d.editor_corrections} />}
                  {deadlineControls?.[d.at]}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <IconHeading icon="MessagesSquare" className="mb-1">Public comment</IconHeading>
          <p className="text-sm">
            {s.public_comment.count === 0 ? "No one spoke." : `${s.public_comment.count} ${s.public_comment.count === 1 ? "person" : "people"} spoke`}
            {s.public_comment.themes.length > 0 && `: ${s.public_comment.themes.join("; ")}`}
          </p>
        </div>
        {research && who && (who.named.length > 0 || who.unknownCount > 0) ? <WhoSpoke who={who} /> : research && s.people.length > 0 && (
          <div>
            <IconHeading icon="Users" className="mb-1">Who was involved</IconHeading>
            <ul className="text-sm">
              {s.people.map((p, i) => (
                <li key={i}>{p.name}{p.name_confidence !== "confirmed" && <span className="text-stone-400"> (spelling {p.name_confidence})</span>} — {p.role}</li>
              ))}
            </ul>
          </div>
        )}
        {s.volunteer_opportunities.length > 0 && (
          <div>
            <IconHeading icon="HeartHandshake" className="mb-1">Ways to help</IconHeading>
            <ul className="list-disc pl-5 text-sm">{s.volunteer_opportunities.map((v, i) => <li key={i}>{v}</li>)}</ul>
          </div>
        )}
      </div>

      {research && s.caveats.length > 0 && (
        <p className="text-xs text-stone-500">Caveats: {s.caveats.join(" ")}</p>
      )}
    </section>
  );
}

/**
 * The meeting at a glance: how many items, votes, money and what's still to decide. Every count is a shortcut to
 * items listed below, so nothing here is only here. Sits in the "What came out of it" card's header.
 */
function GlanceStats({ s, stillOpen }: { s: MeetingSummary; stillOpen: boolean }) {
  const items = s.items.map((it, i) => ({ it, i })).filter((x) => !x.it.editor_removed);
  if (items.length < 2) return null;
  const voted = items.filter((x) => x.it.decision.status === "voted");
  const money = items.filter((x) => x.it.amounts.length > 0);
  const ahead = items.filter((x) => comingBack(x.it));
  const jump = (list: { i: number }[]) => (list.length ? `#item-${list[0].i}` : undefined);
  const stat = (icon: IconName, n: number, word: string, href?: string) => {
    const body = <><Icon name={icon} size={14} className="text-stone-500" /><span className="font-display text-lg font-semibold tabular-nums text-stone-900">{n}</span><span className="text-sm text-stone-600">{word}</span></>;
    return href && n ? <a href={href} className="flex items-center gap-1.5 hover:underline">{body}</a> : <span className="flex items-center gap-1.5">{body}</span>;
  };
  return (
    <div aria-label="This meeting at a glance" className="flex flex-wrap gap-x-5 gap-y-1">
      {stat("ListChecks", items.length, items.length === 1 ? "item" : "items", "#happened")}
      {stat("Gavel", voted.length, voted.length === 1 ? "vote" : "votes", jump(voted))}
      {stat("Banknote", money.length, "with money", jump(money))}
      {stat("ArrowRight", ahead.length, "still to decide", stillOpen ? "#open-after" : jump(ahead))}
    </div>
  );
}

/** Where each item first comes up in the video: a bar with one numbered segment per item; a segment jumps to the item. */
function VideoBar({ s }: { s: MeetingSummary }) {
  const items = s.items.map((it, i) => ({ it, i })).filter((x) => !x.it.editor_removed);
  const first = (x: { it: SummaryItem }) => Math.min(...x.it.transcript_times.map(toSeconds).filter((t) => t > 0));
  const timed = items.map((x) => ({ ...x, at: x.it.transcript_times.length ? first(x) : Infinity }))
    .filter((x) => Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  const end = Math.max(0, ...items.flatMap((x) => x.it.transcript_times.map(toSeconds)));
  if (timed.length < 2 || end <= 0) return null;
  return (
    <div>
      <p className="mb-1 flex items-center gap-1.5 text-xs text-stone-500"><Icon name="Video" size={12} />Where each item first comes up in the video ({clock(fmtClock(end))} long). Tap a number to jump to the item.</p>
      {/* Flex, not absolute positions: each segment grows with its length but keeps a tappable minimum width. */}
      <div className="flex h-7 overflow-hidden rounded-md bg-stone-100">
        {timed[0].at > 0 && <span aria-hidden style={{ flexGrow: timed[0].at, flexBasis: 0 }} />}
        {timed.map((x, k) => {
          const from = x.at, to = k + 1 < timed.length ? timed[k + 1].at : end;
          return (
            <a key={x.i} href={`#item-${x.i}`} title={`${x.i + 1}. ${x.it.title} (${clock(fmtClock(from))})`}
              aria-label={`Item ${x.i + 1}, ${x.it.title}, at ${clock(fmtClock(from))}`}
              style={{ flexGrow: Math.max(to - from, 1), flexBasis: 0 }}
              className={`grid min-w-6 place-items-center border-r border-white text-[11px] font-semibold tabular-nums text-white hover:brightness-110 ${k % 2 ? "bg-[var(--brand)]/75" : "bg-[var(--brand)]"}`}>
              {x.i + 1}
            </a>
          );
        })}
      </div>
      <div className="mt-0.5 flex justify-between text-[11px] tabular-nums text-stone-400" aria-hidden><span>0:00</span><span>{clock(fmtClock(end))}</span></div>
    </div>
  );
}

/**
 * The full write-up (detailed_summary) under the short summary, closed until asked for. Its "**Part.** text" blocks
 * become one titled part each; the closed line lists the parts so a reader sees what's inside.
 */
function FullSummary({ text }: { text: string }) {
  const parts = summaryParts(text);
  if (!parts.length) return null;
  const titles = parts.map((p) => p.title).filter((t): t is string => !!t);
  return (
    <details className="group mt-3 border-t border-stone-100 pt-3">
      <summary className="flex cursor-pointer list-none items-start gap-1.5 text-sm [&::-webkit-details-marker]:hidden">
        <Icon name="ChevronRight" size={16} className="mt-0.5 shrink-0 text-[var(--brand)] transition-transform group-open:rotate-90" />
        <span>
          <span className="font-medium text-[var(--brand)] group-open:hidden">Read the full summary</span>
          <span className="hidden font-medium text-[var(--brand)] group-open:inline">Hide the full summary</span>
          {titles.length > 1 && <span className="text-stone-500 group-open:hidden">: {titles.join(" · ")}</span>}
        </span>
      </summary>
      <div className="mt-3 max-w-3xl space-y-4 text-sm leading-relaxed text-stone-700">
        {parts.map((p, i) => (
          <div key={i}>
            {p.title && <h3 className="mb-1 font-semibold text-stone-900">{p.title}</h3>}
            <div className="space-y-2"><Paragraphs text={p.body} /></div>
          </div>
        ))}
      </div>
    </details>
  );
}

/** "**Governance study.** Bill Keegan …" → { title: "Governance study", body: "Bill Keegan …" }; untitled blocks join the part before. */
function summaryParts(text: string) {
  const parts: { title: string | null; body: string }[] = [];
  for (const block of (text ?? "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)) {
    // A part title is bold at the start of a block ending in a period or colon, or a bold line on its own.
    const m = /^\*\*([^*\n]{2,90}?[.:])\*\*[ \t]*\n?|^\*\*([^*\n]{2,90})\*\*[ \t]*\n/.exec(block);
    if (m) parts.push({ title: (m[1] ?? m[2]).trim().replace(/[.:]$/, ""), body: block.slice(m[0].length).trim() });
    else if (parts.length) parts[parts.length - 1].body += `\n\n${block}`;
    else parts.push({ title: null, body: block });
  }
  return parts.filter((p) => p.body || p.title);
}

const fmtClock = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
