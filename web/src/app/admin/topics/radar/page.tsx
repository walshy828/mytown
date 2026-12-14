import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/visual";
import { getQueue } from "@/lib/topics-admin";
import { RADAR_KIND, type RadarCard, getRadar, getRadarOverrides } from "@/lib/radar";
import { TopicsSubnav } from "../subnav";
import { RadarButton } from "./forms";

export const metadata = { title: "Under the radar" };

/**
 * Editors' controls for Home's "Under the radar" band (worker/towndigest/radar.py): this week's cards, every scored
 * candidate with its reasons, and pins and hides. Each change picks this week's cards again at once.
 */
export default function RadarAdminPage() {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <RadarAdmin />
    </Suspense>
  );
}

async function RadarAdmin() {
  const [radar, overrides, { total }] = await Promise.all([getRadar(), getRadarOverrides(), getQueue(1)]);
  const live = new Map(overrides.map((o) => [o.ref, o]));
  const onHome = new Set((radar?.items ?? []).map((c) => c.ref));
  const cands = radar?.candidates ?? [];
  const known = new Set(cands.map((c) => c.ref));
  return (
    <div className="space-y-6">
      <TopicsSubnav current="radar" badges={{ main: total }} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-stone-600">
          Home shows up to three cards under the Five each week: high stakes, little attention, one of each kind, none from
          the Five. <strong>Pin</strong> puts a card on Home whatever its score (pins go first, up to three).{" "}
          <strong>Hide</strong> keeps it off until you clear it. Either one picks this week&apos;s cards again at once; the
          nightly run keeps them otherwise.
        </p>
        <RadarButton op="rebuild" />
      </div>

      <section>
        <h2 className="mb-2 font-semibold text-stone-900">On Home this week{radar ? <span className="font-normal text-stone-500"> (week of {radar.week})</span> : null}</h2>
        {!radar?.items.length ? <p className="text-sm text-stone-500">No cards this week. Nothing scored high enough, or the picks haven&apos;t been made yet.</p> : (
          <ul className="grid gap-3 md:grid-cols-3">
            {radar.items.map((c) => (
              <li key={c.ref} className="rounded-lg border border-stone-200 bg-white p-3 text-sm">
                <Kind c={c} />
                <Link href={c.href} className="font-semibold text-stone-900 hover:underline">{c.title}</Link>
                <p className="mt-1 text-xs text-stone-600">{c.attention_line}</p>
                <Scores c={c} />
                <div className="mt-2 flex flex-wrap gap-2">
                  {live.get(c.ref)?.action === "pin" ? <><span className="text-xs text-stone-600"><Icon name="Flag" size={12} className="mr-0.5 inline" />Pinned</span><RadarButton op="clear" refId={c.ref} /></>
                    : <RadarButton op="hide" refId={c.ref} withReason />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {overrides.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold text-stone-900">Your pins and hides</h2>
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
            {overrides.map((o) => {
              const c = cands.find((x) => x.ref === o.ref);
              return (
                <li key={o.ref} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>
                    <span className="font-medium">{o.action === "pin" ? "Pinned" : "Hidden"}:</span> {c ? c.title : <code>{o.ref}</code>}
                    <span className="text-xs text-stone-500"> · {o.author}, {o.created_at.slice(0, 10)}{o.reason ? ` · ${o.reason}` : ""}</span>
                    {!known.has(o.ref) && <span className="text-xs text-stone-500"> (not among this week&apos;s scored items)</span>}
                  </span>
                  <RadarButton op="clear" refId={o.ref} />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-1 font-semibold text-stone-900">Everything scored this week</h2>
        <p className="mb-2 text-xs text-stone-500">
          Radar = stakes × (1 − attention ÷ 100). A card needs stakes of 40 or more unless pinned. Stakes and attention come from
          printed facts and meeting counts; the reasons say which.
        </p>
        <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              <th className="px-3 py-1.5 font-medium">Item</th><th className="px-2 py-1.5 text-right font-medium">Stakes</th>
              <th className="px-2 py-1.5 text-right font-medium">Attention</th><th className="px-2 py-1.5 text-right font-medium">Radar</th>
              <th className="px-3 py-1.5 font-medium">Editor</th>
            </tr></thead>
            <tbody>
              {cands.map((c) => {
                const o = live.get(c.ref);
                return (
                  <tr key={c.ref} className="border-b border-stone-100 align-top">
                    <td className="px-3 py-2">
                      <Kind c={c} />
                      <Link href={c.href} className="font-medium text-stone-900 hover:underline">{c.title}</Link>
                      {onHome.has(c.ref) && <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-700">On Home</span>}
                      <p className="text-xs text-stone-500">{c.stakes_reasons.join("; ") || "no stakes reason"} · {c.attention_line}</p>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{c.stakes}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{c.attention}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{c.radar}</td>
                    <td className="px-3 py-2">
                      {o ? <span className="inline-flex items-center gap-2 text-xs">{o.action === "pin" ? "Pinned" : "Hidden"}<RadarButton op="clear" refId={c.ref} /></span>
                        : <span className="inline-flex gap-1.5"><RadarButton op="pin" refId={c.ref} /><RadarButton op="hide" refId={c.ref} /></span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Kind({ c }: { c: RadarCard }) {
  const k = RADAR_KIND[c.kind];
  return <p className="flex items-center gap-1 text-xs text-stone-500"><Icon name={k.icon} size={13} />{k.label}</p>;
}

function Scores({ c }: { c: RadarCard }) {
  return <p className="mt-1 text-[11px] text-stone-500">Stakes {c.stakes} · attention {c.attention} · radar {c.radar}</p>;
}
