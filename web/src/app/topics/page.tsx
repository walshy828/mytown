import Link from "next/link";
import { Suspense } from "react";
import { SearchBox } from "@/components/search-box";
import { TopicList, WholeSiteLink } from "@/components/search-results";
import { Bodies, EditorNote, HeatBadge, ScoreHelp, ScoreMeter, Sparkline, TrendTag } from "@/components/priority";
import { firstSentence, nextStep } from "@/components/topic-bits";
import { Empty, fmtDate, Loading, PageHeader, usd } from "@/components/ui";
import { AreaChip, AreaMark, GoalTag, Icon } from "@/components/visual";
import { type Area, type AreaGroup, getAreas, groupByArea, inArea } from "@/lib/areas";
import { getTopicScores, HEAT_LABEL, type Heat, type TopicScore } from "@/lib/priority";
import { figureHref } from "@/lib/source";
import { searchTopics, sectionQuery } from "@/lib/search";
import { getView } from "@/lib/view";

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
      intro={<>Everything the town is working on, grouped by area and ranked by priority: how much it&apos;s being
        discussed (and where), whether it&apos;s a Select Board goal, and how much money is at stake. <ScoreHelp /></>} />
  );
}

const GROUPS: { heat: Heat[]; title: string; note: string }[] = [
  { heat: ["hot", "warm"], title: "Most active", note: "Discussed often, at the boards that decide, recently." },
  { heat: ["steady"], title: "Also on the table", note: "Coming up regularly, but less often or at fewer boards." },
  { heat: ["quiet"], title: "Quiet lately", note: "Not much discussion in the last couple of months." },
];

/** How many topics an area shows as cards before the rest go in a short list. */
const CARDS_PER_AREA = 4;

