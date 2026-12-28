"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { FilterMenu } from "@/components/filter-menu";
import { Fold } from "@/components/fold";
import { fmtDate } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import type { BoardNews } from "@/lib/board-news";

/**
 * /boards: key boards as tiles, then every board by what it looks after (the default), or with ?by=latest everyone else
 * by how lately they met. The whole list is in the browser, so the search box and filters answer as you type; what is
 * chosen stays in the address (?q=, ?show=, ?area=, ?by=) to share or go back to. A search or an area is one plain list.
 */
const short = (d: string) => fmtDate(d, { month: "short", day: "numeric" });
const daysBefore = (d: string, n: number) => new Date(Date.parse(d) - n * 86_400_000).toISOString().slice(0, 10);
const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
const byLast = (a: BoardNews, b: BoardNews) => (b.last ?? "").localeCompare(a.last ?? "") || a.name.localeCompare(b.name);
/** Every word typed starts a word of the board's names or its latest headline. */
const found = (b: BoardNews, words: string[]) => words.every((w) => ` ${b.find}`.includes(` ${w}`));

export function BoardBrowser({ boards, mine, today, areas, children }: {
  boards: BoardNews[]; mine: string[]; today: string; areas: { id: string; title: string }[]; /** Shown under the tiles, not while searching. */ children?: ReactNode;
}) {
  const sp = useSearchParams(), router = useRouter();
  const [q, setQ] = useState(sp.get("q") ?? "");   // ahead of the address, so typing never waits for it
  const area = areas.find((a) => a.id === sp.get("area")) ?? null;
  const show = sp.get("show") === "week" ? "week" : sp.get("show") === "open" ? "open" : null;
  const latest = sp.get("by") === "latest";
  const url = (o: Partial<Record<"q" | "show" | "area" | "by", string | null>>) => {
    const n = new URLSearchParams(Object.entries({ q, show, area: area?.id, by: latest ? "latest" : null, ...o }).filter((x): x is [string, string] => !!x[1]));
    return n.size ? `/boards?${n}` : "/boards";
  };
  const go = (o: Parameters<typeof url>[0]) => window.history.replaceState(null, "", url(o));
  const words = norm(q).split(" ").filter(Boolean), week = daysBefore(today, 7);
  const is = { week: (b: BoardNews) => !!b.last && b.last >= week, open: (b: BoardNews) => b.open > 0 };
  const chosen = words.length > 0 || !!show || !!area;
  const switchable = !words.length && !area, grouped = switchable && !latest;
  const hits = boards.filter((b) => (!show || is[show](b)) && (!area || b.area === area.id) && found(b, words)).sort(byLast);

  const followed = boards.filter((b) => mine.includes(b.slug)).sort(byLast);
  const tiles = [...followed, ...boards.filter((b) => b.key && !mine.includes(b.slug)).sort((a, b) => a.key! - b.key!)];
  const rest = boards.filter((b) => !tiles.includes(b)).sort(byLast);
  const fortnight = daysBefore(today, 14), season = daysBefore(today, 90);
  const lately = rest.filter((b) => b.last && b.last >= fortnight), earlier = rest.filter((b) => b.last && b.last < fortnight && b.last >= season);
  const quiet = rest.filter((b) => !b.last || b.last < season);
  const chip = (key: "week" | "open" | null, label: ReactNode, n: number) => (
    <button type="button" aria-pressed={show === key} onClick={() => go({ show: show === key ? null : key })}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm max-sm:min-h-10 ${key === null ? "max-sm:hidden" : ""} ${show === key
        ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`}>
      {label}<span className={`tabular-nums ${show === key ? "text-white/75" : "text-stone-500"}`}>{n}</span>
    </button>
  );
  return (
    <div className="space-y-4 max-sm:space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Find a board">
        <form role="search" onSubmit={(e) => { e.preventDefault(); if (hits.length === 1) router.push(`/boards/${hits[0].slug}`); }}
          action="/boards" className="relative w-full sm:w-72">
          <Icon name="Search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input type="search" name="q" value={q} onChange={(e) => { setQ(e.target.value); go({ q: e.target.value }); }} autoComplete="off"
            aria-label="Find a board by name or latest news" placeholder="Find a board: ZBA, golf, housing"
            className="w-full rounded-lg border border-stone-300 bg-white py-1.5 pl-9 pr-2 text-stone-900 shadow-sm outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 max-sm:min-h-10 sm:text-sm" />
        </form>
        {chip(null, "All", boards.length)}
        {chip("week", <span><span className="max-sm:hidden">Met this week</span><span className="sm:hidden">This week</span></span>, boards.filter(is.week).length)}
        {chip("open", "Open seats", boards.filter(is.open).length)}
        <FilterMenu label="Area" all="All" allHref={url({ area: null })} current={area?.id ?? null} onPick={(k) => go({ area: k || null })}
          options={areas.map((a) => ({ key: a.id, label: a.title, href: url({ area: a.id }), count: boards.filter((b) => b.area === a.id).length }))} />
        {switchable && (
          <div role="group" aria-label="How to list the boards" className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 lg:ml-auto">
            {([[null, "By group", "Network"], ["latest", "By latest", "Clock"]] as const).map(([k, label, icon]) => (
              <button key={label} type="button" aria-pressed={latest === !!k} onClick={() => go({ by: k })}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-sm max-sm:min-h-10 ${latest === !!k ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>
                <Icon name={icon} size={14} className="sm:max-xl:hidden" />{label}{k && <span className="max-xl:hidden">meeting</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {chosen ? (
        <section aria-label="Boards found">
          <p role="status" className="mb-1 text-sm text-stone-600">
            {hits.length === 0 ? "No board matches." : `${hits.length} ${hits.length === 1 ? "board" : "boards"}${grouped ? "." : ", newest meeting first."}`}{" "}
            <button type="button" onClick={() => { setQ(""); go({ q: null, show: null, area: null }); }} className="text-[var(--brand)] hover:underline">Show all boards</button>
          </p>
          {grouped ? <Areas list={hits} areas={areas} /> : <Rows list={hits} />}
        </section>
      ) : (
        <>
          <ul data-tour="boards" aria-label={followed.length ? "Your boards and the key boards" : "Key boards"} className="grid gap-3 max-sm:gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((b) => <Tile key={b.slug} b={b} mine={mine.includes(b.slug)} />)}
          </ul>
          {children}
          {grouped ? <Areas list={boards} areas={areas} /> : <>
          <Group title="Also met in the last two weeks" list={lately} />
          <Group title="Earlier this season" list={earlier} />
          {quiet.length > 0 && (
            <Fold sub id="quiet" title="Quiet, or no meetings on record" gist={`${quiet.length} boards`}><Rows list={quiet} /></Fold>
          )}
          </>}
        </>
      )}
    </div>
  );
}

function Group({ title, list }: { title: string; list: BoardNews[] }) {
  if (!list.length) return null;
  return (
    <section aria-label={title}>
      <h2 className="flex items-baseline gap-2 border-b border-stone-200 pb-1 text-base font-semibold text-[var(--brand)]">{title}<span className="text-sm font-normal tabular-nums text-stone-500">{list.length}</span></h2>
      <Rows list={list} />
    </section>
  );
}

/** Key boards first, then A to Z, each followed by its own subcommittees. */
const inOrder = (list: BoardNews[]) => {
  const under = (b: BoardNews) => list.some((x) => x.slug === b.parent);
  return list.filter((b) => !under(b)).sort((a, b) => (a.key ?? 99) - (b.key ?? 99) || a.name.localeCompare(b.name))
    .flatMap((b) => [{ b, sub: false }, ...list.filter((x) => x.parent === b.slug).sort((x, y) => x.name.localeCompare(y.name)).map((x) => ({ b: x, sub: true }))]);
};

/** Every board under what it looks after, drawn like the groups on /departments. The line says what a board is for, not its news. */
function Areas({ list, areas }: { list: BoardNews[]; areas: { id: string; title: string }[] }) {
  return (
    <div className="gap-4 lg:columns-2">
      {areas.map((a) => ({ ...a, rows: inOrder(list.filter((b) => b.area === a.id)) })).filter((a) => a.rows.length > 0).map((a) => (
        <section key={a.id} aria-label={a.title} className="mb-4 break-inside-avoid overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <h2 className="flex items-baseline gap-2 border-b border-stone-200 bg-stone-50 px-4 py-1.5 text-sm font-semibold text-[var(--brand)]">{a.title}<span className="font-normal tabular-nums text-stone-500">{a.rows.length}</span></h2>
          <ul className="divide-y divide-stone-100">
            {a.rows.map(({ b, sub }) => (
              <li key={b.slug}>
                <Link href={`/boards/${b.slug}`} className={`group grid grid-cols-[1.125rem_minmax(0,1fr)] gap-x-2.5 py-2 pr-4 hover:bg-stone-50 ${sub ? "pl-11" : "pl-4"}`}>
                  <BodyIcon slug={b.slug} name={b.name} size={17} className="mt-0.5 text-[var(--brand)]" />
                  <span className="min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className={`min-w-0 flex-1 leading-snug text-stone-900 group-hover:text-[var(--brand)] ${b.key ? "font-semibold" : "font-medium"}`}>{b.name}</span>
                      {b.open > 0 && <StatusPill kind="open">{b.open} open</StatusPill>}
                      <span className="shrink-0 text-xs tabular-nums text-stone-500">{b.last ? <><span className="max-sm:hidden">Met </span>{short(b.last)}</> : "No meetings"}</span>
                    </span>
                    {b.about && <span className="line-clamp-1 text-sm text-stone-600 max-sm:hidden">{b.about}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The date in bold when the headline is from an older meeting than the board's last one: that one has no summary yet. */
const HeadlineText = ({ b }: { b: BoardNews }) => b.headline && (
  <>{b.headline.date !== b.last && <b className="font-semibold text-stone-900">{short(b.headline.date)}: </b>}{b.headline.text}</>
);

function Tile({ b, mine }: { b: BoardNews; mine: boolean }) {
  // The next thing on record: a posted meeting when that comes first, else the next step of a topic it has to act on.
  const meets = b.next && (!b.step || b.next <= b.step.date) ? b.next : null;
  return (
    <li className="min-w-0">
      <Link href={`/boards/${b.slug}`} className="group flex h-full flex-col rounded-xl border border-stone-200 bg-white px-3.5 py-3 shadow-sm max-sm:py-2 transition-colors hover:border-[var(--brand)]">
        <span className="flex items-center gap-2">
          <BodyIcon slug={b.slug} name={b.name} size={18} />
          <span className="min-w-0 flex-1 truncate font-semibold text-stone-900 group-hover:text-[var(--brand)]" title={b.name}>{b.name}</span>
          {mine && <span title="One of your boards" className="inline-flex shrink-0"><Icon name="Pin" size={13} label="One of your boards" className="text-[var(--brand)]" /></span>}
          {b.open > 0 && <StatusPill kind="open">{b.open} open</StatusPill>}
          {b.last && <span className="shrink-0 text-xs tabular-nums text-stone-500"><span className="max-sm:hidden">Met </span>{short(b.last)}</span>}
        </span>
        <span className="mt-1.5 line-clamp-2 text-sm leading-snug text-stone-700"><HeadlineText b={b} />{!b.headline && b.about}</span>
        {(meets || b.step) && (
          <span className="mt-auto flex items-start gap-1.5 pt-1.5 text-[13px] leading-snug text-stone-600">
            <Icon name="ArrowRight" size={13} className="mt-0.5 text-[var(--brand)]" />
            <span className="line-clamp-1"><b className="font-semibold text-[var(--brand)]">{short(meets ?? b.step!.date)}</b> {meets ? "Next meeting posted" : b.step!.what}</span>
          </span>
        )}
      </Link>
    </li>
  );
}

function Rows({ list }: { list: BoardNews[] }) {
  return (
    <ul className="grid gap-x-8 md:grid-cols-2">
      {list.map((b) => (
        <li key={b.slug} className="min-w-0 border-b border-stone-100">
          <Link href={`/boards/${b.slug}`} className="group grid grid-cols-[1.125rem_minmax(0,1fr)] gap-x-2.5 py-2">
            <BodyIcon slug={b.slug} name={b.name} size={17} className="mt-0.5 text-[var(--brand)]" />
            <span className="min-w-0">
              <span className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 font-medium leading-snug text-stone-900 group-hover:text-[var(--brand)] group-hover:underline">{b.name}</span>
                {b.open > 0 && <StatusPill kind="open">{b.open} open</StatusPill>}
                <span className="shrink-0 text-xs tabular-nums text-stone-500">{b.last ? short(b.last) : "No meetings"}</span>
              </span>
              <span className="line-clamp-1 text-sm text-stone-600"><HeadlineText b={b} />{!b.headline && b.about}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
