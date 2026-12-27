import Link from "next/link";
import type { ItemRow, RiskRow } from "@/lib/dashboard";
import { Badge, CATEGORY, Empty, fmtDate, usd } from "./ui";
import { MoneyTag } from "./visual";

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
