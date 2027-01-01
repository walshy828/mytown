import type { ItemDiscussion, Stance } from "@/lib/discussion";
import type { IconName } from "@/lib/visual";
import { seekLink, toSeconds } from "@/lib/video";
import { Icon, StatusPill } from "./visual";

/**
 * "The discussion" under a meeting-summary item: consensus, who argued what and why, the reasons for the outcome,
 * public comment themes (residents never named) and what was left open. Simple: the consensus, the reason for the
 * outcome, one point each way and the public line. Research: every point with its quote and time link.
 * Data: lib/discussion.ts. Design: docs/topic-story-design.md §3.5.
 */

const STANCE: Record<Stance, { icon: IconName; word: string }> = {
  for: { icon: "Check", word: "For" },
  against: { icon: "X", word: "Against" },
  concern: { icon: "TriangleAlert", word: "Concern" },
  question: { icon: "CircleHelp", word: "Question" },
  neutral: { icon: "Minus", word: "Explained" },
};

/** Agreement is shown with a status glyph and a word: all agreed (done), most agreed, split (needs attention), unclear. */
function ConsensusPill({ c }: { c: ItemDiscussion["consensus"] }) {
  if (c === "unanimous") return <StatusPill kind="done">All agreed</StatusPill>;
  if (c === "broad") return <StatusPill kind="done" icon="Users">Broad agreement</StatusPill>;
  if (c === "split") return <StatusPill kind="attention" icon="Scale">Split</StatusPill>;
  return <StatusPill kind="quiet">Unclear</StatusPill>;
}

function Time({ t, videoId }: { t: string | null; videoId: string | null }) {
  if (!t || !videoId) return null;
  const label = t.replace(/^0:0?(?=\d:)/, "").replace(/^0:(?=\d\d:)/, "");
  return (
    <a {...seekLink(videoId, toSeconds(t))} title={`Plays the meeting video at ${label}`}
      className="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap text-xs tabular-nums text-[var(--brand)] hover:underline">
      <Icon name="Play" size={11} />{label}
    </a>
  );
}

function Quote({ q, show }: { q: string; show: boolean }) {
  return show ? <blockquote className="mt-0.5 border-l-2 border-stone-200 pl-2 text-xs text-stone-500">&ldquo;{q}&rdquo;</blockquote> : null;
}

export function ItemDiscussionView({ d, research, videoId }: { d: ItemDiscussion; research: boolean; videoId: string | null }) {
  if (d.consensus === "none") return null;
  // Simple: the most important point (the writer lists them most important first), and the main pushback
  // (against, else a concern) when that is a different point.
  const pushback = d.positions.find((p) => p.stance === "against") ?? d.positions.find((p) => p.stance === "concern");
  const simplePositions = [d.positions[0], pushback].filter((p, i, a): p is NonNullable<typeof p> => !!p && a.indexOf(p) === i);
  const positions = research ? d.positions : simplePositions;
  const reasons = research ? d.reasons : d.reasons.slice(0, 1);
  return (
    <section aria-label="The discussion" className="mt-3 rounded-lg border border-stone-200 bg-stone-50/60 px-3 py-2.5 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-stone-900"><Icon name="MessagesSquare" size={14} className="text-stone-500" />The discussion</span>
        <ConsensusPill c={d.consensus} />
      </p>
      {d.consensus_note && <p className="mt-1 text-stone-600">{d.consensus_note}</p>}

      {reasons.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {reasons.map((r, i) => (
            <li key={i} className="text-stone-800">
              <span className="font-medium text-stone-900">Reason given: </span>
              {r.why}<Time t={r.time} videoId={videoId} />
              {research && <span className="block text-xs text-stone-500">For: {r.outcome}</span>}
              <Quote q={r.quote} show={research} />
            </li>
          ))}
        </ul>
      )}

      {positions.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {positions.map((p, i) => {
            const s = STANCE[p.stance] ?? STANCE.neutral;
            return (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 inline-flex w-[5.5rem] shrink-0 items-center gap-1 text-xs font-medium text-stone-600">
                  <Icon name={s.icon} size={12} className="text-stone-500" />{s.word}
                </span>
                <span className="min-w-0 text-stone-800">
                  <span className="font-medium text-stone-900">{p.who}</span>
                  {p.on && <span className="text-stone-500"> · {p.on}</span>}: {p.point}
                  <Time t={p.time} videoId={videoId} />
                  <Quote q={p.quote} show={research} />
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {research && d.changes.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {d.changes.map((c, i) => (
            <li key={i} className="text-stone-800">
              <span className="inline-flex items-center gap-1 font-medium text-stone-900"><Icon name="History" size={12} className="text-stone-500" />Changed:</span>{" "}
              {c.who}: {c.before} → {c.after}{c.because ? ` (${c.because})` : ""}<Time t={c.time} videoId={videoId} />
              <Quote q={c.quote} show />
            </li>
          ))}
        </ul>
      )}

      {d.public && d.public.speakers > 0 && (
        <p className="mt-2 text-stone-700">
          <span className="inline-flex items-center gap-1 font-medium text-stone-900"><Icon name="Megaphone" size={12} className="text-stone-500" />Public comment:</span>{" "}
          {d.public.speakers} {d.public.speakers === 1 ? "speaker" : "speakers"}
          {d.public.themes.length > 0 && <>, on {d.public.themes.map((t) => t.theme).join("; ")}</>}.
          {research && <span className="text-xs text-stone-500"> Public speakers are not named.</span>}
        </p>
      )}

      {d.still_open.length > 0 && (
        <p className="mt-2 text-stone-700">
          <span className="inline-flex items-center gap-1 font-medium text-stone-900"><Icon name="CircleHelp" size={12} className="text-stone-500" />Still open:</span>{" "}
          {(research ? d.still_open : d.still_open.slice(0, 1)).join(" ")}
        </p>
      )}

      {research && (
        <p className="mt-2 text-xs text-stone-500">
          Written by AI from this item&apos;s part of the {d.caption_kind === "whisper" ? "enhanced transcript (speaker labels are automatic)" : "YouTube captions (no speaker labels; roles worked out from what was said)"}. Every quote was checked against it.
        </p>
      )}
    </section>
  );
}
