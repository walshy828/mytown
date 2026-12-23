/**
 * What the Calendar page shows: one entry per body per day, with its meeting (if one is posted) and every decision
 * and deadline that earlier meetings put on that day. No AI: posted agendas, previews and summaries already written.
 */
import { shiftDay } from "./activity";
import { bodyKey, clockTime, itemKey, restatesRow } from "./calendar";
import { getDeadlines } from "./dashboard";
import { getMeetings } from "./data";
import { getDayMeetings } from "./headlines";
import type { RankedDecision } from "./priority";

export type AgendaItem = { what: string; href: string; /** A decision due that day, else a deadline. */ decision?: boolean };
export type AgendaEntry = {
  date: string; body: string | null;
  meeting?: { href: string; canceled: boolean; important: boolean; /** A smaller board, or canceled. */ minor: boolean; time: string | null; about: string | null; zoom: string | null };
  items: AgendaItem[];
};

export async function getAgenda(today: string, daysAhead: number, decisions: RankedDecision[]): Promise<{ entries: AgendaEntry[]; until: string }> {
  // Meetings are posted a week or two ahead; decisions and deadlines reach further, so the window is fixed.
  const until = shiftDay(today, daysAhead);
  const [meetings, deadlines, details] = await Promise.all([getMeetings(0, daysAhead), getDeadlines(), getDayMeetings(today, until)]);
  const detail = new Map(details.map((m) => [m.id, m]));
  const rows = new Map<string, AgendaEntry>();
  const row = (date: string, body: string | null) => {
    const k = `${date}|${bodyKey(body) || "?"}`;
    if (!rows.has(k)) rows.set(k, { date, body, items: [] });
    return rows.get(k)!;
  };
  for (const m of meetings) {
    const d = detail.get(m.id), canceled = m.status === "canceled";
    row(m.meeting_date, m.board).meeting = {
      href: `/meetings/${m.id}`, canceled, important: m.priority <= 1, minor: canceled || m.priority > 2,
      time: clockTime(d?.preview?.start_time ?? d?.zoom_time), about: d?.preview?.headline ?? null, zoom: d?.zoom_url ?? null,
    };
  }
  // Dated decisions first, so a deadline that restates one becomes its decision rather than a second line.
  for (const r of [...decisions].sort((a, b) => b.importance - a.importance)) {
    const date = r.item.decision.decide_by;
    if (!date || date < today || date > until) continue;
    // "Select Board (budget vote), then Advisory Committee and Town Meeting": the day's row is the first body named.
    const decider = (r.item.decision.decided_by_body ?? "").split(/,|;| then | \(/)[0].trim() || r.board;
    const e = row(date, decider), what = r.item.title;
    if (!e.items.some((x) => itemKey(x.what) === itemKey(what)))
      e.items.push({ what, href: `/meetings/${r.meeting_id}${r.idx != null ? `?item=${r.idx}#item-${r.idx}` : ""}`, decision: true });
  }
  for (const d of deadlines) {
    if (d.date! < today || d.date! > until || restatesRow(d.what, d.body ?? null)) continue;
    const e = row(d.date!, d.body ?? null);
    // The same plan is often written down by several meetings in slightly different words: keep the first.
    if (!e.items.some((x) => itemKey(x.what) === itemKey(d.what))) e.items.push({ what: d.what, href: `/meetings/${d.meeting_id}` });
  }
  // A deadline that only restated a meeting not posted yet leaves nothing to show.
  const entries = [...rows.values()].filter((e) => e.meeting || e.items.length)
    .sort((a, b) => a.date.localeCompare(b.date) || Number(!a.meeting) - Number(!b.meeting));
  return { entries, until };
}

/** What a day or a week holds, counted. Canceled meetings don't count. */
export function tally(entries: AgendaEntry[]) {
  const items = entries.flatMap((e) => e.items), decisions = items.filter((x) => x.decision).length;
  return { meetings: entries.filter((e) => e.meeting && !e.meeting.canceled).length, decisions, deadlines: items.length - decisions };
}

/** "2 meetings, 3 decisions, 1 deadline" */
export function tallyWords(entries: AgendaEntry[]) {
  const t = tally(entries), w = (n: number, one: string) => n > 0 && `${n} ${one}${n === 1 ? "" : "s"}`;
  return [w(t.meetings, "meeting"), w(t.decisions, "decision"), w(t.deadlines, "deadline")].filter(Boolean).join(", ");
}
