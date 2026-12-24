import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Chapter, Panel } from "@/app/schools/parts";
import { AdviceMark, ArticleLine, countResults, RESULT_KIND, ResultBar, ResultPill } from "@/components/article-story";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { More } from "@/components/more";
import { Stat, StatStrip } from "@/components/stat-strip";
import { fmtDate, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { AreaMark, BodyIcon, Icon, Legend } from "@/components/visual";
import { getAreas } from "@/lib/areas";
import { getTownRecord } from "@/lib/town-record";
import { articleHref, isRoutine, type RecordRow, resultOf, RESULT_LABEL, SOURCE_NAME } from "@/lib/town-record-shared";
import { against, approved, type Board, bySource, follow, OUTCOMES, returns, split, type SourceRow, type Stance } from "@/lib/town-votes";
import { getView } from "@/lib/view";
import { STATUS } from "@/lib/visual";
import asks from "../../../../content/town-meeting/returns.json";

export const metadata = { title: "How the town votes" };

const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const millions = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)} million` : dollars(v));
const BOARDS: { key: Board; q: "sb" | "adv"; slug: string; name: string }[] = [
  { key: "select_board", q: "sb", slug: "select-board", name: "Select Board" },
  { key: "advisory", q: "adv", slug: "advisory", name: "Advisory Committee" },
];
const STANCES: Stance[] = ["support", "not_support"];
const LINK = "text-[var(--brand)] hover:underline";

export default function VotesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Votes />
    </Suspense>
  );
}

/** Town Meeting's votes beside the advice it was given (docs/town-article-design.md). Counts and dollars, no conclusions. */
async function Votes() {
  await connection();
  const [all, areas, view] = await Promise.all([getTownRecord(), getAreas(), getView()]);
  const research = view === "research";
  const years = all.map((r) => r.meeting_date.slice(0, 4)).sort();
  const meetings = new Set(all.map((r) => r.tm_key)).size;
  const voted = all.filter((r) => !isRoutine(r));
  const total = countResults(voted);
  const splits = split(all), came = returns(all, asks);
  const sources = bySource(all);
  const unread = all.filter((r) => r.money_by === null).length;
  /** Votes that went the way the board advised, of those that passed or failed. */
  const sided = (b: Board) => {
    const yes = follow(all, b, "support"), no = follow(all, b, "not_support");
    return { with: yes.passed.count + no.failed.count, of: yes.passed.count + yes.failed.count + no.passed.count + no.failed.count };
  };
  const [sb, adv] = [sided("select_board"), sided("advisory")];
  const byArea = areas.map((area) => ({ area, rows: voted.filter((r) => r.area_id === area.area_id) })).filter((x) => x.rows.length >= 5)
    .sort((a, b) => b.rows.length - a.rows.length);
  const most = byArea[0]?.rows.length ?? 1;

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <FamilyHead family="votes" at="/town-meeting/votes" className="" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">How the town votes</h1>
          <p className="mt-0.5 text-sm text-stone-600">What the boards advised and what voters did at {meetings} Town Meetings, {years[0]} to {years.at(-1)}, in counts and dollars.</p>
        </div>
        <StatStrip>
          <Stat icon="Check" label="Articles passed" value={`${total.passed} of ${voted.length}`} note={`${all.length - voted.length} routine ones not counted`} href="#follow" />
          <Stat icon="Landmark" label="With Select Board" value={`${sb.with} of ${sb.of}`} note="votes went the way it advised" href="#follow" />
          <Stat icon="Calculator" label="With Advisory" value={`${adv.with} of ${adv.of}`} note="votes went the way it advised" href="#follow" />
          <Stat icon="Scale" label="Boards split" value={String(splits.length)} note="one for, one against" href="#split" />
          <Stat icon="History" label="Asked again" value={String(came.length)} note={`${came.filter((c) => c.last === "passed").length} passed on the latest try`} href="#returns" />
        </StatStrip>
      </div>

      <Chapter id="follow" title="Does Town Meeting follow the boards?"
        answer={<>Each bar is every article where that board gave printed advice. Routine and consent articles are left out.</>}>
        <div className="grid gap-4 lg:grid-cols-2">
          {BOARDS.map((b) => (
            <Panel key={b.key} icon={b.slug === "advisory" ? "Calculator" : "Landmark"} title={b.name}>
              <div className="space-y-5">
                {STANCES.map((s) => {
                  const t = follow(all, b.key, s);
                  return <Bar key={s} label={s === "support" ? "When it backed an article" : "When it opposed one"} stance={s}
                    counts={Object.fromEntries(OUTCOMES.map((o) => [o, t[o].count])) as Counts}
                    href={(o) => `/town-meeting?${b.q}=${s}&result=${o}&noroutine=1`} />;
                })}
              </div>
            </Panel>
          ))}
        </div>
        <Legend className="mt-3" items={[{ kind: "done", label: "Passed" }, { kind: "quiet", label: "Set aside: postponed, passed over or referred back" }, { kind: "urgent", label: "Failed", icon: "X" }]} />
        <div className="mt-2">
          <Fold sub id="dollars" title="The same counts in dollars" gist="what those articles asked to spend" open={research}><DollarTable all={all} /></Fold>
          {[true, false].map((passed) => {
            const groups = against(all, passed);
            return (
              <Fold key={String(passed)} sub id={passed ? "passed-anyway" : "failed-anyway"} title={passed ? "Passed although a board said no" : "Failed although a board said yes"}
                gist={`${groups.reduce((t, g) => t + g.rows.length, 0)} articles`}>
                <div className="space-y-4">
                  {groups.map((g) => <div key={g.group}><h4 className="mb-1.5 text-sm font-semibold text-stone-700">{g.group} <span className="font-normal text-stone-500">{g.rows.length}</span></h4><Lines rows={g.rows} max={8} /></div>)}
                </div>
              </Fold>
            );
          })}
        </div>
      </Chapter>

      <Chapter id="split" title="When the two boards disagreed"
        answer={<>One board backed the article and the other opposed it {splits.length} times. This is what voters did.</>}>
        <Panel icon="Scale" title="Who was for it, and what happened">
          <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
            {([["select_board", "Select Board for, Advisory against"], ["advisory", "Advisory for, Select Board against"]] as const).map(([k, label]) => {
              const c = countResults(splits.filter((r) => r[k] === "support"));
              return <Bar key={k} label={label} counts={{ passed: c.passed, failed: c.failed, postponed: c.postponed }}
                href={(o) => `/town-meeting?sb=${k === "select_board" ? "support" : "not_support"}&adv=${k === "advisory" ? "support" : "not_support"}&result=${o}&noroutine=1`} />;
            })}
          </div>
        </Panel>
        <div className="mt-4"><Lines rows={splits} max={5} /></div>
      </Chapter>

      <Chapter id="areas" title="What comes to Town Meeting" answer="Articles by subject, longest bar first, and how each group came out. Routine articles are left out.">
        <Panel icon="Tag" title="By subject">
          <ul className="space-y-2.5">
            {byArea.map(({ area, rows }) => {
              const c = countResults(rows);
              return (
                <li key={area.area_id}>
                  <Link href={`/town-meeting?area=${area.area_id}&noroutine=1`} className="group grid items-center gap-x-4 gap-y-1 text-sm sm:grid-cols-[17rem_minmax(0,1fr)_11rem]">
                    <span className="flex min-w-0 items-center gap-2 text-stone-800 group-hover:underline"><AreaMark area={area} size={22} /><span className="min-w-0">{area.title}</span></span>
                    <span className="block" style={{ width: `${(rows.length / most) * 100}%` }}><ResultBar counts={c} className="h-3" /></span>
                    <span className="tabular-nums text-stone-600"><strong className="font-semibold text-stone-900">{rows.length}</strong>{c.failed ? `, ${c.failed} failed` : ""}{c.postponed ? `, ${c.postponed} set aside` : ""}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      </Chapter>

      <Chapter id="returns" title="What came back"
        answer={<>{came.length} requests failed or were set aside and went to a later Town Meeting. Matched by hand, so some may be missing.</>}>
        {(() => {
          const row = (c: (typeof came)[number]) => (
            <li key={c.ask} className="grid gap-x-6 gap-y-1.5 px-4 py-3 md:px-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
              <p className="font-medium leading-snug text-stone-900">{c.ask}</p>
              <ol className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
                {c.tries.map((r, i) => (
                  <li key={r.tm_key + r.num} className="flex items-center gap-2">
                    {i > 0 && <Icon name="ArrowRight" size={14} className="text-stone-400" />}
                    <Link href={articleHref(r)} title={r.title} className="inline-flex items-center gap-1.5 hover:underline"><span className="tabular-nums text-stone-700">{fmtDate(r.meeting_date, { month: "short", year: "numeric" })}</span><ResultPill r={r} /></Link>
                  </li>
                ))}
              </ol>
            </li>
          );
          const box = "divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white";
          const sorted = [...came].sort((a, b) => b.tries.at(-1)!.meeting_date.localeCompare(a.tries.at(-1)!.meeting_date));
          return <><ul className={box}>{sorted.slice(0, 8).map(row)}</ul><More count={sorted.length - 8} noun=""><ul className={box}>{sorted.slice(8).map(row)}</ul></More></>;
        })()}
      </Chapter>

      <Chapter id="money" title="What approved articles spend, and from where"
        answer={<>Every passed article over the whole period, added up. This is not the tax bill: only &ldquo;taxes&rdquo; is raised from the levy, and borrowing is paid back over years, sometimes only after a <Link href="/elections" className={LINK}>ballot vote</Link>.</>}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Sources title="All other articles" sources={sources} pick="other" />
          <Sources title="Yearly operating budgets" sources={sources} pick="budget" />
        </div>
        <p className="mt-3 max-w-3xl text-xs text-stone-500">
          Not in the totals: {millions(approved(all, "save"))} put into savings, {millions(approved(all, "rescind"))} of earlier approvals cancelled,
          and spending caps on revolving funds.{unread > 0 && ` ${unread} articles have not been read for money.`}
        </p>
      </Chapter>

      <p className="border-t border-stone-200 pt-3 text-xs leading-relaxed text-stone-500">
        Advice is the latest recommendation printed or recorded before the vote; &ldquo;At Town Meeting&rdquo; and articles with no printed advice are left out.
        Results for 2013 to 2025 were read by computer rules from the annual reports, so check the linked page before quoting one. Money added from the
        floor to a budget is not counted separately. Nothing here measures whether services got better or worse.
      </p>
      <SimpleFoot research={research} />
    </div>
  );
}

type Counts = Record<(typeof OUTCOMES)[number], number>;
const ORDER = ["passed", "postponed", "failed"] as const;

/** All the articles in one situation as one full-width bar, split by how they came out; each count opens its list. */
function Bar({ label, counts, href, stance }: { label: string; counts: Counts; href: (o: (typeof OUTCOMES)[number]) => string; stance?: Stance }) {
  const total = ORDER.reduce((t, o) => t + counts[o], 0), shown = ORDER.filter((o) => counts[o]);
  if (!total) return null;
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 text-sm text-stone-800">{stance && <AdviceMark position={stance} size={16} />}<span className="font-medium">{label}</span><span className="ml-auto tabular-nums text-stone-500">{total} article{total === 1 ? "" : "s"}</span></p>
      <div aria-hidden className="flex h-5 gap-0.5 overflow-hidden rounded">
        {shown.map((o) => <span key={o} title={`${RESULT_LABEL[o]}: ${counts[o]} of ${total}`} style={{ flexGrow: counts[o], flexBasis: 0, minWidth: 4, background: STATUS[RESULT_KIND[o]].color }} />)}
      </div>
      <p className="mt-1 flex flex-wrap gap-x-4 text-sm">
        {shown.map((o) => <Link key={o} href={href(o)} className={`${LINK} max-sm:py-1`}><strong className="font-semibold tabular-nums">{counts[o]}</strong> {RESULT_LABEL[o].toLowerCase()}</Link>)}
      </p>
    </div>
  );
}

function Lines({ rows, max }: { rows: RecordRow[]; max: number }) {
  const box = "divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white";
  const list = (some: RecordRow[]) => <ul className={box}>{some.map((r) => <ArticleLine key={r.tm_key + r.num} r={r} dated />)}</ul>;
  return <>{list(rows.slice(0, max))}<More count={rows.length - max} noun="">{list(rows.slice(max))}</More></>;
}

function Sources({ title, sources, pick }: { title: string; sources: SourceRow[]; pick: "budget" | "other" }) {
  const rows = sources.filter((s) => s[pick] > 0).sort((a, b) => b[pick] - a[pick]);
  const total = rows.reduce((t, s) => t + s[pick], 0), max = rows[0]?.[pick] ?? 1;
  return (
    <Panel icon="Banknote" title={title} note={`${millions(total)} in all`}>
      <ul className="space-y-2 text-sm">
        {rows.map((s) => (
          <li key={s.source} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_6.5rem] items-center gap-3">
            <span className="text-stone-700 first-letter:uppercase">{SOURCE_NAME[s.source] || "not named in the motion"}</span>
            <span aria-hidden className="h-3 rounded-sm bg-[var(--brand)]" style={{ width: `${Math.max(0.5, (s[pick] / max) * 100)}%` }} />
            <span className="text-right tabular-nums text-stone-900">{millions(s[pick])}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function DollarTable({ all }: { all: RecordRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full max-w-3xl text-sm">
        <thead><tr className="text-stone-500">
          <th scope="col" className="py-1.5 pr-3 text-left font-normal">Advice</th>
          {OUTCOMES.map((o) => <th key={o} scope="col" className="px-3 py-1.5 text-right font-normal">{RESULT_LABEL[o]}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-stone-200 border-t border-stone-200 tabular-nums">
          {BOARDS.flatMap((b) => STANCES.map((s) => {
            const t = follow(all, b.key, s);
            return (
              <tr key={b.key + s}>
                <th scope="row" className="py-1.5 pr-3 text-left font-normal"><span className="inline-flex items-center gap-1.5"><AdviceMark position={s} size={16} /><BodyIcon slug={b.slug} size={14} className="text-stone-500" />{b.name} {s === "support" ? "for" : "against"}</span></th>
                {OUTCOMES.map((o) => <td key={o} className="px-3 py-1.5 text-right">{t[o].dollars ? millions(t[o].dollars) : "–"}</td>)}
              </tr>
            );
          }))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-stone-500">Leaves out the yearly operating budget, which is many times everything else.</p>
    </div>
  );
}
