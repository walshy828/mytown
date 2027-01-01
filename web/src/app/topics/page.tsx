import Link from "next/link";
import { Suspense } from "react";
import { FilterMenu } from "@/components/filter-menu";
import { More } from "@/components/more";
import { SearchBox } from "@/components/search-box";
import { TopicList, WholeSiteLink } from "@/components/search-results";
import { Bodies, EditorNote, ScoreHelp, ScoreMeter, Sparkline } from "@/components/priority";
import { RankMove, RankTrail, TopicCard, TopicLine, weekWords } from "@/components/topic-row";
import { Empty, fmtDate, Loading, PageHeader, usd } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { AreaMark, BodyIcon } from "@/components/visual";
import { type Area, getAreas, inArea } from "@/lib/areas";
import { shortBoardName } from "@/lib/board-order";
import { getTopicScores, isActive, type TopicScore, TRAIL_WEEKS } from "@/lib/priority";
import { figureHref } from "@/lib/source";
import { searchTopics, sectionQuery } from "@/lib/search";
import { getLeadPictures, type TopicPicture } from "@/lib/pictures";
import { getTopicCards, type TopicCardInfo } from "@/lib/topic-cards";
import { getView } from "@/lib/view";
import { bodySlugFromName } from "@/lib/visual";

export const metadata = { title: "Topics" };

