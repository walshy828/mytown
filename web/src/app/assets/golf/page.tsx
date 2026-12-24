import Link from "next/link";
import { Suspense } from "react";
import { LineChart } from "@/components/charts";
import { Fold } from "@/components/fold";
import { FamilyHead } from "@/components/family-tabs";
import { Card, Empty, Loading, PageHeader, Stat } from "@/components/ui";
import { StatusPill } from "@/components/visual";
import { getGolf, townShare, type Cite } from "@/lib/golf";
import { getView } from "@/lib/view";

export const metadata = { title: "Town golf course" };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const num = (n: number) => new Intl.NumberFormat("en-US").format(n);
const STATUS = {
  paying: { kind: "attention", label: "Still being paid" },
  paid: { kind: "done", label: "Paid off" },
  approved: { kind: "done", label: "Approved" },
} as const;

function Src({ c, also }: { c: Cite; also?: Cite }) {
  return (
    <span className="text-xs">
      {[c, ...(also ? [also] : [])].map((x) => (
        <span key={x.href} className="mr-2">
          {/^https?:/.test(x.href)
            ? <a href={x.href} rel="noreferrer" className="text-[var(--brand)] hover:underline">{x.label}</a>
            : <Link href={x.href} className="text-[var(--brand)] hover:underline">{x.label}</Link>}
        </span>
      ))}
    </span>
  );
}

/** A dated list: when on the left, what happened and its source on the right. */
function Dated({ rows }: { rows: { when: string; text: string; cite: Cite; also?: Cite }[] }) {
  return (
    <ol className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
      {rows.map((r) => (
        <li key={r.when + r.text} className="grid gap-x-4 px-4 py-2.5 text-sm sm:grid-cols-[9rem_1fr]">
          <span className="font-medium text-stone-900">{r.when}</span>
          <span className="text-stone-700">{r.text} <Src c={r.cite} also={r.also} /></span>
        </li>
      ))}
    </ol>
  );
}

function Labeled({ rows }: { rows: { label: string; text: string; cite: Cite }[] }) {
  return <Dated rows={rows.map((r) => ({ when: r.label, text: r.text, cite: r.cite }))} />;
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
          <tr>{head.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-stone-100 align-top tabular-nums">{children}</tbody>
      </table>
    </div>
  );
}

export default function GolfPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Golf />
    </Suspense>
  );
}

