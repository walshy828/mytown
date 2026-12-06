import Link from "next/link";
import { BarChart } from "@/components/charts";
import { Card, Section, usd } from "@/components/ui";
import type { DemoPoint } from "@/lib/about";

export type SpendRow = { name: string; now: number; share: number; share0: number; cagr: number | null; from: number; year: number; total: number };

/** The operating budget by function: how big each slice is, how its share has moved, and what it costs per resident. */
export function Spending({ spend, pop }: { spend: SpendRow[]; pop?: DemoPoint }) {
  const { year, total, from } = spend[0];
  const fastest = spend.filter((r) => r.cagr !== null).sort((a, b) => b.cagr! - a.cagr!)[0];
  return (
    <Section title="Where the town spends" action={<Link href="/budget" className="text-sm text-[var(--brand)] hover:underline">Full budget →</Link>}>
      <div className="grid gap-4 md:grid-cols-2">
        <BarChart title="Operating budget by function" subtitle={`FY${year}, ${usd(total)} voted at Town Meeting`} items={spend.map((r) => ({ label: r.name, value: r.now }))} fmt={usd} source="Town budget documents"
          help={{ what: "Where each dollar of the voted operating budget goes: schools, public safety, benefits and so on. Employee benefits and debt cover both town and school staff and borrowing.", lean: "neutral" }} />
        <Card>
          <p className="font-medium text-stone-900">How the mix has shifted</p>
          <p className="text-xs text-stone-500">Share of the budget, FY{from} to FY{year}{pop ? ` · per resident uses the ${pop.year} population` : ""}</p>
          <table className="mt-2 w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left text-xs text-stone-500">
                <th className="font-normal">Function</th><th className="text-right font-normal">Share</th><th className="text-right font-normal">Was</th>
                {pop && <th className="text-right font-normal">Per resident</th>}
              </tr>
            </thead>
            <tbody>
              {spend.map((r) => (
                <tr key={r.name} className="border-t border-stone-100">
                  <td className="py-1">{r.name}</td>
                  <td className="py-1 text-right">{r.share.toFixed(1)}%</td>
                  <td className="py-1 text-right text-stone-500">{r.share0.toFixed(1)}%</td>
                  {pop && <td className="py-1 text-right">{`$${Math.round(r.now / pop.value).toLocaleString("en-US")}`}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {fastest && fastest.cagr !== null && <p className="mt-2 text-xs text-stone-600">Fastest growing: {fastest.name.toLowerCase()}, +{fastest.cagr.toFixed(1)}% a year since FY{fastest.from}.</p>}
        </Card>
      </div>
      <p className="mt-3 text-xs text-stone-500">Comparing these shares with neighboring towns needs the state&apos;s Schedule A (actual spending by function, all municipalities). Once that export is uploaded it can sit beside this chart on the same categories.</p>
    </Section>
  );
}