export default function TopicsPage({ searchParams }: PageProps<"/topics">) {
  return (
    <div>
      <Suspense fallback={<><Header /><Loading /></>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function Header({ search }: { search?: React.ReactNode }) {
  return (
    <PageHeader title="Topics" search={search}
      intro={<>What the town is working on, most active first. The arrows show what moved up or down this week. <ScoreHelp /></>} />
  );
}

/** Meeting sources that aren't a board: the shared video stream, one-off presentations, a consultant's study. */
const NOT_A_BOARD = /live stream|presentation|governance study/i;

/** Boards the filter lists: ones the site knows, by how many topics they took up. */
function boardOptions(topics: TopicScore[]) {
  const n = new Map<string, number>();
  for (const t of topics) for (const b of t.bodies) if (bodySlugFromName(b.name) && !NOT_A_BOARD.test(b.name)) n.set(b.name, (n.get(b.name) ?? 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

type Sort = "active" | "soon";

async function List({ searchParams }: { searchParams: PageProps<"/topics">["searchParams"] }) {
  const [topics, view, areas, sp] = await Promise.all([getTopicScores(), getView(), getAreas(), searchParams]);
  if (!topics.length) return <><Header /><Empty>No topics yet. They appear as meetings get AI summaries.</Empty></>;
  const research = view === "research";
  const sort: Sort = sp.sort === "soon" ? "soon" : "active";
  const area = typeof sp.area === "string" ? areas.find((a) => a.area_id === sp.area) ?? null : null;
  const areaById = new Map(areas.map((a) => [a.area_id, a]));
  const boards = boardOptions(topics);
  const board = typeof sp.board === "string" ? boards.find((b) => b.name === sp.board)?.name ?? null : null;
  const query = sectionQuery(sp);
  const href = (o: { sort?: Sort; area?: string | null; board?: string | null }) => {
    const n = { sort, area: area?.area_id ?? null, board, ...o };
    const u = new URLSearchParams();
    if (query) u.set("q", query);
    if (n.sort !== "active") u.set("sort", n.sort);
    if (n.area) u.set("area", n.area);
    if (n.board) u.set("board", n.board);
    return `/topics${u.size ? `?${u}` : ""}`;
  };
  const keep = (t: TopicScore, by: { area?: boolean; board?: boolean } = { area: true, board: true }) =>
    (!by.area || !area || inArea(t, area.area_id)) && (!by.board || !board || t.bodies.some((b) => b.name === board));
  const box = (
    <Header search={<SearchBox action="/topics" defaultValue={query} label="Search topics"
      hidden={{ area: area?.area_id, board: board ?? undefined, sort: sort === "soon" ? "soon" : undefined }}
      placeholder="Search topics by name, place or person" />} />
  );
  // Each filter's counts respect the other one, so a choice never leads to an empty list by surprise.
  const forArea = topics.filter((t) => keep(t, { board: true })), forBoard = boardOptions(topics.filter((t) => keep(t, { area: true })));
  const filters = (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter topics">
      <FilterMenu label="Area" all="All" allHref={href({ area: null })} current={area?.area_id ?? null}
        options={areas.map((a) => ({ key: a.area_id, label: a.title, href: href({ area: a.area_id }), icon: <AreaMark area={a} size={22} />, count: forArea.filter((t) => inArea(t, a.area_id)).length }))
          .filter((o) => o.count > 0 || o.key === area?.area_id)} />
      <FilterMenu label="Board" all="All" allHref={href({ board: null })} current={board}
        options={forBoard.map((b) => ({ key: b.name, label: shortBoardName(b.name), href: href({ board: b.name }), icon: <BodyIcon name={b.name} size={16} className="text-stone-500" />, count: b.count }))} />
      {(area || board) && <Link href={href({ area: null, board: null })} className="px-1 text-sm text-[var(--brand)] hover:underline">Clear</Link>}
      {!query && (
        <div className="inline-flex rounded-full border border-stone-300 bg-white p-0.5 text-sm sm:ml-auto" role="group" aria-label="Order">
          {([["active", "Most active"], ["soon", "Next date"]] as const).map(([k, label]) => (
            <Link key={k} href={href({ sort: k })} scroll={false} aria-current={sort === k ? "true" : undefined}
              className={`rounded-full px-3 py-1 ${sort === k ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>{label}</Link>
          ))}
        </div>
      )}
    </div>
  );

  if (query) {
    const hits = (await searchTopics(query)).filter((h) => keep(h.topic));
    return (
      <div className="space-y-6">
        {box}
        {filters}
        <p className="text-sm text-stone-600">
          {hits.length} topic{hits.length === 1 ? "" : "s"} match <strong>{query}</strong>, by name or
          through what&apos;s been said about them in meetings and documents ·{" "}
          <Link href="/topics" className="text-[var(--brand)] hover:underline">clear</Link>
        </p>
        <TopicList topics={hits} view={view} />
        <WholeSiteLink q={query} />
      </div>
    );
  }

  const [cards, pictures] = await Promise.all([getTopicCards(topics), getLeadPictures()]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const nextDate = (t: TopicScore) => { const n = cards.get(t.topic_id)?.next; return n?.date && (n.month ? n.date.slice(0, 7) >= today.slice(0, 7) : n.date >= today) ? n.date : null; };
  // A step known only by its month counts from the end of it, after the ones with a day.
  const dueBy = (t: TopicScore) => (cards.get(t.topic_id)?.next?.month ? `${nextDate(t)!.slice(0, 7)}-31` : nextDate(t)!);
  let rows = topics.filter((t) => keep(t));
  if (sort === "soon") rows = rows.filter((t) => t.status !== "closed" && nextDate(t)).sort((a, b) => dueBy(a).localeCompare(dueBy(b)) || a.rank - b.rank);
  const of = (t: TopicScore) => ({ t, info: cards.get(t.topic_id), area: t.area_id ? areaById.get(t.area_id) : undefined, picture: pictures.get(t.topic_id) });

  return (
    <div className="space-y-6">
      {box}
      {filters}
      {!area && !board && sort === "active" && <Movers topics={topics} />}
      {!rows.length ? <Empty>No topics match these filters.</Empty>
        : research ? <Table rows={rows} areaById={areaById} cards={cards} />
        : sort === "soon" ? <ul className="space-y-3">{rows.map((t) => <TopicCard key={t.topic_id} {...of(t)} />)}</ul>
        : <Ranked rows={rows} of={of} />}
      <SimpleFoot research={research} />
    </div>
  );
}

/** Simple: a card for each topic that is active now, a line for the ones ticking along, the quiet ones folded. */
function Ranked({ rows, of }: { rows: TopicScore[]; of: (t: TopicScore) => { t: TopicScore; info?: TopicCardInfo; area?: Area; picture?: TopicPicture } }) {
  const open = rows.filter(isActive);
  const asleep = rows.filter((t) => t.status !== "closed" && t.asleep);
  const top = open.filter((t) => t.heat === "hot" || t.heat === "warm");
  const steady = open.filter((t) => t.heat === "steady");
  const quiet = [...open.filter((t) => t.heat === "quiet"), ...rows.filter((t) => t.status === "closed")];
  const lines = (list: TopicScore[]) => (
    <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">{list.map((t) => <TopicLine key={t.topic_id} {...of(t)} />)}</ul>
  );
  return (
    <>
      {top.length > 0 && <ul className="space-y-3">{top.map((t) => <TopicCard key={t.topic_id} {...of(t)} />)}</ul>}
      {steady.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold text-[var(--brand)]">Also on the table</h2>
          {lines(steady)}
        </section>
      )}
      {quiet.length > 0 && <More count={quiet.length} noun="" label={`Show ${quiet.length} quiet topic${quiet.length === 1 ? "" : "s"}`}>{lines(quiet)}</More>}
      {asleep.length > 0 && <More count={asleep.length} noun="" label={`Show ${asleep.length} sleeping topic${asleep.length === 1 ? "" : "s"} (no meeting in three months, nothing dated ahead)`}>{lines(asleep)}</More>}
    </>
  );
}

/** The biggest climbs of the week near the top of the list, among topics a board took up this week, so a change is seen without reading every row. */
function Movers({ topics }: { topics: TopicScore[] }) {
  const up = topics.filter((t) => t.status !== "closed" && t.rank <= 25 && (t.moved ?? 0) >= 3 && t.week.boards.length > 0).sort((a, b) => b.moved! - a.moved!).slice(0, 4);
  if (!up.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
      <span className="font-semibold text-stone-800">Moving up this week</span>
      {up.map((t) => (
        <Link key={t.topic_id} href={`/topics/${t.topic_id}`} className="inline-flex items-center gap-1.5 text-stone-700 hover:underline max-sm:nth-[n+4]:hidden">
          <RankMove t={t} />{t.title}
        </Link>
      ))}
    </div>
  );
}

function KeyFigure({ t }: { t: TopicScore }) {
  if (!t.headline) return <span className="text-stone-400">–</span>;
  const href = figureHref(t.headline.source, t.headline.value, `/topics/${t.topic_id}`);
  return href ? <Link href={href} title={`${t.headline.label}. See where it is printed`} className="underline decoration-stone-400 decoration-dotted underline-offset-4 hover:text-[var(--brand)]">{usd(t.headline.value)}</Link>
    : <span title={t.headline.label}>{usd(t.headline.value)}</span>;
}

/** Research: every topic with what drives its rank and how that changed. */
function Table({ rows, areaById, cards }: { rows: TopicScore[]; areaById: Map<string, Area>; cards: Map<string, TopicCardInfo> }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr>
            <th className="px-3 py-2" title="Rank now, and places moved since a week ago">Rank</th>
            <th className="px-3 py-2">Topic</th>
            <th className="px-3 py-2" title="Meeting items and documents dated in the last 7 days">New this week</th>
            <th className="px-3 py-2">Score</th>
            <th className="px-3 py-2" title="Rank by week, worked out with today's formula; higher on the line is higher on the list">Rank, {TRAIL_WEEKS} weeks</th>
            <th className="px-3 py-2" title="Mentions per week">Talk, 16 weeks</th>
            <th className="px-3 py-2 text-right" title="Mentions in the last 30 days (and the 30 before)">30d (prev)</th>
            <th className="px-3 py-2 text-right" title="The figure that matters most to the town on this topic; click it for its source">Key figure</th>
            <th className="px-3 py-2">Dates</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((t) => {
            const area = t.area_id ? areaById.get(t.area_id) : undefined;
            const next = cards.get(t.topic_id)?.next;
            return (
              <tr key={t.topic_id} className={`align-top hover:bg-stone-50 ${!isActive(t) ? "text-stone-500" : ""}`}>
                <td className="px-3 py-2.5 tabular-nums"><span className="block font-semibold text-stone-800">{t.rank}</span>{isActive(t) && <RankMove t={t} />}</td>
                <td className="min-w-64 px-3 py-2.5">
                  <Link href={`/topics/${t.topic_id}`} className="font-medium hover:underline">{t.title}</Link>
                  {(t.boost > 0 || t.featured) && <> <EditorNote t={t} research /></>}
                  <span className="mt-0.5 flex items-start gap-1.5 text-xs text-stone-500">
                    {area && <AreaMark area={area} size={18} />}
                    <span>{area?.title}{t.also_area_ids.length > 0 && <>, also {t.also_area_ids.map((a) => areaById.get(a)?.title ?? a).join(", ")}</>}<span className="block"><Bodies t={t} max={2} /></span></span>
                  </span>
                </td>
                <td className="min-w-36 px-3 py-2.5 text-xs text-stone-600">{t.status === "closed" ? "Closed" : t.asleep ? "Asleep" : weekWords(t)}</td>
                <td className="px-3 py-2.5"><ScoreMeter score={t.score} heat={t.heat} /></td>
                <td className="px-3 py-2.5"><RankTrail trail={t.trail} /></td>
                <td className="px-3 py-2.5"><Sparkline weekly={t.weekly} heat={t.heat} /></td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{t.mentions_30d} <span className="text-stone-500">({t.mentions_prev_30d})</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums"><KeyFigure t={t} /></td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs text-stone-600">
                  {next?.date && <span className="block" title={next.text}>Next <span className="font-medium text-stone-900">{fmtDate(next.date, next.month ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" })}</span></span>}
                  {t.last_date && <span className="block">Last {fmtDate(t.last_date, { month: "short", day: "numeric", year: "numeric" })}</span>}
                  {t.first_date && <span className="block">First {fmtDate(t.first_date, { month: "short", year: "numeric" })}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
