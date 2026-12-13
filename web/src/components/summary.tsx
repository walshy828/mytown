import type { MeetingSummary, SummaryItem } from "@/lib/data";
import { Hl, Mark } from "@/lib/highlight";
import { Icon, IconHeading, MoneyTag, StatusPill, VoteDots } from "./visual";
import { CorrectionNotes } from "./correction-notes";
import type { IconName } from "@/lib/visual";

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

function toSeconds(t: string) {
  const p = t.split(":").map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0;
}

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

function Item({ it, videoId, id, n, controls, num, extra }: { it: SummaryItem; videoId: string | null; id: string; n: number | null; controls?: React.ReactNode; num?: number; extra?: React.ReactNode }) {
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
        {cat && <Badge className={`inline-flex items-center gap-1 ${cat.cls}`}><Icon name={cat.icon} size={12} />{cat.label}</Badge>}
        {it.tax_impact.level !== "none" && it.tax_impact.level !== "unknown" && <MoneyTag>tax impact: {it.tax_impact.level}</MoneyTag>}
        {d.status === "voted" && <StatusPill kind="done">voted</StatusPill>}
      </div>
      <p className="mt-1 text-sm text-stone-700"><Hl text={tidy(it.summary)} n={n} /></p>
      {it.amounts.length > 0 && (
        <p className="mt-2 text-sm">
          {it.amounts.map((a, i) => (
            <span key={i} className="mr-4">
              {n != null && Math.abs(a.amount_usd - n) < 0.5
                ? <Mark><strong>{a.is_estimate ? "~" : ""}{usd(a.amount_usd)}</strong></Mark>
                : <strong>{a.is_estimate ? "~" : ""}{usd(a.amount_usd)}</strong>} {tidy(a.label)}{a.is_estimate ? " (estimate)" : ""}
            </span>
          ))}
        </p>
      )}
      {d.vote && <p className="mt-2 text-sm text-stone-500"><VoteDots vote={d.vote} /></p>}
      {(d.outcome || d.next_step) && (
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
              <dd>{stop(tidy(d.next_step))}{(() => {
                // Name the body only when the sentence doesn't already ("…ABCC approval is still needed").
                const body = d.decided_by_body && !d.next_step.toLowerCase().includes(d.decided_by_body.replace(/\s*\(.*\)$/, "").toLowerCase().replace(/^(the |state )/, ""))
                  ? d.decided_by_body : null;
                const parts = [body, d.decide_by ? `by ${dayOf(d.decide_by)}` : null].filter(Boolean);
                return parts.length ? ` (${parts.join(", ")})` : "";
              })()}.</dd>
            </div>
          )}
        </dl>
      )}
      {it.tax_impact.note && <p className="mt-1 text-xs text-stone-500">{it.tax_impact.note}</p>}
      {videoId && it.transcript_times.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-0.5 text-stone-500">Watch it:</span>
          {it.transcript_times.slice(0, 5).map((t) => (
            <a key={t} href={`https://www.youtube.com/watch?v=${videoId}&t=${toSeconds(t)}s`} target="_blank" rel="noreferrer"
              title={`Opens the meeting video at ${clock(t)}`}
              className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2 py-0.5 tabular-nums text-stone-700 hover:border-[var(--brand)] hover:text-[var(--brand)]">
              <Icon name="Video" size={12} />{clock(t)}
            </a>
          ))}
        </p>
      )}
      {extra && <div className="mt-2">{extra}</div>}
      <CorrectionNotes notes={it.editor_corrections} />
      {controls && <div className="mt-2">{controls}</div>}
    </li>
  );
}

