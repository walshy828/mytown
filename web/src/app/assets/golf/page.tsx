import Link from "next/link";
import { Suspense } from "react";
import { ArticleStory } from "@/components/article-story";
import { CourseMap } from "@/components/course-map";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { More } from "@/components/more";
import { OpenOnHash } from "@/components/open-on-hash";
import { SectionNav } from "@/components/section-nav";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TmArticleList, tmRows } from "@/components/tm-article-list";
import { TopicSteps } from "@/components/topic-steps";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { getBoardNews } from "@/lib/board-news";
import { aerialMarks, type Cite, type Dated, getGolf, type GolfData, type Labeled, type PaidFrom, townShare } from "@/lib/golf";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import type { RecordRow } from "@/lib/town-record-shared";
import { getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";
import { Bar, Chapter, millions, money, Panel } from "../../schools/parts";
import { todayHere } from "../../schools/shared";
import photo from "./course.webp";

export const metadata = { title: "Town golf course" };

const SECTIONS = [
  { id: "now", label: "At a glance" }, { id: "revenue", label: "Who plays" }, { id: "money", label: "Where the money goes" }, { id: "irrigation", label: "What needs fixing" },
  { id: "operator", label: "Who runs it" }, { id: "paid", label: "What it cost" }, { id: "history", label: "How we got it" }, { id: "missing", label: "What's missing" },
];
const STATUS = {
  paying: { kind: "attention", label: "Still being paid" }, paid: { kind: "done", label: "Paid off" }, approved: { kind: "done", label: "Approved" },
} as const;
const FROM: Record<PaidFrom, string> = {
  exclusion: "Borrowing outside the tax limit", cpa: "Community Preservation money", borrowing: "Other town borrowing", fund: "The course's own fund",
};
const num = (n: number) => n.toLocaleString("en-US");
const link = "text-[var(--brand)] hover:underline";
const card = "rounded-2xl border border-stone-200 bg-white";

/** A source link, in Research only (docs/visual-language.md §9). */
function Src({ c, also, show }: { c: Cite; also?: Cite; show: boolean }) {
  if (!show) return null;
  return <>{[c, ...(also ? [also] : [])].map((x) => <span key={x.href + x.label}> <a href={x.href} className={`text-xs ${link}`}>{x.label}</a></span>)}</>;
}

export default function GolfPage() {
  return <Suspense fallback={<Loading />}><Golf /></Suspense>;
}

async function Golf() {
  const g = getGolf();
  const [view, scores, votes] = await Promise.all([getView(), getTopicScores(), tmRows((r) => r.topic_id === g?.topic || /golf/i.test(r.title))]);
  const research = view === "research", today = todayHere(), news = await getBoardNews(today);
  const head = <FamilyHead family="money" at="/assets" className="pb-2" name={g?.name ?? "Town golf course"} line="The town's nine-hole public course: who plays, what it earns, what it needs and how the town came to own it." />;
  if (!g) return <>{head}<Empty>The golf course page has not been built yet. Run <code>python -m towndigest.golf</code> in the worker.</Empty></>;

  const topics = scores.filter((t) => t.topic_id === g.topic && t.status !== "closed"), cards = await getTopicCards(topics);
  const committee = news.find((b) => b.slug === g.board);
  const first = g.seasons[0], last = g.seasons.at(-1)!, paid = g.seasons.filter((s) => s.gross !== null).at(-1)!;
  const aside = g.fund.now.set_aside.reduce((t, x) => t + x.usd, 0);
  const article = votes.find((r) => r.tm_key === g.irrigation.article.meeting && r.num === g.irrigation.article.num);

  return (
    <div>
      <OpenOnHash />
      {head}
      <SectionNav items={SECTIONS} />
      <div className="space-y-12 pt-4">
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            <Stat icon="Flag" label={`Rounds in ${last.year}`} value={num(last.rounds)} href="#revenue" note={`Up ${Math.round((last.rounds / first.rounds - 1) * 100)}% since ${first.year}`} />
            <Stat icon="Banknote" label={`Taken in, ${paid.year}`} value={money(paid.gross!)} href="#money" note="The latest year published" />
            <Stat icon="Landmark" label="Town's share of that" value={money(Math.round(townShare(paid.gross!, g.deal) / 100) * 100)} href="#money" note={`Our estimate, ${Math.round((townShare(paid.gross!, g.deal) / paid.gross!) * 100)}% of the total`} />
            <Stat icon="PiggyBank" label="In the golf fund" value={money(g.fund.now.balance)} href="#fund" note={`${money(aside)} of it already set aside`} />
            <Stat icon="Droplets" label="New irrigation" value={millions(g.irrigation.total, 2)} href="#irrigation" note="Approved; bids planned for April" />
          </StatStrip>
          <Aerial g={g} research={research} />
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            {topics.length > 0 && <TopicSteps title="What's being decided" topics={topics.map((topic) => ({ topic }))} cards={cards} empty="" stacked all={{ href: `/topics/${g.topic}`, label: "Full story →" }} />}
            <WhoDoesWhat g={g} committee={committee} />
          </div>
        </div>

        <Players g={g} research={research} />
        <MoneyFlow g={g} research={research} />
        <Fixing g={g} article={article} research={research} />
        <Operator g={g} year={Number(today.slice(0, 4))} research={research} />
        <Cost g={g} research={research} />
        <History g={g} votes={votes} research={research} />
        <Missing g={g} research={research} />
      </div>
      <p className="mt-6 text-xs text-stone-500">Put together from town records and local news as of {fmtDate(g.as_of, { month: "long", day: "numeric", year: "numeric" })}.</p>
      <SimpleFoot research={research} />
    </div>
  );
}

/** The photo with the parcel and the nine holes drawn over it (components/course-map.tsx). */
function Aerial({ g, research }: { g: GolfData; research: boolean }) {
  const { outline, labels, holes, hazards } = aerialMarks(g.aerial, g.scorecard.holes, photo);
  return (
    <section aria-label="The course, hole by hole" className={`overflow-hidden shadow-sm ${card}`}>
      <CourseMap photo={photo} outline={outline} labels={labels} hazards={hazards} alt={`The course from above, ${g.aerial.taken}, with its nine holes`}
        holes={research ? holes : holes.map((h) => ({ ...h, notes: h.notes.map((n) => ({ text: n.text })) }))} />
      <p className="flex flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-stone-100 px-4 py-2.5 text-xs text-stone-500">
        <span>The solid white line is the town&apos;s {g.land.acres} acres. Hole lines and markers are approximate; distances are from {g.scorecard.source}.</span>
        <span>Photo: <a href={g.aerial.cite.href} className="underline decoration-stone-300 hover:text-stone-700">{g.aerial.credit}</a>, {g.aerial.taken}. Colors enhanced, and everything outside the course blurred.</span>
      </p>
    </section>
  );
}

function WhoDoesWhat({ g, committee }: { g: GolfData; committee?: Awaited<ReturnType<typeof getBoardNews>>[number] }) {
  const y = g.operator.years;
  const rows: { icon: React.ReactNode; label: string; body: React.ReactNode }[] = [
    { icon: <Icon name="MapPin" size={16} />, label: "Play", body: <>{g.address}, open to everyone. About {money(g.fee.round)} a round, a Select Board member said in October 2026.</> },
    { icon: <Icon name="Briefcase" size={16} />, label: "Runs it", body: <><a href="#operator" className={link}>{g.operator.company}</a>, under contract through {y.to + y.used}</> },
    { icon: <BodyIcon slug={g.board} size={16} />, label: "Oversees it", body: <><Link href={`/boards/${g.board}`} className={link}>Golf Course Committee</Link>
      {committee?.headline && <span className="block text-stone-600">{fmtDate(committee.headline.date, { month: "short", day: "numeric" })}: <Link href={`/meetings/${committee.headline.meeting}`} className="hover:underline">{committee.headline.text}</Link></span>}</> },
    { icon: <Icon name="Trees" size={16} />, label: "Protects it", body: <><Link href="/boards/conservation" className={link}>Conservation Commission</Link> and Sudbury Valley Trustees, through a <a href="#protected" className={link}>restriction on the land</a></> },
  ];
  return (
    <section aria-labelledby="who" className={`shadow-sm ${card}`}>
      <h2 id="who" className="px-4 pt-3 text-sm font-semibold text-stone-900">Who does what</h2>
      <dl className="divide-y divide-stone-100 px-4 pb-1.5 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 py-2">
            <dt className="flex items-start gap-2 text-stone-600"><span className="mt-0.5 shrink-0 text-[var(--brand)]">{r.icon}</span>{r.label}</dt><dd className="leading-snug text-stone-800">{r.body}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const Swatch = ({ light, children }: { light?: boolean; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1.5"><span aria-hidden className={`h-3 w-3 rounded-sm ${light ? "bg-[var(--brand)]/35" : "bg-[var(--brand)]"}`} />{children}</span>
);

/** One bar a year; `dark` is the part of `value` drawn solid (all of it when left out). */
function Years({ rows, max }: { rows: { year: number; value: number | null; dark?: number; note: React.ReactNode }[]; max: number }) {
  return (
    <div className="space-y-2 text-sm">
      {rows.map((r) => {
        const dark = r.dark ?? r.value ?? 0;
        return (
          <div key={r.year} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3">
            <span className="tabular-nums text-stone-700">{r.year}</span>
            {r.value === null ? <span aria-hidden className="h-4 rounded-sm border border-dashed border-stone-400" /> : (
              <span aria-hidden className="flex h-4 overflow-hidden rounded-sm bg-stone-100"><span className="bg-[var(--brand)]" style={{ width: `${(dark / max) * 100}%` }} /><span className="bg-[var(--brand)]/35" style={{ width: `${((r.value - dark) / max) * 100}%` }} /></span>
            )}
            <span className="min-w-[4.5rem] text-right tabular-nums text-stone-800">{r.note}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Label on the left, words on the right, hairlines between. */
function Rows({ rows, research }: { rows: { label: string; text: string; cite: Cite; also?: Cite }[]; research: boolean }) {
  return (
    <dl className="divide-y divide-stone-100 text-sm">
      {rows.map((r) => (
        <div key={r.label + r.text} className="grid gap-x-4 py-2 sm:grid-cols-[9rem_minmax(0,1fr)]"><dt className="font-medium text-stone-900">{r.label}</dt><dd className="text-stone-700">{r.text}<Src c={r.cite} also={r.also} show={research} /></dd></div>
      ))}
    </dl>
  );
}
const dated = (l: Dated[]) => l.map((d) => ({ ...d, label: d.when }));

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className={`overflow-x-auto ${card}`}>
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-stone-500"><tr>{head.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-stone-100 border-t border-stone-100 align-top tabular-nums [&_td]:px-3 [&_td]:py-2">{children}</tbody>
      </table>
    </div>
  );
}

function Players({ g, research }: { g: GolfData; research: boolean }) {
  const first = g.seasons[0], last = g.seasons.at(-1)!, holes = g.scorecard.holes;
  const total = (of: (h: (typeof holes)[number]) => number) => holes.reduce((t, h) => t + of(h), 0);
  return (
    <Chapter id="revenue" title="Who plays, and how much?"
      answer={<>Play has gone up every season on record, from {num(first.rounds)} rounds in {first.year} to {num(last.rounds)} in {last.year}.</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon="TrendingUp" title="Rounds played each season">
          <Years max={Math.max(...g.seasons.map((s) => s.rounds))} rows={g.seasons.map((s) => ({ year: s.year, value: s.rounds, note: num(s.rounds) }))} />
          {research && <p className="mt-3 text-xs text-stone-500">Sources:<Src c={first.cite} also={last.cite} show /></p>}
        </Panel>
        <Panel icon="Users" title="Who uses it"><Rows rows={g.use} research={research} /></Panel>
      </div>
      <div className="mt-3"><Fold sub id="scorecard" title="The scorecard" gist={`${holes.length} holes, par ${total((h) => h.par)}, ${num(total((h) => h.yards.blue))} yards`} open={research}>
        <Table head={["Hole", "Par", "Blue tees", "White tees", "Gold tees", "Difficulty (1 is hardest)"]}>
          {holes.map((h) => <tr key={h.n}><td className="font-medium text-stone-900">{h.n}</td><td>{h.par}</td><td>{h.yards.blue}</td><td>{h.yards.white}</td><td>{h.yards.gold}</td><td>{h.rank}</td></tr>)}
          <tr className="font-semibold text-stone-900"><td>All</td><td>{total((h) => h.par)}</td><td>{num(total((h) => h.yards.blue))}</td><td>{num(total((h) => h.yards.white))}</td><td>{num(total((h) => h.yards.gold))}</td><td /></tr>
        </Table>
        <p className="mt-2 text-xs text-stone-500">Distances in yards, from {g.scorecard.source}. The tees on holes 6 and 7 were moved in 2023, so theirs may have changed.</p>
      </Fold></div>
    </Chapter>
  );
}

function MoneyFlow({ g, research }: { g: GolfData; research: boolean }) {
  const known = g.seasons.filter((s) => s.gross !== null), last = known.at(-1)!, share = townShare(last.gross!, g.deal), rounds = g.seasons.at(-1)!;
  const now = g.fund.now, aside = now.set_aside.reduce((t, x) => t + x.usd, 0);
  const parts = [...now.set_aside.map((x) => ({ ...x, free: false })), { label: "Not set aside", usd: now.balance - aside, free: true }];
  return (
    <Chapter id="money" title="Where does the money go?"
      answer={<>Most of it stays with the company that runs the course, which pays the running costs. Of the {money(last.gross!)} taken in during {last.year}, the town&apos;s share came to
        about {money(share)}, or {Math.round((share / last.gross!) * 100)} cents of each dollar. That goes into a fund used only for the course.</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon="Banknote" title="What the course takes in" note={<span className="flex flex-wrap gap-x-4"><Swatch>Town&apos;s share</Swatch><Swatch light>Left with the company, before its costs</Swatch></span>}>
          <Years max={Math.max(...known.map((s) => s.gross!))} rows={g.seasons.map((s) => ({ year: s.year, value: s.gross, dark: s.gross === null ? 0 : townShare(s.gross, g.deal), note: s.gross === null ? <span className="text-stone-500">Not published</span> : money(s.gross) }))} />
          <p className="mt-3 text-xs text-stone-500">The town&apos;s share is worked out here: {g.deal.low_rate * 100}% of the first {money(g.deal.threshold)}, then {g.deal.high_rate * 100}%.
            {" "}What the company spends and earns <a href="#missing" className={link}>isn&apos;t published</a>.</p>
        </Panel>
        <Panel id="fund" icon="PiggyBank" title={`The golf fund: ${money(now.balance)}`} note={`${now.as_of}, after ${money(now.received)} came in from the company this season`}>
          <div className="space-y-2">{parts.map((p) => <Bar key={p.label} label={p.free ? <strong className="font-semibold text-stone-900">{p.label}</strong> : `Set aside: ${p.label.toLowerCase()}`} value={p.usd} max={now.balance} tone={p.free ? "brand" : "muted"} />)}</div>
          <p className="mt-3 text-sm text-stone-600">{g.fund.intro}<Src c={now.cite} show={research} /></p>
        </Panel>
      </div>
      <div className="mt-3">
        <Fold sub id="fees" title="What would a higher price bring in?" gist={`About ${money(g.fee.round)} a round now`} open={research}>
          <p className="mb-3 max-w-3xl text-sm text-stone-700">{g.fee.note}<Src c={g.fee.cite} show={research} /> Because of the split, most of any increase goes to the company.</p>
          <Table head={["Added to each round", "More taken in a year", "Town's part", "Company's part"]}>
            {[1.5, 5, 7, 8].map((add) => { const more = add * rounds.rounds, town = more * g.deal.high_rate; return <tr key={add}><td className="font-medium text-stone-900">${add.toFixed(2)}</td><td>{money(more)}</td><td>{money(town)}</td><td>{money(more - town)}</td></tr>; })}
          </Table>
          <p className="mb-3 mt-2 text-xs text-stone-500">Our arithmetic at {num(rounds.rounds)} rounds ({rounds.year}), if play doesn&apos;t drop and revenue is already above {money(g.deal.threshold)}. A new contract could change the split.</p>
          <h4 className="text-sm font-semibold text-stone-900">What was said at Town Meeting in 2026</h4>
          <Rows rows={g.fee.debate.map((d) => ({ ...d, label: d.who }))} research={research} />
        </Fold>
        <Fold sub id="seasons" title="Every season in numbers" gist={`${g.seasons[0].year} to ${rounds.year}`} open={research}>
          <Table head={["Season", "Rounds", "Taken in", "Town's share", "Left with the company, before its costs", "Per round", ...(research ? ["Source"] : [])]}>
            {g.seasons.map((s) => { const t = s.gross === null ? null : townShare(s.gross, g.deal); return (
              <tr key={s.year}><td className="font-medium text-stone-900">{s.year}</td><td>{num(s.rounds)}</td><td>{s.gross === null ? <StatusPill kind="open">Not published</StatusPill> : money(s.gross)}</td>
                <td>{t === null ? "" : money(t)}</td><td>{t === null ? "" : money(s.gross! - t)}</td><td>{s.gross === null ? "" : money(s.gross / s.rounds)}</td>{research && <td><Src c={s.cite} show /></td>}</tr>); })}
          </Table>
          <p className="mt-2 text-xs text-stone-500">Per round is everything taken in divided by rounds, so it includes more than greens fees.</p>
        </Fold>
        <Fold sub id="fund-history" title="How the fund has changed" gist={`${g.fund.entries.length} entries`} open={research}><Rows rows={dated(g.fund.entries)} research={research} /></Fold>
      </div>
    </Chapter>
  );
}

function Fixing({ g, article, research }: { g: GolfData; article?: RecordRow; research: boolean }) {
  const i = g.irrigation, work = dated([...g.building].reverse());
  return (
    <Chapter id="irrigation" title="What needs fixing?"
      answer={<>Mainly the irrigation, which is more than 50 years old, run by hand and leaky. Replacing it is estimated at {money(i.total)}. Town Meeting has approved the money, with conditions. The design is still being reviewed, and bid papers are planned for April 2027.</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon="Droplets" title={`Who pays the ${money(i.total)}`}>
          <div className="space-y-2.5">{i.funding.map((f) => <Bar key={f.label} label={<>{f.label}<Src c={f.cite} show={research} /></>} value={f.usd} max={Math.max(...i.funding.map((x) => x.usd))} />)}</div>
          <p className="mt-3 text-sm text-stone-600">Community Preservation money comes from a small charge added to property tax bills, plus state matching funds.</p>
        </Panel>
        <Panel icon="ListChecks" title="Cost, conditions and dates"><Rows rows={i.steps} research={research} /></Panel>
      </div>
      {article && <div className={`mt-4 overflow-hidden ${card}`}><p className="border-b border-stone-100 bg-stone-50 px-4 py-1.5 text-sm font-semibold text-stone-700 md:px-5">The latest vote, {fmtDate(article.meeting_date, { month: "long", day: "numeric", year: "numeric" })}</p><ArticleStory r={article} /></div>}
      <div id="work" className="mt-4 grid scroll-mt-28 items-start gap-4 lg:grid-cols-2">
        <Panel icon="TriangleAlert" title="Stray golf balls">
          <ul className="space-y-2 text-sm text-stone-700">{g.concerns.map((c) => <li key={c.text}>{c.text}<Src c={c.cite} show={research} /></li>)}</ul>
        </Panel>
        <Panel icon="Hammer" title="Other work, newest first">
          <Rows rows={work.slice(0, 3)} research={research} /><More count={work.length - 3} noun="" label={`Show ${work.length - 3} earlier`}><Rows rows={work.slice(3)} research={research} /></More>
        </Panel>
      </div>
    </Chapter>
  );
}

function Operator({ g, year, research }: { g: GolfData; year: number; research: boolean }) {
  const o = g.operator, y = o.years, end = y.to + y.used, left = y.extensions - y.used;
  const cells = Array.from({ length: y.to + y.extensions - y.from + 1 }, (_, i) => y.from + i);
  const pays = (who: "company" | "town", icon: IconName, title: string) => (
    <div><h4 className="flex items-center gap-2 text-sm font-semibold text-stone-900"><Icon name={icon} size={15} className="text-[var(--brand)]" />{title}</h4>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-stone-700">{o.pays.filter((p) => p.who === who).map((p) => <li key={p.what}>{p.what}<Src c={p.cite} show={research} /></li>)}</ul></div>
  );
  return (
    <Chapter id="operator" title="Who runs it, and what's the deal?"
      answer={<>{o.company} runs the course for the town under a management agreement, not a lease. It lasts through December {end}, and the Select Board wants to put a new contract out to bid around April 2027.</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel icon="CalendarDays" title="How long the agreement lasts" note={`Five years, with up to ${y.extensions} one-year extensions`}>
          <ol className="flex gap-1">
            {cells.map((c) => {
              const kind = c <= y.to ? "signed" : c <= end ? "extended" : "possible";
              return (
                <li key={c} className="min-w-0 flex-1 text-center text-xs tabular-nums text-stone-700">
                  <span aria-hidden className={`block h-6 rounded-sm ${kind === "signed" ? "bg-[var(--brand)]" : kind === "extended" ? "bg-[var(--brand)]/50" : "border border-dashed border-stone-400"}`} />
                  <span className={`mt-1 block ${c === year ? "font-semibold text-stone-900" : ""}`}>{c}</span>
                  {c === year ? <span className="block text-[11px] leading-tight text-stone-600">now</span> : kind !== "signed" && <span className="block text-[11px] leading-tight text-stone-600 max-sm:hidden">{kind}</span>}
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-sm text-stone-600">{y.used > 0 && `${y.to + 1}${y.used > 1 ? ` to ${end}` : ""} is extended time. `}{left > 0 ? `The town can extend it ${left === 1 ? "once more" : `${left} more times`}, to the end of ${y.to + y.extensions}.` : "Both extensions are used."}</p>
        </Panel>
        <Panel icon="HandCoins" title="Who pays for what"><div className="grid gap-4 sm:grid-cols-2">{pays("company", "Briefcase", "The company")}{pays("town", "Landmark", "The town")}</div></Panel>
      </div>
      <div className="mt-3"><Fold sub id="terms" title="The agreement, term by term" gist={`${o.terms.length} terms`} open={research}>
        <p className="mb-1 max-w-3xl text-sm text-stone-600">{o.contract_name} The terms come from the signed 2021 agreement, released on the town&apos;s public records portal, with later changes from meetings and reports.</p>
        <Rows rows={o.terms} research={research} />
      </Fold></div>
    </Chapter>
  );
}

function Cost({ g, research }: { g: GolfData; research: boolean }) {
  const spent = g.money_in_the_course, sum = (l: typeof spent) => l.reduce((t, m) => t + m.usd, 0);
  const by = (Object.keys(FROM) as PaidFrom[]).map((s) => ({ s, v: sum(spent.filter((m) => m.source === s)) })).filter((x) => x.v).sort((a, b) => b.v - a.v);
  const buy = spent.find((m) => m.source === "exclusion"), later = sum(spent.filter((m) => m !== buy));
  return (
    <Chapter id="paid" title="What has it cost the town?"
      answer={<>{buy && <>Buying it took {buy.amount} plus town land in {buy.year}, borrowed together with the police and fire building and still being repaid. </>}Since then the town has approved about {millions(later)} more, mostly Community Preservation money.</>}>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel icon="Banknote" title="Where the money came from" note="Approved since 2017">
          <div className="space-y-2">{by.map((x) => <Bar key={x.s} label={FROM[x.s]} value={x.v} max={by[0].v} />)}</div>
          <p className="mt-3 text-sm text-stone-600">Local news put the final purchase price at $4,949,000. The deed and closing papers <a href="#missing" className={link}>aren&apos;t in the record here</a>.</p>
        </Panel>
        <Panel icon="ListChecks" title="What it paid for">
          <ul className="divide-y divide-stone-100 text-sm">
            {spent.map((m) => (
              <li key={m.what} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] gap-x-3 py-2"><span className="tabular-nums text-stone-500">{m.year}</span>
                <span className="text-stone-800">{m.what}{research && <span className="block text-xs text-stone-500">{m.paid_by}<Src c={m.cite} show /></span>}{m.status !== "approved" && <span className="mt-1 block"><StatusPill kind={STATUS[m.status].kind}>{STATUS[m.status].label}</StatusPill></span>}</span>
                <span className="text-right font-medium tabular-nums text-stone-900">{m.amount}</span></li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="mt-3"><Fold sub id="debt" title="What is still owed on the purchase?" gist="Not split out from the police and fire building" open={research}>
        <p className="mb-3 max-w-3xl text-sm text-stone-700">{g.debt.note}<Src c={g.debt.cite} show={research} /></p>
        <Table head={["Borrowing", "Principal, FY2027", "Interest, FY2027", ...(research ? ["Source"] : [])]}>
          {g.debt.issues.map((i) => <tr key={i.name}><td>{i.name}</td><td>{i.principal}</td><td>{i.interest}</td>{research && <td><Src c={i.cite} show /></td>}</tr>)}
        </Table>
      </Fold></div>
    </Chapter>
  );
}

function History({ g, votes, research }: { g: GolfData; votes: RecordRow[]; research: boolean }) {
  const past = [...votes].sort((a, b) => b.meeting_date.localeCompare(a.meeting_date) || a.num - b.num);
  return (
    <Chapter id="history" title="How did the town come to own it?"
      answer={<>It was {g.former_name}, run by St. Mark&apos;s School. The school came to the town about its future in 2016, when the town needed a site for a new police and fire building. In March 2017 Special Town Meeting voted to buy the whole course, limit the building to about 6 acres and keep the rest open.</>}>
      <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <div className="lg:col-span-7"><Panel icon="History" title="The main steps">
          <ol className="ml-1.5 border-l-2 border-stone-200">
            {g.history.filter((h) => h.key).map((h) => (
              <li key={h.when} className="relative pb-4 pl-5 text-sm last:pb-0"><span aria-hidden className="absolute -left-[7px] top-1 h-3 w-3 rounded-full border-2 border-white bg-[var(--brand)]" />
                <span className="font-semibold text-stone-900">{h.when}</span><span className="block text-stone-700">{h.text}<Src c={h.cite} also={h.also} show={research} /></span></li>
            ))}
          </ol>
        </Panel></div>
        <div className="lg:col-span-5"><Panel id="protected" icon="Trees" title="What protects the land"><Rows rows={g.ownership} research={research} /></Panel></div>
      </div>
      <div className="mt-3">
        <Fold sub id="every-step" title="Every step on record" gist={`${g.history.length} entries, ${g.history[0].when} to today`} open={research}><Rows rows={dated(g.history)} research={research} /></Fold>
        {past.length > 0 && <Fold sub id="votes" title="What Town Meeting has voted on the course" gist={`${past.length} articles`} open={research}><TmArticleList rows={past} /></Fold>}
      </div>
    </Chapter>
  );
}

/** Dashed = not on record. */
function Missing({ g, research }: { g: GolfData; research: boolean }) {
  const cut = research ? g.missing.length : 4;
  const list = (l: GolfData["missing"]) => (
    <div className="grid items-start gap-3 md:grid-cols-2">
      {l.map((m) => (
        <div key={m.what} className="rounded-lg border border-dashed border-stone-400 bg-white px-4 py-3 text-sm">
          <StatusPill kind="open">Not on record</StatusPill><h3 className="mt-1.5 font-medium text-stone-900">{m.what}</h3><p className="mt-0.5 text-stone-700">{m.why}</p>
          <p className="mt-1 text-stone-600"><span className="font-medium text-stone-700">Where to look:</span> {m.get}</p>
        </div>
      ))}
    </div>
  );
  return (
    <Chapter id="missing" title="What's missing from this page?" answer="The biggest gap is the company's own financial statements. Without them, what the course costs to run and what the company makes can't be checked.">
      {list(g.missing.slice(0, cut))}<More count={g.missing.length - cut} noun="gaps">{list(g.missing.slice(cut))}</More>
      <div className="mt-3"><Fold sub id="conflicts" title="Where the town's documents disagree" gist={`${g.conflicts.length} figures`} open={research}>
        <ul className="max-w-3xl space-y-2 text-sm text-stone-700">{g.conflicts.map((c) => <li key={c.text}>{c.text}<Src c={c.cite} also={c.also} show={research} /></li>)}</ul>
      </Fold></div>
    </Chapter>
  );
}