async function List({ searchParams }: { searchParams: PageProps<"/topics">["searchParams"] }) {
  const [topics, view, areas, sp] = await Promise.all([getTopicScores(), getView(), getAreas(), searchParams]);
  if (!topics.length) return <><Header /><Empty>No topics yet. They appear as meetings get AI summaries.</Empty></>;
  const by = sp.by === "active" ? "active" : "area";
  const area = typeof sp.area === "string" ? areas.find((a) => a.area_id === sp.area) ?? null : null;
  const areaTitle = new Map(areas.map((a) => [a.area_id, a.title]));
  const areaById = new Map(areas.map((a) => [a.area_id, a]));
  const groups = groupByArea(areas, topics);
  const href = (o: { by?: string; area?: string | null }) => {
    const u = new URLSearchParams();
    if ((o.by ?? by) === "active") u.set("by", "active");
    const a = o.area === undefined ? area?.area_id : o.area;
    if (a) u.set("area", a);
    return `/topics${u.size ? `?${u}` : ""}`;
  };
  const shown = area ? topics.filter((t) => inArea(t, area.area_id)) : topics;
  const query = sectionQuery(sp);
  const box = (
    <Header search={<SearchBox action="/topics" defaultValue={query} label="Search topics"
      hidden={{ area: area?.area_id, by: by === "active" ? "active" : undefined }}
      placeholder={area ? `Search topics in ${area.title}` : "Search topics by name, place or person"} />} />
  );

  if (query) {
    const hits = (await searchTopics(query)).filter((h) => !area || inArea(h.topic, area.area_id));
    return (
      <div className="space-y-6">
        {box}
        <p className="text-sm text-stone-600">
          {hits.length} topic{hits.length === 1 ? "" : "s"} match <strong>{query}</strong>{area ? <> in {area.title}</> : null}, by name or
          through what&apos;s been said about them in meetings and documents ·{" "}
          <Link href={href({})} className="text-[var(--brand)] hover:underline">clear</Link>
        </p>
        <TopicList topics={hits} view={view} />
        <WholeSiteLink q={query} />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {box}
      <AreaNav groups={groups} current={area?.area_id ?? null} by={by} href={href} table={view === "research"} />
      {view === "research" ? <Table rows={shown} areaTitle={areaTitle} />
        : area ? <AreaSection g={groups.find((g) => g.area_id === area.area_id)!} areaTitle={areaTitle} all />
        : by === "area" ? (
          <div className="space-y-14">
            {groups.map((g) => <AreaSection key={g.area_id || "other"} g={g} areaTitle={areaTitle} moreHref={g.area_id ? href({ area: g.area_id, by: "area" }) : null} />)}
          </div>
        ) : (
          <div className="space-y-12">
            {GROUPS.map((g) => {
              const rows = topics.filter((t) => g.heat.includes(t.heat) && t.status !== "closed");
              if (!rows.length) return null;
              return (
                <section key={g.title}>
                  <h2 className="font-display text-2xl font-semibold text-[var(--brand-ink)]">{g.title}</h2>
                  <p className="mb-4 text-sm text-stone-500">{g.note}</p>
                  <ul className="grid gap-4 md:grid-cols-2">
                    {rows.map((t) => <TopicCard key={t.topic_id} t={t} areaObj={t.area_id ? areaById.get(t.area_id) : undefined} />)}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
    </div>
  );
}

/** "By area / Most active", then one chip per area (with how many topics and how hot its hottest one is). */
function AreaNav({ groups, current, by, href, table }: {
  groups: AreaGroup[]; current: string | null; by: string; href: (o: { by?: string; area?: string | null }) => string; table: boolean;
}) {
  const chip = "rounded-full border px-3 py-1 text-sm transition";
  return (
    <nav aria-label="Browse topics" className="space-y-3">
      {!current && !table && (
        <div className="inline-flex rounded-full border border-stone-200 bg-white p-0.5 text-sm">
          {(["area", "active"] as const).map((v) => (
            <Link key={v} href={href({ by: v, area: null })} aria-current={by === v ? "page" : undefined}
              className={`rounded-full px-3 py-1 ${by === v ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>
              {v === "area" ? "By area" : "Most active"}
            </Link>
          ))}
        </div>
      )}
      <ul className="flex flex-wrap gap-2">
        {current && <li><Link href={href({ area: null })} className={`${chip} border-stone-200 bg-white text-stone-600 hover:border-stone-300`}>← All areas</Link></li>}
        {groups.filter((g) => g.area_id).map((g) => {
          const n = g.topics.length + [...g.children.values()].reduce((k, c) => k + c.length, 0);
          const on = g.area_id === current;
          return (
            <li key={g.area_id}>
              {/* Identity only (icon + tint); how hot an area is shows in its heading, not on the chip. */}
              <AreaChip area={g} active={on} count={n}
                href={!current && !table && by === "area" ? `#area-${g.area_id}` : href({ area: g.area_id })} />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const HEAT_DOT: Record<Heat, string> = { hot: "bg-[var(--heat-hot)]", warm: "bg-[var(--heat-warm)]", steady: "bg-[var(--heat-steady)]", quiet: "bg-[var(--heat-quiet)]" };

function AreaSection({ g, areaTitle, all, moreHref }: { g: AreaGroup; areaTitle: Map<string, string>; all?: boolean; moreHref?: string | null }) {
  const cards = all ? g.topics : g.topics.slice(0, CARDS_PER_AREA);
  const rest = all ? [] : g.topics.slice(CARDS_PER_AREA);
  const total = g.topics.length + [...g.children.values()].reduce((k, c) => k + c.length, 0);
  const heat = (["hot", "warm"] as Heat[]).map((h) => [h, g.topics.filter((t) => t.heat === h).length] as const).filter(([, n]) => n);
  // A topic whose home is another area says so, so the same card in two places isn't confusing.
  const from = (t: TopicScore) => (t.area_id && t.area_id !== g.area_id ? `Main area: ${areaTitle.get(t.area_id) ?? t.area_id}` : undefined);
  return (
    <section id={g.area_id ? `area-${g.area_id}` : undefined} className="scroll-mt-24">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-2.5 font-display text-2xl font-semibold text-[var(--brand-ink)]">
          {g.area_id && <AreaMark area={g} size={32} />}{g.title}
        </h2>
        <span className="text-sm text-stone-500">
          {total} topic{total === 1 ? "" : "s"}{heat.length ? ` · ${heat.map(([h, n]) => `${n} ${HEAT_LABEL[h].toLowerCase()}`).join(", ")}` : ""}
        </span>
      </div>
      {g.blurb && <p className="mb-4 text-sm text-stone-500">{g.blurb}</p>}
      <ul className="grid gap-4 md:grid-cols-2">
        {cards.map((t) => <TopicCard key={t.topic_id} t={t} area={from(t)} includes={g.children.get(t.topic_id)} />)}
      </ul>
      {rest.length > 0 && (
        <ul className="mt-3 divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white">
          {rest.map((t) => (
            <li key={t.topic_id}>
              <Link href={`/topics/${t.topic_id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-stone-50">
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${HEAT_DOT[t.heat]}`} title={HEAT_LABEL[t.heat]} />
                  <span className="font-medium text-stone-900">{t.title}</span>
                  {g.children.get(t.topic_id)?.length ? <span className="text-xs text-stone-400">+ {g.children.get(t.topic_id)!.length} related</span> : null}
                  {from(t) && <span className="text-xs text-stone-400">{from(t)}</span>}
                </span>
                <span className="text-xs text-stone-500">{t.last_date ? `Last discussed ${fmtDate(t.last_date, { month: "short", day: "numeric", year: "numeric" })}` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {moreHref && rest.length > 0 && (
        <Link href={moreHref} className="mt-2 inline-block text-sm text-[var(--brand)] hover:underline">See all {total} as cards →</Link>
      )}
    </section>
  );
}

function TopicCard({ t, area, areaObj, includes }: { t: TopicScore; area?: string; areaObj?: Area; includes?: TopicScore[] }) {
  const n = nextStep(t);
  return (
    <li>
      <Link href={`/topics/${t.topic_id}`}
        className="flex h-full flex-col rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-stone-300 hover:shadow-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <HeatBadge heat={t.heat} />
          <TrendTag trend={t.trend} />
          {t.strategic && <GoalTag />}
          <EditorNote t={t} research={false} />
          {areaObj && <AreaChip area={areaObj} className="px-2! py-0.5! text-xs!" />}
          {area && <span className="text-xs text-stone-500">{area}</span>}
        </div>
        <p className="mt-2 font-display text-xl font-semibold leading-snug text-stone-900">{t.title}</p>
        <p className="mt-1 flex-1 text-sm leading-relaxed text-stone-600">{firstSentence(t.data.what_it_is ?? t.brief ?? undefined, 200)}</p>
        {includes?.length ? (
          <p className="mt-2 text-xs text-stone-500">Includes: {includes.map((c) => c.title).join(" · ")}</p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2 border-t border-stone-100 pt-3 text-sm">
          {n && !n.past && n.date ? (
            <span><span className="text-stone-500">Next: </span><span className="font-medium text-[var(--brand)]">{fmtDate(n.date, { month: "short", day: "numeric" })}</span></span>
          ) : (
            <span className="text-stone-500">{t.last_date ? `Last discussed ${fmtDate(t.last_date, { month: "short", day: "numeric" })}` : ""}</span>
          )}
          {t.headline ? <span className="inline-flex items-center gap-1 font-medium text-stone-800" title={t.headline.label}><Icon name="Banknote" size={15} className="text-stone-500" />{usd(t.headline.value)}{t.headline.stage !== "unknown" ? <span className="font-normal text-stone-500"> {t.headline.stage}</span> : null}</span> : null}
        </div>
      </Link>
    </li>
  );
}

function KeyFigure({ t }: { t: TopicScore }) {
  if (!t.headline) return <span className="text-stone-400">–</span>;
  const href = figureHref(t.headline.source, t.headline.value, `/topics/${t.topic_id}`);
  return href ? <Link href={href} title={`${t.headline.label}. See where it is printed`} className="underline decoration-stone-400 decoration-dotted underline-offset-4 hover:text-[var(--brand)]">{usd(t.headline.value)}</Link>
    : <span title={t.headline.label}>{usd(t.headline.value)}</span>;
}

function Table({ rows, areaTitle }: { rows: TopicScore[]; areaTitle: Map<string, string> }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr>
            <th className="px-3 py-2">#</th>
            <th className="px-3 py-2">Topic</th>
            <th className="px-3 py-2">Area</th>
            <th className="px-3 py-2">Priority</th>
            <th className="px-3 py-2">Goal</th>
            <th className="px-3 py-2 text-right" title="The figure that matters most to the town on this topic; click it for its source">Key figure</th>
            <th className="px-3 py-2">16 weeks</th>
            <th className="px-3 py-2 text-right" title="Mentions in the last 30 days (and the 30 before)">30d (prev)</th>
            <th className="px-3 py-2">First raised</th>
            <th className="px-3 py-2">Last</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((t) => (
            <tr key={t.topic_id} className={`hover:bg-stone-50 ${t.status === "closed" ? "text-stone-400" : ""}`}>
              <td className="px-3 py-2 tabular-nums text-stone-500">{t.rank}</td>
              <td className="px-3 py-2">
                <Link href={`/topics/${t.topic_id}`} className="font-medium hover:underline">{t.title}</Link>
                {(t.boost > 0 || t.featured) && <> <EditorNote t={t} research /></>}
                <div><Bodies t={t} max={3} /></div>
              </td>
              <td className="px-3 py-2 text-xs text-stone-600">{t.area_id ? areaTitle.get(t.area_id) : "–"}
                {t.also_area_ids.length > 0 && <span className="block text-stone-400">also {t.also_area_ids.map((a) => areaTitle.get(a) ?? a).join(", ")}</span>}
              </td>
              <td className="px-3 py-2"><ScoreMeter score={t.score} heat={t.heat} /></td>
              <td className="px-3 py-2">{t.strategic ? <span title={t.goal_ids.join(", ")}><Icon name="Target" size={15} className="text-[color-mix(in_srgb,var(--accent)_55%,black)]" label="Select Board goal" /></span> : <span className="text-stone-300">–</span>}</td>
              <td className="px-3 py-2 text-right tabular-nums"><KeyFigure t={t} /></td>
              <td className="px-3 py-2"><Sparkline weekly={t.weekly} heat={t.heat} /></td>
              <td className="px-3 py-2 text-right tabular-nums">{t.mentions_30d} <span className="text-stone-400">({t.mentions_prev_30d})</span></td>
              <td className="px-3 py-2 whitespace-nowrap text-stone-600">{t.first_date ? fmtDate(t.first_date, { month: "short", day: "numeric", year: "2-digit" }) : "–"}</td>
              <td className="px-3 py-2 whitespace-nowrap text-stone-600">{t.last_date ? fmtDate(t.last_date, { month: "short", day: "numeric" }) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
