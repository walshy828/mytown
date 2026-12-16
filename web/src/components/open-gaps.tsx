import Link from "next/link";
import { CopyText } from "@/components/copy-text";
import { Icon, StatusPill } from "@/components/visual";
import { type Gap, gapCiteHref, gapCiteLabel } from "@/lib/gaps";
import { getBodyHistory } from "@/lib/history";

/**
 * "Questions the record doesn't answer yet": each gap with what the record says (cited), what it doesn't, who could
 * answer and the question to ask them. The site never sends anything; the copy button and the board link are for the
 * reader. Neutral words only (docs/blind-spots-design.md, Guardrails).
 */
export function OpenGaps({ gaps, showWho = true, research = false }: { gaps: Gap[]; showWho?: boolean; research?: boolean }) {
  if (!gaps.length) return null;
  return (
    <div className="space-y-3">
      <p className="max-w-3xl text-sm text-stone-600">
        Things that matter here that the town&apos;s posted records don&apos;t answer yet. Each says what the records do
        show, and who could fill it in. You can ask at a meeting&apos;s public comment or by email;{" "}
        <Link href="/involved" className="text-[var(--brand)] hover:underline">how to take part</Link>.
      </p>
      <ul className="grid gap-3 md:grid-cols-2">
        {gaps.map((g) => <li key={g.gap_key}><GapCard g={g} showWho={showWho} research={research} /></li>)}
      </ul>
    </div>
  );
}

function GapCard({ g, showWho, research }: { g: Gap; showWho: boolean; research: boolean }) {
  const page = g.who && getBodyHistory(g.who) ? `/government/${g.who}` : null;
  return (
    <article className="flex h-full flex-col gap-2 rounded-lg border border-stone-200 bg-white p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <h3 className="flex items-start gap-1.5 font-semibold text-stone-900">
          <Icon name="CircleHelp" size={16} className="mt-0.5 text-[var(--brand)]" />{g.what}
        </h3>
        {g.status === "answered"
          ? <StatusPill kind="done">Answered</StatusPill>
          : <StatusPill kind="open">Not answered yet</StatusPill>}
      </div>
      {g.status === "answered" && g.answer ? (
        <p className="text-stone-700">
          {g.answer.text}{" "}
          {research && <Link href={gapCiteHref(g.answer.cite)} className="text-xs text-[var(--brand)] hover:underline">{gapCiteLabel(g.answer.cite)}</Link>}
        </p>
      ) : (
        <>
          {g.known.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">What the records show</p>
              <ul className="mt-0.5 space-y-0.5">
                {g.known.map((k, i) => (
                  <li key={i} className="text-stone-700">
                    {k.text}{" "}
                    {research && <Link href={gapCiteHref(k.cite)} className="whitespace-nowrap text-xs text-[var(--brand)] hover:underline">{gapCiteLabel(k.cite)}</Link>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {g.missing && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">What&apos;s missing</p>
              <p className="mt-0.5 text-stone-700">{g.missing}</p>
            </div>
          )}
          {g.ask && (
            <div className="mt-auto space-y-1.5 rounded-md bg-stone-50 p-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                A question to ask{showWho && g.who_label ? <> the {page
                  ? <Link href={page} className="normal-case tracking-normal text-[var(--brand)] hover:underline">{g.who_label}</Link>
                  : <span className="normal-case tracking-normal">{g.who_label}</span>}</> : null}
              </p>
              <p className="italic text-stone-800">{g.ask}</p>
              <CopyText text={g.ask} />
            </div>
          )}
        </>
      )}
      {research && <p className="text-[11px] text-stone-400"><code>{g.gap_key}</code></p>}
    </article>
  );
}