async function Golf() {
  const g = getGolf();
  if (!g) {
    return (
      <>
        <PageHeader title="Town golf course" />
        <Empty>The golf course page has not been built yet. Run <code>python -m towndigest.golf</code> in the worker.</Empty>
      </>
    );
  }
  const open = (await getView()) === "research";
  const played = g.seasons.filter((s) => s.gross !== null);
  const last = g.seasons[g.seasons.length - 1];
  return (
    <>
      <FamilyHead family="money" at="/assets" className="pb-4" />
      <PageHeader
        title={g.name}
        intro={`The town's nine-hole course, formerly ${g.former_name}: how the town came to own it, what it cost, who runs it, what it brings in, and what is planned.`}
      />
      <p className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <Link href="/assets" className="text-[var(--brand)] hover:underline">← Town assets</Link>
        <Link href={`/topics/${g.topic}`} className="text-[var(--brand)] hover:underline">Latest news on the golf course</Link>
        <Link href={`/boards/${g.board}`} className="text-[var(--brand)] hover:underline">Golf Course Committee</Link>
      </p>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {g.facts.map((f) => (
          <Stat key={f.label} label={f.label} value={f.value} note={<>{f.note}. <Src c={f.cite} /></>} />
        ))}
      </div>

      <Card className="mb-6 text-sm leading-relaxed text-stone-700">
        <h2 className="mb-1 font-semibold text-stone-900">The short answers</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Bought</strong> in 2017 for $4.5 million plus town land, borrowed together with the police and fire building. That borrowing is still being repaid.</li>
          <li><strong>Run</strong> by {g.operator.company}, which pays the operating bills and keeps the revenue, less the town&apos;s share of 12% to 20%.</li>
          <li><strong>The town&apos;s share</strong> was about {usd(townShare(played[played.length - 1].gross!, g.deal))} on {usd(played[played.length - 1].gross!)} of revenue in {played[played.length - 1].year}. It goes to a fund for the course.</li>
          <li><strong>Irrigation</strong>: a $1,087,296 replacement is funded, mostly from Community Preservation money, with bids planned for April 2027.</li>
          <li><strong>The agreement</strong> was released through a public records request; its terms are below.</li>
          <li><strong>Not public</strong>: the course&apos;s full income and expense statements.</li>
        </ul>
      </Card>

      <Fold id="history" title="History and ownership" gist="1896 to today" open={open}>
        <div className="space-y-4">
          <Dated rows={g.history} />
          <h3 className="text-sm font-semibold text-stone-800">What protects the land</h3>
          <Labeled rows={g.ownership} />
        </div>
      </Fold>

      <Fold id="paid" title="What it cost and how it was paid for" gist="Purchase, borrowing, CPA money" open={open}>
        <div className="space-y-4">
          <Table head={["Year", "What", "Amount", "Paid by", "Status", "Source"]}>
            {g.money_in_the_course.map((m) => (
              <tr key={m.what}>
                <td className="px-3 py-2">{m.year}</td>
                <td className="px-3 py-2">{m.what}</td>
                <td className="whitespace-nowrap px-3 py-2 font-medium text-stone-900">{m.amount}</td>
                <td className="px-3 py-2 text-stone-600">{m.paid_by}</td>
                <td className="whitespace-nowrap px-3 py-2"><StatusPill kind={STATUS[m.status].kind}>{STATUS[m.status].label}</StatusPill></td>
                <td className="px-3 py-2"><Src c={m.cite} /></td>
              </tr>
            ))}
          </Table>
          <h3 className="text-sm font-semibold text-stone-800">Still being paid: FY2027</h3>
          <p className="text-sm text-stone-700">{g.debt.note} <Src c={g.debt.cite} /></p>
          <Table head={["Borrowing", "Principal", "Interest", "Source"]}>
            {g.debt.issues.map((i) => (
              <tr key={i.name}>
                <td className="px-3 py-2">{i.name}</td>
                <td className="px-3 py-2">{i.principal}</td>
                <td className="px-3 py-2">{i.interest}</td>
                <td className="px-3 py-2"><Src c={i.cite} /></td>
              </tr>
            ))}
          </Table>
        </div>
      </Fold>

      <Fold id="operator" title="Who runs it, and the deal" gist={`${g.operator.company}, to Dec. 31, 2027`} open={open}>
        <div className="space-y-4">
          <p className="text-sm text-stone-700">
            <strong>{g.operator.company}</strong>. {g.operator.contract_name} Terms come from the signed 2021 agreement, released on the town&apos;s public records portal, with later changes from meetings and reports.
          </p>
          <Labeled rows={g.operator.terms} />
        </div>
      </Fold>

      <Fold id="revenue" title="Rounds and revenue" gist={`${num(last.rounds)} rounds in ${last.year}`} open={open}>
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <LineChart title="Rounds played" subtitle="By golf season" fmt="num" zeroBased points={g.seasons.map((s) => ({ label: String(s.year), value: s.rounds }))} />
            <LineChart title="Gross revenue" subtitle="Everything the course took in" fmt="usd" zeroBased points={played.map((s) => ({ label: String(s.year), value: s.gross! }))} />
          </div>
          <Table head={["Season", "Rounds", "Gross revenue", "Town's share", "Left to the company, before its costs", "Revenue per round", "Source"]}>
            {g.seasons.map((s) => {
              const share = s.gross === null ? null : townShare(s.gross, g.deal);
              return (
                <tr key={s.year}>
                  <td className="px-3 py-2 font-medium text-stone-900">{s.year}</td>
                  <td className="px-3 py-2">{num(s.rounds)}</td>
                  <td className="px-3 py-2">{s.gross === null ? <StatusPill kind="open">Not published</StatusPill> : usd(s.gross)}</td>
                  <td className="px-3 py-2">{share === null ? "" : usd(share)}</td>
                  <td className="px-3 py-2">{share === null ? "" : usd(s.gross! - share)}</td>
                  <td className="px-3 py-2">{s.gross === null ? "" : usd(s.gross / s.rounds)}</td>
                  <td className="px-3 py-2"><Src c={s.cite} /></td>
                </tr>
              );
            })}
          </Table>
          <p className="text-xs text-stone-500">
            The town&apos;s share is worked out here from the 12%/20% formula. Revenue per round is gross revenue divided by rounds; it includes more than greens fees.
          </p>
        </div>
      </Fold>

      <Fold id="money" title="Income and expenses" gist="What is known, and what isn't" open={open}>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card className="text-sm text-stone-700">
              <h3 className="mb-1 font-semibold text-stone-900">The town</h3>
              <p><strong>Comes in:</strong> its share of gross revenue.</p>
              <p><strong>Goes out:</strong> capital work and small items from the golf fund; CPA money for large projects; minor building lines in the Facilities budget; and, inside the public safety borrowing, the land.</p>
            </Card>
            <Card className="text-sm text-stone-700">
              <h3 className="mb-1 font-semibold text-stone-900">The management company</h3>
              <p><strong>Comes in:</strong> the rest of the gross revenue.</p>
              <p><strong>Goes out:</strong> day-to-day operation, including water. Its statement of labor, supplies and profit is not published.</p>
              <StatusPill kind="open" className="mt-2">Company statements needed</StatusPill>
            </Card>
          </div>
          <h3 className="text-sm font-semibold text-stone-800">The golf fund</h3>
          <p className="text-sm text-stone-700">{g.fund.intro}</p>
          <Dated rows={g.fund.entries} />
        </div>
      </Fold>

      <Fold id="fees" title="What a round costs, and raising it" gist={`${usd(g.fee.round)} a round`} open={open}>
        <div className="space-y-4">
          <p className="text-sm text-stone-700">{g.fee.note} <Src c={g.fee.cite} /></p>
          <Table head={["Added per round", "Added revenue a year", "Town's part (20%)", "Company's part"]}>
            {[1.5, 5, 7, 8].map((add) => {
              const more = add * last.rounds;
              const town = more * g.deal.high_rate;
              return (
                <tr key={add}>
                  <td className="px-3 py-2 font-medium text-stone-900">${add.toFixed(2)}</td>
                  <td className="px-3 py-2">{usd(more)}</td>
                  <td className="px-3 py-2">{usd(town)}</td>
                  <td className="px-3 py-2">{usd(more - town)}</td>
                </tr>
              );
            })}
          </Table>
          <p className="text-xs text-stone-500">
            Our arithmetic at {num(last.rounds)} rounds ({last.year}), assuming play doesn&apos;t drop and revenue is already above $550,000. A new contract could change the split.
          </p>
          <Dated rows={g.fee.debate.map((d) => ({ when: d.who, text: d.text, cite: d.cite }))} />
        </div>
      </Fold>

      <Fold id="irrigation" title="The irrigation project" gist="$1,087,296, bids planned April 2027" open={open}>
        <div className="space-y-4">
          <p className="text-sm text-stone-700">{g.irrigation.summary} <Src c={g.irrigation.cite} /></p>
          <Labeled rows={g.irrigation.steps} />
        </div>
      </Fold>

      <Fold id="work" title="Clubhouse, course work and concerns" gist="Since 2019" open={open}>
        <div className="space-y-4">
          <Dated rows={g.building} />
          <h3 className="text-sm font-semibold text-stone-800">Open concerns</h3>
          <ul className="space-y-1 text-sm text-stone-700">
            {g.concerns.map((c) => <li key={c.text}>{c.text} <Src c={c.cite} /></li>)}
          </ul>
        </div>
      </Fold>

      <Fold id="missing" title="What we still need to find out" gist={`${g.missing.length} questions`} open={open}>
        <div className="space-y-4">
          <ul className="space-y-2">
            {g.missing.map((m) => (
              <li key={m.what} className="rounded-lg border border-dashed border-stone-400 bg-stone-50/60 px-4 py-3 text-sm text-stone-700">
                <p className="flex flex-wrap items-center gap-2"><StatusPill kind="open">Needed</StatusPill><span className="font-medium text-stone-900">{m.what}</span></p>
                <p className="mt-1">{m.why}</p>
                <p className="mt-0.5 text-stone-600"><span className="font-medium">How to get it:</span> {m.get}</p>
              </li>
            ))}
          </ul>
          <h3 className="text-sm font-semibold text-stone-800">Where the town&apos;s documents disagree</h3>
          <ul className="space-y-1.5 text-sm text-stone-700">
            {g.conflicts.map((c) => <li key={c.text}>{c.text} <Src c={c.cite} also={c.also} /></li>)}
          </ul>
        </div>
      </Fold>

      <p className="mt-6 text-xs text-stone-500">Compiled from town records and local news, as of {g.as_of}. Each line links to where it came from.</p>
    </>
  );
}
