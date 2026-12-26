import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ReportNumbers, ReportPromises, ReportSource, ReportYears } from "@/components/body-reports";
import { PriorityBadge } from "@/components/capital-outlook";
import { FamilyHead } from "@/components/family-tabs";
import { FilterMenu } from "@/components/filter-menu";
import { Fold } from "@/components/fold";
import { seriesValue } from "@/components/history";
import { More } from "@/components/more";
import { OpenGaps } from "@/components/open-gaps";
import { OpenOnHash } from "@/components/open-on-hash";
import { PersonToken } from "@/components/person";
import { SectionNav } from "@/components/section-nav";
import { StaffRoles, StaffSource } from "@/components/staff-list";
import { Stat, StatStrip } from "@/components/stat-strip";
import { soonest, TopicSteps } from "@/components/topic-steps";
import { fmtDate, Loading, usd } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { getBoardDefs } from "@/lib/boards";
import { citeHref as askHref, type Entry, STAGE_LABEL } from "@/lib/capital";
import {
  type BudgetYear, type CapitalAsks, type DeptItem, type DoneList, fyLabel, getAsks, getBudget, getDepartment, getDeptItems, getDone, getHead, getHoldings, getPosts, getUnits, staffCount,
} from "@/lib/departments";
import { getGaps } from "@/lib/gaps";
import { getBodyHistory, tally } from "@/lib/history";
import { type Department, DEPARTMENTS } from "@/lib/org";
import { getTopicScores } from "@/lib/priority";
import { getStaff } from "@/lib/staff";
import { getTopicCards } from "@/lib/topic-cards";
import { getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";
import { BudgetBars, change, NewsRow, signed } from "../shared";

export async function generateMetadata({ params }: PageProps<"/departments/[id]">): Promise<Metadata> {
  const d = getDepartment((await params).id);
  return { title: d ? `${d.name} · Departments` : "Departments" };
}

export default function DepartmentPage({ params }: PageProps<"/departments/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Dept params={params} />
    </Suspense>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** One department: the news and the work on the first screen, then what it costs, owns and asks for, and whether it did what it said. */
async function Dept({ params }: { params: PageProps<"/departments/[id]">["params"] }) {
  const d = getDepartment((await params).id);
  if (!d) notFound();
  const [view, items, budget, asks, scores, gaps, posts] = await Promise.all([
    getView(), getDeptItems(d.id), getBudget(d.budget), getAsks(d.id), getTopicScores(), getGaps({ who: d.id }), getPosts(d),
  ]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const research = view === "research";
  const h = getBodyHistory(d.id), done = getDone(d), holdings = getHoldings(d), units = getUnits(d), head = getHead(d), staff = staffCount(d);
  const boards = getBoardDefs().filter((b) => b.history === d.id || (d.id === "town-administrator" && b.slug === "select-board"));
  const topics = scores.filter((t) => d.topics?.includes(t.topic_id) && t.status !== "closed");
  const cards = await getTopicCards(topics);
  const working = soonest(topics.map((topic) => ({ topic })), cards, done ? 3 : 4, today);
  const now = budget.at(-1), promises = h?.promises ?? [], kept = tally(promises);
  const owned = holdings.reduce((n, g) => n + g.rows.length, 0);

  const counted = (d.figures ?? []).flatMap((label) => { const s = h?.series.find((x) => x.label === label), p = s?.points.at(-1); return s && p ? [{ s, p }] : []; });
  const figures = [
    now && <Stat key="b" icon="Banknote" label={`Budget, ${fyLabel(now.fy)}`} value={usd(now.amount)} note={budgetNote(budget)} href="#budget" />,
    staff.named > 0 && <Stat key="s" icon="IdCard" label="Who works here" value={plural(staff.named, "person", "people")} note={staff.counted ? `and ${staff.counted} casual or seasonal` : "on the town's 2025 list"} href="#staff" />,
    ...(d.counts ?? []).map((c) => <Stat key={c.label} icon={c.icon} label={c.label} value={c.value} note={c.note} href={h?.series.length ? "#busy" : "#years"} />),
    ...counted.map(({ s, p }) => <Stat key={s.label} icon="TrendingUp" label={SHORT[s.label] ?? s.label} value={`${seriesValue(p.value, s.unit)}${s.unit === "pct" ? "%" : s.unit === "tons" ? " tons" : ""}`} note={`in ${p.year}`} href="#busy" />),
    asks.next && asks.next.total > 0 && <Stat key="a" icon="Construction" label={`Asks to buy, ${fyLabel(asks.next.fy)}`} value={usd(asks.next.total)} note={plural(asks.next.entries.length, "item")} href="#buy" />,
    promises.length >= 3 && <Stat key="p" icon="Check" label="Plans reported done" value={`${kept.done} of ${promises.length}`} note={kept.no_word ? `${kept.no_word} never mentioned again` : "by its later reports"} href="#promises" />,
  ].filter((x) => !!x).slice(0, 5);

  const left = [
    working.length > 0 && <TopicSteps key="t" title="What it is working on" topics={working} cards={cards} empty="" />,
    done && done.items.length > 0 && <DoneCard key="d" done={done} research={research} />,
  ].filter((x) => !!x);
  const rows = Math.min(items.length, left.length > 1 ? 6 : 4);
  const lately = items.length > 0 || posts.length > 0 ? <Lately key="l" items={items} posts={posts} today={today} rows={rows} /> : null;
  const money = budget.length > 1 ? <BudgetCard key="m" rows={budget} d={d} research={research} /> : null;
  // The budget goes under whichever column is shorter (rough heights in pixels), so neither ends in a blank.
  const tall = { left: working.length * 100 + (done ? 60 + Math.min(done.items.length, 4) * 45 + (done.challenges.length ? 70 : 0) : 0), right: rows * 62 + (items.length > rows ? 40 : 0) };
  const under = lately && money && tall.left + 40 < tall.right ? "left" : "right";
  const right = left.length ? [lately, under === "right" && money].filter((x) => !!x) : lately && money ? [money] : [];
  const main = left.length ? [...left, under === "left" && money].filter((x) => !!x) : [lately ?? money].filter((x) => !!x);

  const nav = [
    { id: "now", label: "Right now" }, ...(gaps.length ? [{ id: "unanswered", label: "Open questions" }] : []), ...(h?.series.length ? [{ id: "busy", label: "How busy" }] : []),
    ...(asks.next || asks.past.length ? [{ id: "buy", label: "Asks to buy" }] : []), ...(owned ? [{ id: "owns", label: "Looks after" }] : []),
    ...(units.length ? [{ id: "staff", label: "Who works here" }] : []), ...(promises.length ? [{ id: "promises", label: "Did it do it?" }] : []), ...(h ? [{ id: "years", label: "Year by year" }] : []),
  ];

  return (
    <div>
      <OpenOnHash />
      <FamilyHead family="departments" at="/departments" className="pb-2" name={<span className="inline-flex items-center gap-2.5"><BodyIcon slug={d.id} name={d.name} size={24} />{d.name}</span>}
        line={<span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
          {head && <span className="inline-flex items-center gap-1.5"><PersonToken name={head.name} size={22} /><span><span className="font-medium text-stone-800">{head.name}</span>, {head.title.replace(/\/EMT.*$/, "")}</span></span>}
          {boards.map((b) => <Link key={b.slug} href={`/boards/${b.slug}`} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="Users" size={14} />{b.slug === d.id ? "The board" : b.name} →</Link>)}
        </span>}
        side={<span className="max-sm:hidden"><FilterMenu label="Department" all="All departments" allHref="/departments" current={d.id} end
          options={[...DEPARTMENTS].sort((x, y) => x.name.localeCompare(y.name)).map((x) => ({ key: x.id, label: x.name, href: `/departments/${x.id}`, icon: <BodyIcon slug={x.id} name={x.name} size={16} className="text-stone-500" /> }))} /></span>} />
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 pb-2">
        <p className="min-w-0 max-w-4xl flex-1 basis-80 leading-snug text-stone-700">{d.about}</p>
        {d.links && (
          <ul className="flex flex-wrap gap-2">
            {d.links.map((l) => <li key={l.href}><Link href={l.href} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 text-sm font-medium text-[var(--brand)] hover:bg-stone-50"><Icon name={l.icon} size={14} />{l.label}</Link></li>)}
          </ul>
        )}
      </div>
      <SectionNav items={nav} />

      <div id="now" className="flex scroll-mt-28 flex-col gap-4 pt-4">
        {figures.length > 1 && <div className="max-lg:order-last"><StatStrip>{figures}</StatStrip></div>}
        <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
          <div className={`flex flex-col gap-4 ${right.length ? "lg:col-span-7" : "lg:col-span-12"}`}>{main}</div>
          {right.length > 0 && <div className="flex flex-col gap-4 lg:col-span-5">{right}</div>}
        </div>
      </div>

      <div className="mt-6">
        {gaps.length > 0 && (
          <Fold id="unanswered" title="Questions the record doesn't answer yet" gist={plural(gaps.length, "question")} open={research}>
            <OpenGaps gaps={gaps} showWho={false} research={research} />
          </Fold>
        )}
        {h && h.series.length > 0 && (
          <Fold id="busy" title="How busy is it?" gist={`${plural(h.series.length, "count")} from its annual reports`} open={research}>
            <ReportNumbers h={h} research={research} />
          </Fold>
        )}
        {(asks.next || asks.past.length > 0) && (
          <Fold id="buy" title="What does it want to buy?" open={research}
            gist={asks.next ? `${plural(asks.next.entries.length, "item")}, ${usd(asks.next.total)}, for ${fyLabel(asks.next.fy)}` : `${plural(asks.past.length, "item")} in earlier years`}>
            <Asks asks={asks} research={research} />
          </Fold>
        )}
        {owned > 0 && (
          <Fold id="owns" title="What does it look after?" open={research} gist={holdings.map((g) => `${g.rows.length} ${g.label.toLowerCase()}`).join(", ")}>
            <Holdings groups={holdings} />
          </Fold>
        )}
        {units.length > 0 && (
          <Fold id="staff" title="Who works here?" open={research} gist={`${plural(staff.named, "person", "people")} by job title${staff.counted ? `, ${staff.counted} counted` : ""}`}>
            <div className={units.length > 1 ? "grid gap-x-10 gap-y-4 lg:grid-cols-2" : "max-w-4xl"}>
              {units.map((u) => (
                <div key={u.name}>
                  {units.length > 1 && <h3 className="border-b border-stone-200 pb-1 font-semibold text-stone-900">{u.name}</h3>}
                  <StaffRoles d={u} />
                </div>
              ))}
            </div>
            <div className="mt-4"><StaffSource source={getStaff().source} /></div>
          </Fold>
        )}
        {h && promises.length > 0 && (
          <Fold id="promises" title="Did it do what it said it would?" open={research} gist={`${kept.done} of ${promises.length} plans reported done${kept.no_word ? `, ${kept.no_word} never mentioned again` : ""}`}>
            <ReportPromises h={h} research={research} />
          </Fold>
        )}
        {h && (
          <Fold id="years" title="Year by year" open={research} gist={`Its annual reports, ${h.years[0]}–${h.years.at(-1)}`}>
            <ReportYears h={h} research={research} />
            <div className="mt-4"><ReportSource h={h} /></div>
          </Fold>
        )}
      </div>
    </div>
  );
}

/** Report labels too long for the strip. */
const SHORT: Record<string, string> = {
  "Refuse hauled to Wheelabrator (incinerator)": "Trash hauled", "Property tax rate per $1,000 of assessed value": "Tax rate per $1,000",
  "Average single-family home assessment": "Average home value", "Field and gym use permits issued": "Field and gym permits", "Recreation Department registrations": "Program sign-ups",
  "Federal veterans benefit claims processed": "Federal claims filed", "Rides provided to veterans for appointments": "Rides to appointments", "Annual town election turnout": "Town election turnout",
  "Residents with library cards": "Library cards", "Total permits issued": "Permits issued",
};

function budgetNote(rows: BudgetYear[]) {
  const a = rows[0], z = rows.at(-1)!;
  return rows.length > 1 ? `${signed(change(a.amount, z.amount))} since ${fyLabel(a.fy)}` : z.proposed ? "as asked of Town Meeting" : "voted";
}

const CARD = "overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm";
function CardHead({ icon, id, title, action }: { icon: IconName; id: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-stone-200 bg-stone-50 px-4 py-2.5 md:px-5">
      <h2 id={id} className="flex items-center gap-2 font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]"><Icon name={icon} size={18} className="text-[var(--brand)]" />{title}</h2>
      {action}
    </div>
  );
}

/** Where boards took it up, newest first, and the notices it has posted in the last month. */
function Lately({ items, posts, today, rows }: { items: DeptItem[]; posts: Awaited<ReturnType<typeof getPosts>>; today: string; rows: number }) {
  const recent = posts.filter((p) => Date.parse(today) - Date.parse(p.date) < 31 * 864e5).slice(0, 3);
  const rest = items.slice(rows, rows + 15);
  return (
    <section id="lately" aria-labelledby="lately-title" className={`scroll-mt-28 ${CARD}`}>
      <CardHead icon="CalendarDays" id="lately-title" title="Lately at meetings" />
      {recent.length > 0 && (
        <div className="border-b border-stone-100 bg-[var(--brand)]/5 px-4 py-2 text-sm md:px-5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-600"><Icon name="Megaphone" size={13} className="text-[var(--brand)]" />Notices it posted</p>
          <ul>{recent.map((p) => (
            <li key={p.id} className="mt-0.5 flex items-baseline gap-2"><span className="shrink-0 text-xs tabular-nums text-stone-500">{fmtDate(p.date, { month: "short", day: "numeric" })}</span>
              <Link href={`/documents/${p.id}`} className="line-clamp-1 text-stone-900 hover:underline">{calm(p.title)}</Link></li>
          ))}</ul>
        </div>
      )}
      {items.length ? <ul className="divide-y divide-stone-100">{items.slice(0, rows).map((i) => <NewsRow key={`${i.meeting}-${i.idx}`} i={i} />)}</ul>
        : <p className="p-4 text-sm text-stone-600">No board has taken it up in the last year.</p>}
      {rest.length > 0 && <div className="border-t border-stone-100 px-4 pb-2 md:px-5"><More className="!mt-1" count={rest.length} noun="from the last year"><ul className="-mx-4 divide-y divide-stone-100 md:-mx-5">{rest.map((i) => <NewsRow key={`${i.meeting}-${i.idx}`} i={i} />)}</ul></More></div>}
    </section>
  );
}
/** A title in capitals reads as shouting: "TEMPORARY WATER SERVICE" -> "Temporary water service". */
const calm = (t: string) => (t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t);

/** Its own account of the year: what got done, and what it says is hard. */
function DoneCard({ done, research }: { done: DoneList; research: boolean }) {
  const first = done.items.slice(0, 4), rest = done.items.slice(4);
  const row = (x: DoneList["items"][number]) => (
    <li key={x.what} className="flex gap-2 py-1.5 text-sm leading-snug"><Icon name="Check" size={15} className="mt-0.5 shrink-0 text-emerald-700" />
      <span className="min-w-0 text-stone-800">{x.what}{research && x.quote && <span className="block text-xs text-stone-500">“{x.quote}”</span>}</span></li>
  );
  return (
    <section id="done" aria-labelledby="done-title" className={`scroll-mt-28 ${CARD}`}>
      <CardHead icon="ListChecks" id="done-title" title={done.title} action={done.href && <Link href={done.href} className="shrink-0 text-right text-xs text-[var(--brand)] hover:underline">{done.note} →</Link>} />
      <div className="px-4 py-2 md:px-5">
        <ul>{first.map(row)}</ul>
        <More className="!mt-0" count={rest.length} noun=""><ul className="-mt-3">{rest.map(row)}</ul></More>
        {done.challenges.length > 0 && (
          <div className="mt-1 border-t border-stone-100 pt-2 text-sm">
            <p className="flex items-center gap-1.5 font-semibold text-stone-900"><Icon name="TriangleAlert" size={14} className="text-[var(--status-attention)]" />What it says is hard <span className="font-normal text-stone-500">({done.from})</span></p>
            <ul className="mt-0.5 list-disc space-y-0.5 pl-9 text-stone-700 marker:text-stone-400">{done.challenges.slice(0, 2).map((c) => <li key={c}>{c}</li>)}</ul>
          </div>
        )}
      </div>
    </section>
  );
}

function BudgetCard({ rows, d, research }: { rows: BudgetYear[]; d: Department; research: boolean }) {
  const a = rows[0], z = rows.at(-1)!, y = rows.at(-2);
  return (
    <section id="budget" aria-labelledby="budget-title" className={`scroll-mt-28 ${CARD}`}>
      <CardHead icon="Banknote" id="budget-title" title="Its budget" action={<Link href="/budget" className="shrink-0 text-xs text-[var(--brand)] hover:underline">The whole budget →</Link>} />
      <div className="px-4 py-3 md:px-5">
        <BudgetBars rows={rows} />
        <p className="mt-2 text-sm text-stone-700">
          {signed(change(a.amount, z.amount)).replace("+", "Up ").replace("−", "Down ").replace("no change", "Unchanged")} since {fyLabel(a.fy)}, before inflation{y && y.fy === z.fy - 1 && <>; {signed(change(y.amount, z.amount))} on the year before</>}.
          {z.proposed && <> {fyLabel(z.fy)} is what was asked of Town Meeting.</>}{research && z.url && <> <a href={z.url} className="text-xs text-[var(--brand)] hover:underline">Budget document ↗</a></>}
        </p>
        <p className="mt-1 text-xs text-stone-500">{d.budgetNote && <>{d.budgetNote} </>}Health insurance, pensions and big purchases are budgeted elsewhere.</p>
      </div>
    </section>
  );
}

function AskRow({ e, year, research }: { e: Entry; year?: boolean; research: boolean }) {
  const s = STAGE_LABEL[e.outcome];
  return (
    <li className="flex items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm max-sm:flex-col">
      <span className="min-w-0 text-stone-900 sm:flex-1">{e.item}{year && <span className="text-stone-500"> · {fyLabel(e.fy)}</span>}{research && e.rows[0] && <> <Link href={askHref(e.rows[0])} className="text-xs text-[var(--brand)] hover:underline">Source</Link></>}</span>
      <span className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:justify-between">{e.priority ? <PriorityBadge p={e.priority} /> : <StatusPill kind={s.kind}>{s.label}</StatusPill>}
        <span className="w-20 text-right font-semibold tabular-nums text-stone-900">{e.amount != null ? usd(e.amount) : "–"}</span></span>
    </li>
  );
}
function Asks({ asks, research }: { asks: CapitalAsks; research: boolean }) {
  const shown = asks.next ? asks.next.entries : [];
  const past = asks.past.slice(0, research ? 20 : 6), rest = asks.past.slice(past.length);
  const list = (rows: Entry[], year?: boolean) => <ul className="divide-y divide-stone-100">{rows.map((e) => <AskRow key={e.key} e={e} year={year} research={research} />)}</ul>;
  return (
    <>
      <p className="mb-3 max-w-3xl text-sm text-stone-600">Vehicles, equipment and building work too big for the yearly budget. Town Meeting has the final vote on each.</p>
      <div className={`grid gap-x-10 gap-y-5 ${shown.length && past.length ? "lg:grid-cols-2" : "max-w-4xl"} [&>*]:min-w-0`}>
        {asks.next && <div><h3 className="border-b border-stone-200 pb-1 font-semibold text-stone-900">Asked for {fyLabel(asks.next.fy)}</h3>{list(shown)}</div>}
        {past.length > 0 && (
          <div><h3 className="border-b border-stone-200 pb-1 font-semibold text-stone-900">Before that{asks.putOff > 0 && <span className="font-normal text-stone-500">: {asks.putOff} put off or not funded</span>}</h3>
            {list(past, true)}<More count={rest.length} noun="">{list(rest, true)}</More></div>
        )}
      </div>
      <p className="mt-3 text-sm"><Link href="/capital" className="text-[var(--brand)] hover:underline">The whole capital plan →</Link></p>
    </>
  );
}

function Holdings({ groups }: { groups: ReturnType<typeof getHoldings> }) {
  return (
    <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2 [&>*]:min-w-0">
      {groups.map((g) => (
        <div key={g.label}>
          <h3 className="flex items-baseline justify-between gap-3 border-b border-stone-200 pb-1 font-semibold text-stone-900">
            <span className="inline-flex items-center gap-2"><Icon name={g.icon} size={16} className="text-[var(--brand)]" />{g.label}</span>
            <Link href={`/assets?dept=${g.dept}#list`} className="text-sm font-normal text-[var(--brand)] hover:underline">{g.rows.length > 5 ? `All ${g.rows.length}` : "Details"} →</Link>
          </h3>
          <ul className="divide-y divide-stone-100 text-sm">
            {g.rows.slice(0, 5).map((a) => (
              <li key={a.id} className="flex items-baseline justify-between gap-3 py-1.5">
                <Link href={`/assets#${a.id}`} className="min-w-0 text-stone-800 hover:underline">{a.name}</Link>
                <span className="shrink-0 tabular-nums text-stone-500">{a.acres ? `${a.acres} acres` : a.year ?? (a.sqft ? `${a.sqft.toLocaleString("en-US")} sq ft` : "")}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
