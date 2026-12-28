import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BoardBrowser } from "@/components/board-browser";
import { MentionRow } from "@/components/board-mentions";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { FollowBoard } from "@/components/my-boards";
import { Empty, Loading } from "@/components/ui";
import { BodyIcon, StatusPill } from "@/components/visual";
import { getBoardNews } from "@/lib/board-news";
import { AREAS, type BoardDef, getBoardDefs } from "@/lib/boards";
import { countMentions, getBoardMentions, noSignYet } from "@/lib/mentions";
import { getMyBoards } from "@/lib/view";

export const metadata = { title: "Boards and committees" };

/** Every board with its latest news and next step (docs/menus-and-boards-design.md §4). No AI: read from what other pages show. */
export default function BoardsPage() {
  return (
    <div>
      <FamilyHead family="boards" at="/boards" front />
      <Suspense fallback={<Loading />}><List /></Suspense>
    </div>
  );
}

async function List() {
  await connection();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const [boards, picked] = await Promise.all([getBoardNews(today), getMyBoards()]);
  if (!boards.length) return <Empty>The board list appears once it has been built (towndigest.board_profiles --build).</Empty>;
  const mine = picked.filter((s) => boards.some((b) => b.slug === s));
  return (
    <>
      <BoardBrowser boards={boards} mine={mine} today={today} areas={AREAS.map(({ id, title }) => ({ id, title }))}>
        {mine.length > 0 && <MyBoards defs={getBoardDefs().filter((d) => mine.includes(d.slug))} mine={mine} today={today} />}
      </BoardBrowser>
      <p className="mt-6 text-sm text-stone-500">
        {mine.length ? "Your boards are kept in this browser only, no account." : "Serve on a board or follow one? Press “Add to My boards” on its page and it moves to the top here, with what other boards say about it."}{" "}
        Looking for a person, or which seats are elected? <Link href="/who-serves" className="text-[var(--brand)] hover:underline">People and seats</Link>.
      </p>
      <p className="mt-2 text-sm text-stone-500">
        The groups are ours, not the town&rsquo;s. A consultant the Select Board hired suggests merging some of these boards: see the <Link href="/topics/governance-study" className="text-[var(--brand)] hover:underline">governance study</Link>.
      </p>
    </>
  );
}

/**
 * "My boards": the boards this reader follows (cookie, no account), each with what other boards' meetings said about it
 * lately: coming up on their agendas, asks with no sign yet that this board took them up, the rest of the last 30 days.
 */
async function MyBoards({ defs, mine, today }: { defs: BoardDef[]; mine: string[]; today: string }) {
  const month = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const all = await Promise.all(defs.map((d) => getBoardMentions(d.slug)));
  const waitingAll = all.reduce((n, list) => n + list.filter((m) => noSignYet(m, today, 90)).length, 0);
  return (
    <Fold sub id="my-boards" title="What other boards said about yours"
      gist={waitingAll ? `${waitingAll} asked in the last 90 days, no sign yet` : `${all.reduce((n, list) => n + countMentions(list, today, 30).total, 0)} mentions in the last 30 days`}>
      <div className="grid gap-5 lg:grid-cols-2">
        {defs.map((d, i) => {
          const list = all[i];
          const coming = list.filter((m) => m.date >= today);
          const waiting = list.filter((m) => noSignYet(m, today, 90));
          const recent = list.filter((m) => m.date < today && m.date >= month && !waiting.includes(m));
          const rows = [...coming, ...waiting, ...recent].slice(0, 4);
          const c = countMentions(list, today, 30);
          return (
            <div key={d.slug} className="rounded-xl border border-stone-100 bg-stone-50/50 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/boards/${d.slug}#mentioned`} className="inline-flex items-center gap-2 font-semibold text-stone-900 hover:underline">
                  <BodyIcon slug={d.slug} name={d.name} size={18} />{d.name}
                </Link>
                <FollowBoard slug={d.slug} picked={mine} small />
              </div>
              <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-stone-600">
                <span>Last 30 days: <b className="tabular-nums">{c.total}</b> {c.total === 1 ? "mention" : "mentions"}</span>
                {waiting.length > 0 && <StatusPill kind="attention">{waiting.length} asked in the last 90 days, no sign yet</StatusPill>}
                {coming.length > 0 && <span>{coming.length} on other boards&rsquo; coming agendas</span>}
              </p>
              {rows.length > 0 ? (
                <ul className="mt-1 divide-y divide-stone-100">{rows.map((m) => <MentionRow key={m.id} m={m} today={today} compact />)}</ul>
              ) : <p className="mt-2 text-sm text-stone-500">No other board has named it in the last 30 days.</p>}
              {list.length > rows.length && (
                <Link href={`/boards/${d.slug}#mentioned`} className="mt-1 inline-block text-xs text-[var(--brand)] hover:underline">All {list.length} mentions →</Link>
              )}
            </div>
          );
        })}
      </div>
    </Fold>
  );
}
