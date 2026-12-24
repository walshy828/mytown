import Link from "next/link";
import { Suspense } from "react";
import { BondPlan, DebtOutlook, Fy28List, Fy28Pending, PriorityBadge } from "@/components/capital-outlook";
import { OpenGaps } from "@/components/open-gaps";
import { FamilyHead } from "@/components/family-tabs";
import { Empty, Loading, PageHeader, Section } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { type CapRow, type Entry, STAGE_LABEL, citeHref, getCapital } from "@/lib/capital";
import { usd } from "@/lib/fmt";
import { getGaps } from "@/lib/gaps";
import { getMoneyPlan } from "@/lib/money-plan";
import { getView } from "@/lib/view";

export const metadata = { title: "Capital plan" };

const fyLabel = (fy: number) => `FY${String(fy).slice(2)}`;
const full = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/**
 * The capital ledger: what the town has bought and put off, year by year, from warrants, Advisory reports, Town Meeting
 * minutes and annual reports. Every line links to the page that prints it. Design: docs/blind-spots-design.md (C).
 */
export default function CapitalPage({ searchParams }: PageProps<"/capital">) {
  return (
    <div>
      <FamilyHead family="money" at="/capital" className="pb-4" />
      <PageHeader title="Capital plan"
        intro={<>Vehicles, equipment, buildings, roads and water work the town pays for outside the operating budget: what
          departments asked for, what Town Meeting voted, and what was put off. Putting off a replacement can cost more
          later, so this page follows items from year to year.</>} />
      <Suspense fallback={<Loading />}><Ledger searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Ledger({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ years, byYear, putOff, comebacks }, sp, gaps, view] = await Promise.all([getCapital(), searchParams, getGaps({ page: "capital" }), getView()]);
  const research = view === "research";
  const plan = getMoneyPlan();
  // The year whose list the capital committee has marked (P / PD): the one heading to the next Town Meeting.
  const nextFy = Math.max(0, ...[...byYear.entries()].filter(([, es]) => es.some((e) => e.priority)).map(([y]) => y));
  const nextEntries = nextFy ? byYear.get(nextFy) ?? [] : [];
  if (!years.length) return <Empty>No capital items have been read from the records yet.</Empty>;
  const asked = Number(Array.isArray(sp.fy) ? sp.fy[0] : sp.fy);
  const fy = years.some((y) => y.fy === asked) ? asked : (years.find((y) => y.votedItems > 0) ?? years[0]).fy;
  const max = Math.max(...years.map((y) => y.voted), 1);
  const entries = byYear.get(fy) ?? [];
  const depts = [...new Set(entries.map((e) => e.department))].sort();

  return (
    <div className="space-y-10">
      {nextFy > 0 && (
        <Section id="next" title={`${fyLabel(nextFy)}: the list heading to Town Meeting`}
          action={<Link href={`/capital?fy=${nextFy}#year`} className="text-sm text-[var(--brand)] hover:underline">Every {fyLabel(nextFy)} item →</Link>}>
          <Fy28List entries={nextEntries} plan={plan} />
          <div className="mt-5"><Fy28Pending entries={nextEntries} /></div>
        </Section>
      )}

      {plan && (
        <Section id="borrowing" title="Borrowing: what's planned and what's already owed"
          action={<Link href="/budget#capital" className="text-sm text-[var(--brand)] hover:underline">What it means for the budget →</Link>}>
          <p className="mb-3 max-w-3xl text-sm text-stone-600">
            Big projects (school buildings, roofs, HVAC, fire engines, water tanks) are paid for by borrowing and repaid over 5 to 20 years.
            The capital committee&apos;s ten-year plan lists every project departments expect to borrow for; it assumes every request is
            approved, so it is the most it could be, not a decision.
          </p>
          <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <BondPlan plan={plan} research={research} />
            <DebtOutlook plan={plan} research={research} />
          </div>
        </Section>
      )}

      <Section title="Year by year">
        <p className="mb-3 max-w-3xl text-sm text-stone-600">
          The total Town Meeting voted for capital items each fiscal year, as far as the records the site holds show.
          Years with few items are usually years whose warrant or minutes aren&apos;t in the records, not quiet years.
        </p>
        <table className="w-full max-w-3xl text-sm">
          <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500">
            <th className="py-1 pr-3 font-medium">Year</th><th className="py-1 pr-3 font-medium">Voted</th>
            <th className="py-1 pr-3 text-right font-medium">Items voted</th><th className="py-1 text-right font-medium">Put off or cut</th>
          </tr></thead>
          <tbody>
            {years.map((y) => (
              <tr key={y.fy} className={`border-b border-stone-100 ${y.fy === fy ? "bg-stone-50" : ""}`}>
                <td className="py-1.5 pr-3">
                  <Link href={`/capital?fy=${y.fy}#year`} className="font-medium text-[var(--brand)] hover:underline">{fyLabel(y.fy)}</Link>
                </td>
                <td className="py-1.5 pr-3">
                  <span className="flex items-center gap-2">
                    <span className="h-2.5 rounded-sm bg-stone-500" style={{ width: `max(2px, calc(${y.voted / max} * min(180px, 20vw)))` }} aria-hidden />
                    <span className="tabular-nums">{y.voted ? usd(y.voted) : "none on record"}</span>
                  </span>
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{y.votedItems}</td>
                <td className="py-1.5 text-right tabular-nums">{y.putOff || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {putOff.length > 0 && (
        <Section title="Put off, cut or taken out">
          <p className="mb-3 max-w-3xl text-sm text-stone-600">
            Items a department asked for that were deferred, reduced or removed, and whether the records show them again.
          </p>
          <ul className="grid gap-3 md:grid-cols-2">
            {putOff.map(({ entry: e, cameBack }) => (
              <li key={e.key} className="rounded-lg border border-stone-200 bg-white p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-stone-900">{e.item} <span className="font-normal text-stone-500">· {e.department}</span></p>
                  <StatusPill kind={STAGE_LABEL[e.outcome].kind}>{STAGE_LABEL[e.outcome].label} {fyLabel(e.fy)}</StatusPill>
                </div>
                {e.amount != null && <p className="mt-0.5 tabular-nums text-stone-700"><Icon name="Banknote" size={14} className="mr-1 inline text-stone-500" />{full(e.amount)}</p>}
                <Notes e={e} />
                <p className="mt-1 text-xs text-stone-600">
                  {cameBack
                    ? <>Back in {fyLabel(cameBack.fy)}: {STAGE_LABEL[cameBack.outcome].label.toLowerCase()}
                        {cameBack.amount != null ? <> at {full(cameBack.amount)}</> : null}.</>
                    : <>Not seen again in the records so far.</>}
                </p>
                <Cites rows={e.rows} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {comebacks.length > 0 && (
        <Section title="Came back at a higher cost">
          <ul className="space-y-2 text-sm">
            {comebacks.map((c) => {
              const up = (c.last.amount ?? 0) - (c.first.amount ?? 0);
              return (
                <li key={c.itemKey} className="rounded-lg border border-stone-200 bg-white p-3">
                  <p className="font-medium text-stone-900">{c.item} <span className="font-normal text-stone-500">· {c.department}</span></p>
                  <p className="tabular-nums text-stone-700">
                    {fyLabel(c.first.fy)} {full(c.first.amount ?? 0)} → {fyLabel(c.last.fy)} {full(c.last.amount ?? 0)}
                    <span className="text-stone-500"> (+{full(up)}, {Math.round((up / (c.first.amount || 1)) * 100)}%)</span>
                  </p>
                  <Cites rows={[...c.first.rows, ...c.last.rows]} />
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <p className="text-sm text-stone-600">
        What voters decided, article by article: <Link href="/town-meeting?kind=capital" className="text-[var(--brand)] hover:underline">capital articles</Link>,{" "}
        <Link href="/town-meeting?kind=borrowing" className="text-[var(--brand)] hover:underline">borrowing articles</Link> and{" "}
        <Link href="/town-meeting/votes" className="text-[var(--brand)] hover:underline">how the town votes</Link>.
      </p>

      <Section title={`${fyLabel(fy)} items`} id="year">
        <p className="mb-3 text-sm text-stone-600">
          Other years:{" "}
          {years.filter((y) => y.fy !== fy).map((y, i) => (
            <span key={y.fy}>{i > 0 && " · "}<Link href={`/capital?fy=${y.fy}#year`} className="text-[var(--brand)] hover:underline">{fyLabel(y.fy)}</Link></span>
          ))}
        </p>
        <div className="space-y-5">
          {depts.map((d) => (
            <div key={d}>
              <h3 className="mb-1 text-sm font-semibold text-stone-800">{d}</h3>
              <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
                {entries.filter((e) => e.department === d).map((e) => (
                  <li key={e.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-stone-900">{e.item}{e.rows[0].asset_unit && <span className="text-stone-500"> · replaces {e.rows[0].asset_unit}</span>}</p>
                      <Notes e={e} />
                      <Cites rows={e.rows} />
                    </div>
                    <div className="flex items-center gap-2">
                      {e.amount != null && <span className="tabular-nums text-stone-800">{full(e.amount)}</span>}
                      {e.priority && <PriorityBadge p={e.priority} />}
                      <StatusPill kind={STAGE_LABEL[e.outcome].kind}>{STAGE_LABEL[e.outcome].label}</StatusPill>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      {gaps.length > 0 && (
        <Section title="Questions the record doesn't answer yet">
          <OpenGaps gaps={gaps} research={research} />
        </Section>
      )}

      <p className="max-w-3xl text-xs text-stone-500">
        Read from Town Meeting warrants and minutes, Advisory Committee reports, capital approval lists, the capital
        committee&apos;s presentations and the town&apos;s annual reports. An item can appear on several pages (the warrant, then the vote); each line lists them all. The
        same need is followed across years only where a person or the site&apos;s editor has matched them, using unit
        numbers or wording the records print.
      </p>
    </div>
  );
}

function Notes({ e }: { e: Entry }) {
  const note = e.rows.find((r) => r.note)?.note;
  const funding = e.rows.find((r) => r.funding)?.funding;
  if (!note && !funding) return null;
  return <p className="mt-0.5 text-xs text-stone-600">{note}{note && funding ? " " : ""}{funding && <span className="text-stone-500">Paid from {funding}.</span>}</p>;
}

function Cites({ rows }: { rows: CapRow[] }) {
  const seen = new Set<string>();
  const uniq = rows.filter((r) => { const k = `${r.document_id}:${r.page}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return (
    <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
      {uniq.map((r) => (
        <Link key={r.id} href={citeHref(r)} className="text-[var(--brand)] hover:underline" title={r.quote}>
          {STAGE_LABEL[r.stage].label}: {r.doc_title.length > 48 ? `${r.doc_title.slice(0, 46)}…` : r.doc_title}{r.page ? `, p. ${r.page}` : ""}
        </Link>
      ))}
    </p>
  );
}