export function SummaryView({ s, videoId, credit, focus, controls, extras }: {
  s: MeetingSummary; videoId: string | null; credit: string; focus?: Focus | null;
  /** More per item index, under the item (the meeting page's Elsewhere chips). */ extras?: Record<number, React.ReactNode>;
  /** Editor controls per item index (the meeting page in edit mode). */ controls?: Record<number, React.ReactNode>;
}) {
  return (
    <section className="space-y-5">
      <div className="rounded-lg border-l-4 border-[var(--brand)] bg-white p-4">
        <p className="text-lg font-medium">{s.headline}</p>
        <p className="mt-1 text-stone-700">{s.summary}</p>
        <p className="mt-2 text-xs text-stone-400">{credit}</p>
      </div>

      <Glance s={s} />

      {s.items.length > 0 && (
        <div id="happened" className="scroll-mt-28">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold text-[var(--brand)]"><Icon name="ListChecks" size={19} />What happened</h2>
          <ul className="space-y-3">{s.items.map((it, i) => <Item key={i} it={it} videoId={videoId} id={`item-${i}`} num={i + 1} n={focus?.item === i ? focus.n : null} controls={controls?.[i]} extra={extras?.[i]} />)}</ul>
        </div>
      )}

      <div id="details" className="grid scroll-mt-28 gap-4 sm:grid-cols-2">
        {s.deadlines.length > 0 && (
          <div>
            <IconHeading icon="CalendarDays" className="mb-1">Dates mentioned</IconHeading>
            <ul className="text-sm">
              {s.deadlines.map((d, i) => (
                <li key={i}><strong>{d.date ? dayOf(d.date) : "Date not set"}</strong> {tidy(d.what)}{d.body ? ` (${d.body})` : ""}</li>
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
        {s.people.length > 0 && (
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

      <details className="rounded-lg border border-stone-200 bg-white p-4">
        <summary className="cursor-pointer font-medium">More detail</summary>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-stone-700"><Paragraphs text={s.detailed_summary} /></div>
        {s.open_questions.length > 0 && (
          <>
            <IconHeading icon="CircleHelp" className="mt-4">Open questions</IconHeading>
            <ul className="list-disc pl-5 text-sm">{s.open_questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
          </>
        )}
      </details>

      {s.caveats.length > 0 && (
        <p className="text-xs text-stone-500">Caveats: {s.caveats.join(" ")}</p>
      )}
    </section>
  );
}

/**
 * The meeting at a glance: how many items, what was voted, money and what's still to decide, and where each item
 * falls in the video (a bar with one numbered segment per item; a segment jumps to the item). Every count is a
 * shortcut to items listed right below, so nothing here is only here.
 */
function Glance({ s }: { s: MeetingSummary }) {
  const items = s.items.map((it, i) => ({ it, i })).filter((x) => !x.it.editor_removed);
  if (items.length < 2) return null;
  const voted = items.filter((x) => x.it.decision.status === "voted");
  const money = items.filter((x) => x.it.amounts.length > 0);
  const ahead = items.filter((x) => ["scheduled", "discussed"].includes(x.it.decision.status) && (x.it.decision.next_step || x.it.decision.decide_by));
  const first = (x: { it: SummaryItem }) => Math.min(...x.it.transcript_times.map(toSeconds).filter((t) => t > 0));
  const timed = items.map((x) => ({ ...x, at: x.it.transcript_times.length ? first(x) : Infinity }))
    .filter((x) => Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  const end = Math.max(0, ...items.flatMap((x) => x.it.transcript_times.map(toSeconds)));
  const jump = (list: { i: number }[]) => (list.length ? `#item-${list[0].i}` : undefined);
  const stat = (icon: IconName, n: number, word: string, href?: string) => {
    const body = <><Icon name={icon} size={15} className="text-stone-500" /><span className="font-display text-xl font-semibold tabular-nums text-stone-900">{n}</span><span className="text-sm text-stone-600">{word}</span></>;
    return href && n ? <a href={href} className="flex items-center gap-1.5 hover:underline">{body}</a> : <span className="flex items-center gap-1.5">{body}</span>;
  };
  return (
    <section aria-label="This meeting at a glance" className="rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {stat("ListChecks", items.length, items.length === 1 ? "item" : "items", "#item-0")}
        {stat("Gavel", voted.length, voted.length === 1 ? "vote" : "votes", jump(voted))}
        {stat("Banknote", money.length, money.length === 1 ? "with money" : "with money", jump(money))}
        {stat("ArrowRight", ahead.length, "still to decide", jump(ahead))}
      </div>
      {timed.length >= 2 && end > 0 && (
        <div className="mt-4">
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
      )}
    </section>
  );
}

const fmtClock = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
