import Link from "next/link";
import type { ItemRow, RiskRow } from "@/lib/dashboard";
import type { MeetingRow } from "@/lib/data";
import { Badge, CATEGORY, DecisionNext, Empty, fmtDate, usd } from "./ui";
import { MoneyTag } from "./visual";

/** One decision that's still ahead. */
export function DecisionCard({ r }: { r: ItemRow }) {
  const it = r.item;
  return (
    <li className="rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        {it.decision.decide_by && (
          <span className="rounded bg-[var(--brand)] px-2 py-0.5 text-xs font-medium text-white">
            {fmtDate(it.decision.decide_by, { month: "short", day: "numeric" })}
          </span>
        )}
        <Link href={`/topics/${it.topic_id}`} className="font-medium hover:underline">{it.title}</Link>
        {it.tax_impact.level === "high" && <MoneyTag>tax impact: high</MoneyTag>}
      </div>
      <p className="mt-1 text-sm text-stone-700">{it.summary}</p>
      <p className="mt-1 text-sm text-stone-600"><span className="text-stone-500">Next: </span><DecisionNext d={it.decision} /></p>
      <p className="mt-1 text-xs text-stone-500">
        From <Link href={`/meetings/${r.meeting_id}`} className="hover:underline">{r.board}, {fmtDate(r.meeting_date)}</Link>
      </p>
    </li>
  );
}

export function VoteRow({ r }: { r: ItemRow }) {
  const d = r.item.decision;
  return (
    <li className="py-2">
      <p className="text-sm"><span className="font-medium">{d.outcome ?? r.item.title}</span>{d.vote ? <span className="text-stone-500"> ({d.vote})</span> : null}</p>
      <p className="text-xs text-stone-500">
        <Link href={`/meetings/${r.meeting_id}`} className="hover:underline">{r.board}, {fmtDate(r.meeting_date)}</Link>
      </p>
    </li>
  );
}

export function MoneyRow({ r }: { r: ItemRow }) {
  const it = r.item;
  const cat = CATEGORY[it.category] ?? CATEGORY.nice;
  return (
    <li className="rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/topics/${it.topic_id}`} className="font-medium hover:underline">{it.title}</Link>
        <Badge tone={cat.tone}>{cat.label}</Badge>
        {it.tax_impact.level !== "none" && it.tax_impact.level !== "unknown" && <MoneyTag>tax impact: {it.tax_impact.level}</MoneyTag>}
      </div>
      {it.amounts.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm">
          {it.amounts.map((a, i) => (
            <li key={i}><strong className="font-semibold">{a.is_estimate ? "~" : ""}{usd(a.amount_usd)}</strong> {a.label}{a.is_estimate ? <span className="text-stone-500"> (estimate)</span> : null}</li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-sm text-stone-700">{it.summary}</p>
      {it.tax_impact.note && <p className="mt-1 text-xs text-stone-500">{it.tax_impact.note}</p>}
      <p className="mt-1 text-xs text-stone-500">
        <Link href={`/meetings/${r.meeting_id}`} className="hover:underline">{r.board}, {fmtDate(r.meeting_date)}</Link>
      </p>
    </li>
  );
}

export function RiskList({ rows, empty }: { rows: RiskRow[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="space-y-2">
      {rows.slice(0, 12).map((r, i) => (
        <li key={i} className="text-sm">
          {r.text}{" "}
          <Link href={`/meetings/${r.meeting_id}`} className="whitespace-nowrap text-xs text-stone-500 hover:underline">{r.board}, {fmtDate(r.meeting_date)}</Link>
        </li>
      ))}
    </ul>
  );
}

const todayET = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export function MeetingList({ rows, headlines, empty }: { rows: MeetingRow[]; headlines?: Map<number, string>; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {rows.map((m) => (
        <li key={m.id} className="px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="w-24 shrink-0 text-sm text-stone-500">{fmtDate(m.meeting_date)}</span>
            <Link href={`/meetings/${m.id}`} className={m.status === "canceled" ? "text-stone-400 line-through" : "font-medium hover:underline"}>{m.board}</Link>
            {m.status === "canceled" && <Badge tone="stone">canceled</Badge>}
            {m.flags.includes("revised") && <Badge tone="amber">revised agenda</Badge>}
            <span className="ml-auto flex gap-3 text-xs text-stone-500">
              {Array.from(new Set(m.docs.map((d) => d.kind))).map((k) => <span key={k}>{k}</span>)}
              {m.zoom?.url && m.status !== "canceled" && m.meeting_date >= todayET() && (
                <a href={m.zoom.url} className="font-medium text-sky-700 hover:underline"
                  title={[m.zoom.webinar_id && `Webinar ID ${m.zoom.webinar_id}`, m.zoom.passcode && `Passcode ${m.zoom.passcode}`].filter(Boolean).join(" · ")}>
                  Zoom
                </a>
              )}
              {m.video_urls.length > 0 && <span>video</span>}
            </span>
          </div>
          {headlines?.get(m.id) && <p className="mt-1 text-sm text-stone-600 sm:pl-[6.75rem]">{headlines.get(m.id)}</p>}
        </li>
      ))}
    </ul>
  );
}
