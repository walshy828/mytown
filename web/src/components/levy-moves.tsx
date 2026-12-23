import Link from "next/link";
import { Fold } from "@/components/fold";
import { SourceFoot } from "@/components/source";
import { Section } from "@/components/ui";
import { StatusPill } from "@/components/visual";
import type { FiscalPoint } from "@/lib/dashboard";
import { getElections, questionName } from "@/lib/elections";
import { usd } from "@/lib/fmt";
import { levyMoves, type Move } from "@/lib/levy-moves";

const signed = (v: number) => (Math.round(v / 1000) === 0 ? "–" : `${v > 0 ? "+" : ""}${usd(Math.round(v))}`);
const fy = (y: number) => `FY${String(y).slice(2)}`;
const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

const PIECES: { key: "allowed" | "growth" | "outside" | "room"; label: string; what: React.ReactNode }[] = [
  { key: "allowed", label: "The yearly 2.5%", what: "State law lets the limit rise this much with no vote." },
  { key: "growth", label: "New construction", what: "New and improved buildings add to the limit. No override has been on a town ballot since 2013." },
  { key: "outside", label: "Borrowing outside the limit", what: "Debt payments voters allowed on top of the limit. It falls as old loans are paid off." },
  { key: "room", label: "Unused room taken up", what: <>The town may tax less than the limit. The budget voted at <Link href="/town-meeting/votes" className="text-[var(--brand)] hover:underline">Town Meeting</Link> and the tax rate set afterwards decide how much of that room is used.</> },
];

export function LevyMoves({ fiscal }: { fiscal: Map<string, FiscalPoint[]> }) {
  const moves = levyMoves(fiscal);
  if (moves.length < 2) return null;
  const first = moves[0], last = moves[moves.length - 1];
  const before = first.levy - first.change;
  const total = last.levy - before;
  const sum = (k: (typeof PIECES)[number]["key"]) => moves.reduce((t, m) => t + m[k], 0);
  const max = Math.max(...PIECES.map((p) => Math.abs(sum(p.key))));
  const peak = moves.reduce((a, b) => (b.unused > a.unused ? b : a));
  const bills = new Map((fiscal.get("average-single-family-tax-bill:single-family-tax-bill") ?? []).map((p) => [p.fiscal_year, p.value]));
  const billBefore = bills.get(first.year - 1), questions = getElections().flatMap((e) => e.questions.filter((q) => q.exclusion).map((q) => ({ e, q })));

  return (
    <Section id="moved" title="What moved the tax bill">
      <p className="mb-4 max-w-3xl text-[15px] leading-relaxed text-stone-700">
        All the property tax the town collects (the levy) went from <strong>{usd(before)}</strong> in {fy(first.year - 1)} to <strong>{usd(last.levy)}</strong> in {fy(last.year)}.
        That is {usd(total)} more, in four pieces.
        {billBefore && last.bill ? <> Over the same years the average single-family bill went from <strong>{dollars(billBefore)}</strong> to <strong>{dollars(last.bill)}</strong>.</> : null}
      </p>
      <ul className="divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
        {PIECES.map((p) => {
          const v = sum(p.key);
          return (
            <li key={p.key} className="grid gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[13rem_6rem_minmax(0,1fr)] sm:items-center">
              <p className="font-medium text-stone-900">{p.label}</p>
              <p className="tabular-nums font-semibold">{signed(v)}</p>
              <div>
                <span aria-hidden className="mb-1 block h-2 rounded-full bg-stone-600" style={{ width: `${Math.max(1, (100 * Math.abs(v)) / max)}%`, opacity: v < 0 ? 0.35 : 1 }} />
                <p className="text-sm text-stone-600">{p.what}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {peak.unused - last.unused > 500_000 && (
        <p className="mt-3 max-w-3xl text-[15px] text-stone-700">
          Unused room was {usd(peak.unused)} in {fy(peak.year)} and is {usd(last.unused)} in {fy(last.year)}.
          The {usd(peak.unused - last.unused)} taken up since then raised taxes faster than the limit grew, and it can only be used once.
        </p>
      )}

      <div className="mt-3">
        <Fold sub id="moved-years" title="Year by year" gist={`${fy(first.year)} to ${fy(last.year)}`}>
          <Years moves={moves} />
        </Fold>
        {questions.length > 0 && (
          <Fold sub id="moved-ballot" title="Borrowing voters were asked to allow outside the limit"
            gist={`${questions.filter((x) => x.q.passed).length} of ${questions.length} passed since 2013`}>
            <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
              {questions.map(({ e, q }) => (
                <li key={`${e.date}-${q.num}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                  <Link href="/elections#questions" className="hover:text-[var(--brand)] hover:underline">
                    {q.about ?? questionName(q.num)} <span className="text-stone-500">· {e.date.slice(0, 4)}</span>
                  </Link>
                  <StatusPill kind={q.passed ? "done" : "urgent"}>{q.passed ? "Passed" : "Failed"}</StatusPill>
                </li>
              ))}
            </ul>
            <p className="mt-2 max-w-3xl text-xs text-stone-500">
              A yes allows the borrowing; taxes rise when the loan payments start. Debt voted before 2013 is also still in the excluded amount.
            </p>
          </Fold>
        )}
      </div>
      <SourceFoot srcs={[]}>
        Massachusetts DLS Municipal Databank, levy limit report. New construction is the limit&apos;s growth beyond 2.5%. This explains the
        town&apos;s total; one home&apos;s bill also depends on its assessed value and on how values shifted among property owners.
      </SourceFoot>
    </Section>
  );
}

function Years({ moves }: { moves: Move[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full min-w-[40rem] text-sm tabular-nums">
        <thead>
          <tr className="text-right text-stone-500">
            <th scope="col" className="px-3 py-2 text-left font-normal">Year</th>
            <th scope="col" className="px-3 py-2 font-normal">Levy</th>
            <th scope="col" className="px-3 py-2 font-normal">Change</th>
            {PIECES.map((p) => <th key={p.key} scope="col" className="px-3 py-2 font-normal">{p.label}</th>)}
            <th scope="col" className="px-3 py-2 font-normal">Average bill</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-200 border-t border-stone-200 text-right">
          {[...moves].reverse().map((m) => (
            <tr key={m.year}>
              <th scope="row" className="px-3 py-1.5 text-left font-normal">{fy(m.year)}</th>
              <td className="px-3 py-1.5">{usd(m.levy)}</td>
              <td className="px-3 py-1.5 font-semibold">{signed(m.change)}</td>
              {PIECES.map((p) => <td key={p.key} className="px-3 py-1.5">{signed(m[p.key])}</td>)}
              <td className="px-3 py-1.5">{m.bill ? dollars(m.bill) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
