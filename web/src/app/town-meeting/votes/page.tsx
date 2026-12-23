import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Fold } from "@/components/fold";
import { fmtDate, Loading, PageHeader } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { ACTION, POSITION } from "@/lib/town-meeting";
import { getTownRecord } from "@/lib/town-record";
import { isRoutine, type RecordRow, type Result, resultOf, RESULT_LABEL, SOURCE_NAME } from "@/lib/town-record-shared";
import { against, approved, bySource, type Board, follow, OUTCOMES, returns, split, type Stance } from "@/lib/town-votes";
import type { StatusKind } from "@/lib/visual";
import asks from "../../../../content/town-meeting/returns.json";

export const metadata = { title: "How the town votes" };

const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const millions = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)} million` : dollars(v));
const RESULT_KIND: Record<Result, StatusKind> = { passed: "done", failed: "urgent", postponed: "quiet", unknown: "open" };
const BOARDS: { key: Board; q: "sb" | "adv"; slug: string; name: string }[] = [
  { key: "select_board", q: "sb", slug: "select-board", name: "Select Board" },
  { key: "advisory", q: "adv", slug: "advisory", name: "Advisory Committee" },
];
const STANCES: Stance[] = ["support", "not_support"];

export default function VotesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Votes />
    </Suspense>
  );
}

async function Votes() {
  await connection();
  const all = await getTownRecord();
  const years = all.map((r) => r.meeting_date.slice(0, 4)).sort();
  const meetings = new Set(all.map((r) => r.tm_key)).size;
  const routine = all.filter(isRoutine);
  const sources = bySource(all);
  const spent = sources.reduce((t, s) => ({ budget: t.budget + s.budget, other: t.other + s.other }), { budget: 0, other: 0 });
  const unread = all.filter((r) => r.money_by === null).length;
  const came = returns(all, asks);
  const splits = split(all);

  return (
    <div className="space-y-8">
      <PageHeader title="How the town votes"
        intro={<>{all.length} articles at {meetings} Town Meetings, {years[0]} to {years.at(-1)}. What the boards advised and what voters did, in counts and dollars.{" "}
          <Link href="/town-meeting" className="whitespace-nowrap font-medium text-[var(--brand)] hover:underline">All articles →</Link></>} />

      <section aria-labelledby="follow">
        <h2 id="follow" className="mb-1 text-lg font-semibold text-[var(--brand)]">Does Town Meeting follow the boards?</h2>
        <p className="mb-3 max-w-3xl text-sm text-stone-600">
          Each count is articles; the dollars under it are what those articles asked to spend, leaving out the yearly operating budget.
          {" "}{routine.length} routine and consent articles are counted apart ({routine.filter((r) => resultOf(r) === "passed").length} passed).
          &ldquo;Set aside&rdquo; means postponed, passed over or referred back.
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          {BOARDS.map((b) => (
            <table key={b.key} className="w-full rounded-lg border border-stone-200 bg-white text-sm">
              <caption className="mb-1.5 text-left font-semibold">
                <span className="inline-flex items-center gap-1.5"><BodyIcon slug={b.slug} size={16} className="text-stone-500" />{b.name}</span>
              </caption>
              <thead>
                <tr className="text-left text-stone-500">
                  <th scope="col" className="px-3 py-2 font-normal">Advice</th>
                  {OUTCOMES.map((o) => <th key={o} scope="col" className="px-2 py-2 text-right font-normal">{RESULT_LABEL[o]}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 border-t border-stone-200">
                {STANCES.map((s) => {
                  const t = follow(all, b.key, s);
                  return (
                    <tr key={s}>
                      <th scope="row" className="px-3 py-2 text-left font-normal">
                        <span className="inline-flex items-center gap-1.5"><Icon name={POSITION[s].glyph} size={13} />{POSITION[s].label}</span>
                      </th>
                      {OUTCOMES.map((o) => (
                        <td key={o} className="px-2 py-2 text-right tabular-nums">
                          <Link href={`/town-meeting?${b.q}=${s}&result=${o}&noroutine=1`} className="text-[var(--brand)] hover:underline">
                            <span className="text-base font-semibold">{t[o].count}</span>
                          </Link>
                          <span className="block text-xs text-stone-500">{t[o].dollars ? millions(t[o].dollars) : "no money"}</span>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}
        </div>
        <div className="mt-3">
          <Fold sub id="split" title="When the two boards disagreed" gist={`${splits.length} articles`}>
            <Rows rows={splits} />
          </Fold>
        </div>
      </section>

      <section aria-labelledby="against">
        <h2 id="against" className="mb-1 text-lg font-semibold text-[var(--brand)]">When voters went the other way</h2>
        {[true, false].map((passed) => {
          const groups = against(all, passed);
          const count = groups.reduce((t, g) => t + g.rows.length, 0);
          return (
            <Fold key={String(passed)} sub id={passed ? "passed-anyway" : "failed-anyway"}
              title={passed ? "Passed although a board said no" : "Failed although a board said yes"}
              gist={`${count} articles: ${groups.map((g) => `${g.rows.length} ${g.group.toLowerCase()}`).join(", ")}`}>
              <div className="space-y-4">
                {groups.map((g) => (
                  <div key={g.group}>
                    <h4 className="mb-1.5 text-sm font-semibold text-stone-700">{g.group}</h4>
                    <Rows rows={g.rows} />
                  </div>
                ))}
              </div>
            </Fold>
          );
        })}
      </section>

      <section aria-labelledby="money">
        <h2 id="money" className="mb-1 text-lg font-semibold text-[var(--brand)]">What approved articles spend, and from where</h2>
        <p className="mb-3 max-w-3xl text-sm text-stone-600">
          Every passed article over the whole period, added up. This is not the tax bill: only the &ldquo;taxes&rdquo; row is raised from the
          levy, and borrowing is paid back over years, sometimes only after a <Link href="/elections" className="text-[var(--brand)] hover:underline">ballot vote</Link>.
        </p>
        <table className="w-full max-w-2xl rounded-lg border border-stone-200 bg-white text-sm">
          <thead>
            <tr className="text-stone-500">
              <th scope="col" className="px-3 py-2 text-left font-normal">Money from</th>
              <th scope="col" className="px-3 py-2 text-right font-normal">Operating budgets</th>
              <th scope="col" className="px-3 py-2 text-right font-normal">All other articles</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200 border-t border-stone-200 tabular-nums">
            {sources.map((s) => (
              <tr key={s.source}>
                <th scope="row" className="px-3 py-1.5 text-left font-normal first-letter:uppercase">{SOURCE_NAME[s.source] || "not named in the motion"}</th>
                <td className="px-3 py-1.5 text-right">{s.budget ? millions(s.budget) : "–"}</td>
                <td className="px-3 py-1.5 text-right">{s.other ? millions(s.other) : "–"}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <th scope="row" className="px-3 py-1.5 text-left">Total</th>
              <td className="px-3 py-1.5 text-right">{millions(spent.budget)}</td>
              <td className="px-3 py-1.5 text-right">{millions(spent.other)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-2 max-w-3xl text-xs text-stone-500">
          Not in the totals: {millions(approved(all, "save"))} put into savings, {millions(approved(all, "rescind"))} of earlier approvals cancelled,
          and spending caps on revolving funds. {unread} articles have not been read for money.
        </p>
      </section>

      <section aria-labelledby="returns">
        <h2 id="returns" className="mb-1 text-lg font-semibold text-[var(--brand)]">What came back</h2>
        <p className="mb-2 max-w-3xl text-sm text-stone-600">
          {came.length} requests that failed or were set aside and were brought to a later Town Meeting:{" "}
          {came.filter((c) => c.last === "passed").length} passed on the latest try. Matched by hand from the article titles and text, so some may be missing.
        </p>
        <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
          {came.map((c) => (
            <li key={c.ask} className="px-4 py-2.5">
              <p className="font-medium text-stone-900">{c.ask}</p>
              <ol className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                {c.tries.map((r, i) => (
                  <li key={`${r.tm_key}-${r.num}`} className="flex items-center gap-2">
                    {i > 0 && <Icon name="ChevronRight" size={13} className="text-stone-400" />}
                    <ArticleLink r={r}>{fmtDate(r.meeting_date, { month: "short", year: "numeric" })}, art. {r.num}</ArticleLink>
                    <Pill r={r} />
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      </section>

      <p className="border-t border-stone-200 pt-3 text-xs leading-relaxed text-stone-500">
        Advice is the latest recommendation printed or recorded before the vote; &ldquo;At Town Meeting&rdquo; and articles with no printed advice are left out.
        Results for 2013 to 2025 were read by computer rules from the annual reports, so check the linked page before quoting one. Money added from the
        floor to a budget is not counted separately. Nothing here measures whether services got better or worse.
      </p>
    </div>
  );
}

function ArticleLink({ r, children }: { r: RecordRow; children: React.ReactNode }) {
  return r.doc_id
    ? <Link href={`/documents/${r.doc_id}${r.page ? `?page=${r.page}` : ""}`} className="hover:text-[var(--brand)] hover:underline">{children}</Link>
    : <span>{children}</span>;
}

function Pill({ r }: { r: RecordRow }) {
  return <StatusPill kind={RESULT_KIND[resultOf(r)]}>{r.action ? ACTION[r.action].label : "No result"}</StatusPill>;
}

function Rows({ rows }: { rows: RecordRow[] }) {
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {rows.map((r) => {
        const amount = r.money.filter((l) => l.use === "spend").reduce((t, l) => t + l.amount, 0);
        return (
          <li key={`${r.tm_key}-${r.num}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm">
            <span className="min-w-0 flex-1 basis-64">
              <ArticleLink r={r}>{r.title}</ArticleLink>
              <span className="block text-xs text-stone-500">
                {fmtDate(r.meeting_date, { month: "short", year: "numeric" })}, art. {r.num}{amount ? ` · ${dollars(amount)}` : ""}
                {BOARDS.map((b) => r[b.key] ? ` · ${b.name}: ${POSITION[r[b.key]!].label.toLowerCase()}` : "")}
              </span>
            </span>
            <Pill r={r} />
          </li>
        );
      })}
    </ul>
  );
}
