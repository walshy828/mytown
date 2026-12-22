import Link from "next/link";
import { Help } from "@/components/help";
import { Icon } from "@/components/visual";
import { RADAR_KIND, type RadarCard, getRadar, radarCiteHref } from "@/lib/radar";

/**
 * Home's "Under the radar" band under the Five: high stakes, little attention, one card per kind. Identity, not status:
 * a pale tint and icon + word, no status color. Research mode adds the scores and the reasons behind them.
 */
export async function UnderRadar({ research }: { research: boolean }) {
  const r = await getRadar();
  if (!r?.items.length) return null;
  return (
    <section aria-labelledby="radar" className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 md:p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <h2 id="radar" className="flex items-center gap-1.5 text-lg font-semibold text-[var(--brand-ink)]">
            <Icon name="SearchCheck" size={18} className="text-[var(--brand)]" />Under the radar
            <Help label="How these are picked">
              Things with a lot at stake (homes, dollars, a lasting change like zoning or borrowing) that have had little
              time before the boards so far, counted from meeting records. At most one of each kind, none from the Five, and
              they change each week. Low attention doesn&apos;t mean anything is wrong; it means it&apos;s easy to miss.
            </Help>
          </h2>
          <p className="mt-0.5 text-sm text-stone-600">Easy to miss this week: worth a look before it reaches a vote.</p>
        </div>
      </div>
      <ul className={`grid gap-3 ${r.items.length === 2 ? "md:grid-cols-2" : r.items.length > 2 ? "md:grid-cols-3" : ""}`}>
        {r.items.map((c) => <li key={c.ref}><RadarItem c={c} research={research} /></li>)}
      </ul>
      {research && r.candidates.length > r.items.length && (
        <details className="mt-3 text-xs text-stone-600">
          <summary className="cursor-pointer">All {r.candidates.length} scored this week (week of {r.week})</summary>
          <table className="mt-2 w-full">
            <thead><tr className="text-left text-stone-500"><th className="pr-2 font-medium">Item</th><th className="pr-2 text-right font-medium">Stakes</th>
              <th className="pr-2 text-right font-medium">Attention</th><th className="text-right font-medium">Radar</th></tr></thead>
            <tbody>
              {r.candidates.slice(0, 15).map((c) => (
                <tr key={c.ref} className="border-t border-stone-200">
                  <td className="py-0.5 pr-2"><Link href={c.href} className="hover:underline">{c.title}</Link> <span className="text-stone-400">{RADAR_KIND[c.kind].label}</span></td>
                  <td className="pr-2 text-right tabular-nums">{c.stakes}</td><td className="pr-2 text-right tabular-nums">{c.attention}</td>
                  <td className="text-right tabular-nums">{c.radar}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

function RadarItem({ c, research }: { c: RadarCard; research: boolean }) {
  const k = RADAR_KIND[c.kind];
  return (
    <article className="flex h-full flex-col gap-1.5 rounded-lg border border-stone-200 bg-white p-3 text-sm">
      <p className="flex items-center gap-1 text-xs font-medium text-stone-500"><Icon name={k.icon} size={14} />{k.label}</p>
      <h3 className="font-semibold leading-snug text-stone-900">
        <Link href={c.href} className="hover:text-[var(--brand)] hover:underline">{c.title}</Link>
      </h3>
      <p className="text-stone-700">
        {c.kind === "gap" && <span className="font-medium">Missing: </span>}{c.why}
        {research && c.cites.slice(0, 2).map((ct, i) => (
          <Link key={i} href={radarCiteHref(ct)} className="ml-1 align-super text-[10px] text-[var(--brand)] hover:underline"
            aria-label={`Source ${i + 1}`}>[{i + 1}]</Link>
        ))}
      </p>
      <p className="flex items-start gap-1 text-xs text-stone-600">
        <Icon name="Users" size={13} className="mt-0.5 text-stone-400" /><span>{c.attention_line}</span>
      </p>
      {c.gap && (
        <p className="flex items-start gap-1 text-xs text-stone-600">
          <Icon name="CircleHelp" size={13} className="mt-0.5 text-stone-400" />
          <span>Not yet known: <Link href={c.gap.href} className="text-[var(--brand)] hover:underline">{c.gap.what}</Link></span>
        </p>
      )}
      {research && (
        <p className="mt-auto pt-1 text-[11px] text-stone-500">
          Stakes {c.stakes} ({c.stakes_reasons.join("; ") || "none"}) · attention {c.attention} · radar {c.radar}
        </p>
      )}
      <Link href={c.href} className="mt-auto pt-1 text-xs font-medium text-[var(--brand)] hover:underline">
        {c.kind === "capital" ? "See the capital plan" : c.kind === "gap" ? "See the question" : "Follow it"} →
      </Link>
    </article>
  );
}
