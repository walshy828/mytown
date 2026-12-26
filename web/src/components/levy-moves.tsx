import Link from "next/link";
import { Fold } from "@/components/fold";
import { SourceFoot } from "@/components/source";
import { Waterfall } from "@/components/money-pictures";
import { StatusPill } from "@/components/visual";
import type { FiscalPoint } from "@/lib/dashboard";
import { getElections, questionName } from "@/lib/elections";
import { usd } from "@/lib/fmt";
import { levyMoves, type Move } from "@/lib/levy-moves";
import { Chapter, Panel } from "@/app/schools/parts";

const signed = (v: number) => (Math.round(v / 1000) === 0 ? "–" : `${v > 0 ? "+" : ""}${usd(Math.round(v))}`);
const fy = (y: number) => `FY${String(y).slice(2)}`;
const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

const PIECES: { key: "allowed" | "growth" | "outside" | "room"; label: string; what: React.ReactNode }[] = [
  { key: "allowed", label: "The yearly 2.5%", what: "State law lets the limit rise this much with no vote." },
  { key: "growth", label: "New construction", what: "New and improved buildings add to the limit. No override has been on a town ballot since 2013." },
  { key: "outside", label: "Borrowing outside the limit", what: "Debt payments voters allowed on top of the limit. It falls as old loans are paid off." },
  { key: "room", label: "Unused room taken up", what: <>The town may tax less than the limit. The budget voted at <Link href="/town-meeting/votes" className="text-[var(--brand)] hover:underline">Town Meeting</Link> and the tax rate set afterwards decide how much of that room is used.</> },
];

/** "What moved the tax bill?": the levy then, the pieces that changed it, the levy now. `beside` is the picture next to it, `children` more folds. */
export function LevyMoves({ fiscal, research, beside, children }: { fiscal: Map<string, FiscalPoint[]>; research: boolean; beside?: React.ReactNode; children?: React.ReactNode }) {
  const moves = levyMoves(fiscal);
  if (moves.length < 2) return null;
  const first = moves[0], last = moves[moves.length - 1];
  const before = first.levy - first.change;
  const total = last.levy - before;
  const sum = (k: (typeof PIECES)[number]["key"]) => moves.reduce((t, m) => t + m[k], 0);
  const peak = moves.reduce((a, b) => (b.unused > a.unused ? b : a));
  const bills = new Map((fiscal.get("average-single-family-tax-bill:single-family-tax-bill") ?? []).map((p) => [p.fiscal_year, p.value]));
  const billBefore = bills.get(first.year - 1), questions = getElections().flatMap((e) => e.questions.filter((q) => q.exclusion).map((q) => ({ e, q })));

  return (
    <Chapter id="moved" title="What moved the tax bill?"
      answer={<>The property tax the town collects went from {usd(before)} in {fy(first.year - 1)} to {usd(last.levy)} in {fy(last.year)}, <strong>{usd(total)} more</strong>.
        {billBefore && last.bill ? <> The average single-family bill went from {dollars(billBefore)} to <strong>{dollars(last.bill)}</strong>.</> : null}</>}>
      <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel icon="TrendingUp" title={`All property tax, ${fy(first.year - 1)} to ${fy(last.year)}`}>
          <Waterfall fmt={(n) => usd(Math.round(n))} signed={signed} rows={[
            { label: fy(first.year - 1), value: before, total: true },
            ...PIECES.map((p) => ({ label: p.label, note: p.what, value: sum(p.key) })),
            { label: fy(last.year), value: last.levy, total: true },
          ]} />
        </Panel>
        <div className="space-y-4">
          {beside}
          {peak.unused - last.unused > 500_000 && (
            <p className="rounded-2xl bg-stone-100/70 p-4 text-[15px] leading-relaxed text-stone-700">
              Unused room was {usd(peak.unused)} in {fy(peak.year)} and is {usd(last.unused)} in {fy(last.year)}.
              The {usd(peak.unused - last.unused)} taken up since then raised taxes faster than the limit grew, and it can only be used once.
            </p>
          )}
        </div>
      </div>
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
        {children}
      </div>
      {research && <SourceFoot srcs={[]}>
        Massachusetts DLS Municipal Databank, levy limit report. New construction is the limit&apos;s growth beyond 2.5%. This explains the
        town&apos;s total; one home&apos;s bill also depends on its assessed value and on how values shifted among property owners.
      </SourceFoot>}
    </Chapter>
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
