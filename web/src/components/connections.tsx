/**
 * Where else a topic is moving (lib/activity.ts): the Elsewhere chips under an agenda or summary item, the meeting
 * page's Connections grid (topics down, boards across) and the topic page's "Coming up on agendas". Server components.
 * Kinds are identity, shown by glyph and word: on an agenda (calendar), discussed (speech bubbles), mentioned (page).
 */
import Link from "next/link";
import { fmtDate } from "./ui";
import { BodyIcon, Icon } from "./visual";
import { byBoard, type Activity, type ActivityKind, type BoardActivity } from "@/lib/activity";
import type { IconName } from "@/lib/visual";

export const KIND: Record<ActivityKind, { icon: IconName; word: string; past: string }> = {
  agenda: { icon: "CalendarClock", word: "on the agenda", past: "was on the agenda" },
  discussed: { icon: "MessagesSquare", word: "discussed", past: "discussed" },
  mentioned: { icon: "FileText", word: "mentioned", past: "mentioned" },
};

const short = (d: string) => fmtDate(d, { month: "short", day: "numeric" });

function verb(a: Activity, today: string) {
  return a.kind === "agenda" ? (a.date >= today ? `on the agenda ${short(a.date)}` : `was on the agenda ${short(a.date)}`)
    : `${KIND[a.kind].word} ${short(a.date)}`;
}

/** "Elsewhere": other boards on the same topic, one chip each, the soonest agenda or latest discussion first. */
export function Elsewhere({ groups, topicId, today, max = 4, label = "Elsewhere" }: { groups: BoardActivity[]; topicId: string; today: string; max?: number; label?: string }) {
  if (!groups.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="mr-0.5 text-stone-500">{label}:</span>
      {groups.slice(0, max).map((g) => (
        <Link key={g.board} href={g.lead.href} title={`${g.board}: ${g.lead.title || KIND[g.lead.kind].word} (${g.items.length} in all)`}
          className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2 py-0.5 text-stone-700 hover:border-[var(--brand)] hover:text-[var(--brand)]">
          <BodyIcon name={g.board} size={12} className="text-stone-500" />
          <span className="font-medium">{g.board}</span>
          <Icon name={KIND[g.lead.kind].icon} size={11} className="text-stone-400" />
          <span>{verb(g.lead, today)}</span>
        </Link>
      ))}
      {groups.length > max && (
        <Link href={`/topics/${topicId}#coming-up`} className="text-[var(--brand)] hover:underline">+{groups.length - max} more</Link>
      )}
    </div>
  );
}

function Cell({ g, today }: { g: BoardActivity | undefined; today: string }) {
  if (!g) return <span aria-hidden className="text-stone-200">·</span>;
  const a = g.lead;
  const upcoming = a.kind === "agenda" && a.date >= today;
  return (
    <Link href={a.href} title={`${g.board}: ${verb(a, today)}${a.title ? `, ${a.title}` : ""}`}
      aria-label={`${g.board}, ${verb(a, today)}`}
      className="inline-flex flex-col items-center gap-0.5 rounded px-1 py-0.5 hover:bg-stone-100">
      {a.kind === "discussed" ? <span className="h-3 w-3 rounded-full bg-[var(--brand)]" />
        : upcoming ? <Icon name="CalendarClock" size={14} className="text-[var(--status-active)]" strokeWidth={2.25} />
        : a.kind === "agenda" ? <span className="h-3 w-3 rounded-full bg-[var(--brand)]/40" />
        : <span className="h-3 w-3 rounded-full border-2 border-stone-400" />}
      <span className="text-[10px] tabular-nums text-stone-500">{short(a.date)}</span>
    </Link>
  );
}

/**
 * Connections: this meeting's topics down the side, the boards that touched them in the last 90 days or have them on an
 * agenda in the next three weeks across the top. One glance shows a matter moving through several boards at once.
 */
export function ConnectionsGrid({ topics, activity, board, today }: {
  topics: { topic_id: string; title: string }[]; activity: Activity[]; board: string; today: string;
}) {
  const rows = topics.map((t) => ({ t, groups: byBoard(activity, t.topic_id, today) }));
  const count = new Map<string, number>();
  for (const r of rows) for (const g of r.groups) count.set(g.board, (count.get(g.board) ?? 0) + 1);
  const boards = [...count.keys()].sort((a, b) => (a === board ? -1 : b === board ? 1 : (count.get(b)! - count.get(a)!) || a.localeCompare(b))).slice(0, 9);
  const shown = rows.filter((r) => r.groups.some((g) => boards.includes(g.board)));
  if (!shown.length || boards.every((b) => b === board)) return null;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 align-bottom">
              <th className="sticky left-0 bg-white px-3 py-2 text-left font-medium text-stone-500">Topic</th>
              {boards.map((b) => (
                <th key={b} scope="col" className="w-20 px-1 py-2 text-center text-[11px] font-medium leading-tight text-stone-600">
                  <BodyIcon name={b} size={14} className="mx-auto mb-0.5 block text-stone-500" />
                  {b === board ? <>{b}<span className="block text-stone-400">(other sessions)</span></> : b}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ t, groups }) => (
              <tr key={t.topic_id} className="border-b border-stone-100 last:border-0">
                <th scope="row" className="sticky left-0 bg-white px-3 py-2 text-left font-normal">
                  <Link href={`/topics/${t.topic_id}`} className="text-[var(--brand)] hover:underline">{t.title}</Link>
                </th>
                {boards.map((b) => <td key={b} className="px-1 py-1 text-center"><Cell g={groups.find((g) => g.board === b)} today={today} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600" aria-label="Key">
        <li className="flex items-center gap-1.5"><Icon name="CalendarClock" size={13} className="text-[var(--status-active)]" />On an upcoming agenda</li>
        <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[var(--brand)]" />Discussed at a meeting</li>
        <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-stone-400" />Mentioned in a document</li>
        <li className="text-stone-400">Last 90 days and next 3 weeks; the newest or next one per board. Tap a mark to open it.</li>
      </ul>
    </div>
  );
}

/** Topic page: the topic on upcoming agendas (meeting previews), soonest first. */
export function ComingUp({ items, today }: { items: Activity[]; today: string }) {
  const up = items.filter((a) => a.kind === "agenda" && a.date >= today).sort((a, b) => a.date.localeCompare(b.date) || a.board.localeCompare(b.board));
  if (!up.length) return null;
  return (
    <ul className="space-y-2">
      {up.map((a) => (
        <li key={a.href}>
          <Link href={a.href} className="flex items-start gap-3 rounded-lg border border-stone-200 bg-white px-4 py-3 hover:border-[var(--brand)]">
            <span className="w-20 shrink-0 text-sm font-semibold text-[var(--brand)]">{fmtDate(a.date, { weekday: "short", month: "short", day: "numeric" })}</span>
            <span className="text-sm">
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-900"><BodyIcon name={a.board} size={14} />{a.board}</span>
              <span className="block text-stone-600">{a.title}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
