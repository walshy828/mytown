import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/visual";
import { FilterList } from "@/components/filter-list";
import { RADAR_KIND, type RadarCard, getRadar, getRadarOverrides } from "@/lib/radar";
import { AdminHeader } from "../../admin-header";
import { RadarButton } from "./forms";

const ROW = "lg:grid lg:grid-cols-[minmax(0,1fr)_4rem_4.5rem_4rem_10rem] lg:gap-x-4";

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
  const [radar, overrides] = await Promise.all([getRadar(), getRadarOverrides()]);
  const live = new Map(overrides.map((o) => [o.ref, o]));
  const onHome = new Set((radar?.items ?? []).map((c) => c.ref));
  const cands = radar?.candidates ?? [];
  const known = new Set(cands.map((c) => c.ref));
  return (
    <div className="space-y-6">
      <AdminHeader title="Under the radar" actions={<RadarButton op="rebuild" />} intro={<>
        Home shows up to three cards a week: high stakes, little attention, one of each kind, none from the Five. <strong>Pin</strong> puts a card on
        Home whatever its score; <strong>Hide</strong> keeps it off until you clear it. Either one picks this week&apos;s cards again at once.</>} />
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
        <FilterList noun="scored" placeholder="Search scored items" empty="Nothing scored matches."
          filters={[...Object.entries(RADAR_KIND).map(([k, v]) => ({ id: k, label: v.label, tag: k })), { id: "home", label: "On Home", tag: "home" }, { id: "set", label: "Pinned or hidden", tag: "set" }]}
          head={<div className={`px-4 py-2 ${ROW}`}><span>Item</span><span className="text-right">Stakes</span><span className="text-right">Attention</span><span className="text-right">Radar</span><span>Editor</span></div>}
          items={cands.map((c) => {
            const o = live.get(c.ref);
            return {
              key: c.ref, text: `${c.title} ${c.stakes_reasons.join(" ")} ${c.attention_line}`, tags: [c.kind, ...(onHome.has(c.ref) ? ["home"] : []), ...(o ? ["set"] : [])],
              node: (
                <div className={`space-y-2 px-4 py-2.5 text-sm lg:space-y-0 ${ROW}`}>
                  <div className="min-w-0">
                    <Kind c={c} />
                    <Link href={c.href} className="font-medium text-stone-900 hover:underline">{c.title}</Link>
                    {onHome.has(c.ref) && <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">On Home</span>}
                    <p className="text-xs text-stone-500">{c.stakes_reasons.join("; ") || "no stakes reason"} · {c.attention_line}</p>
                  </div>
                  <span className="hidden text-right tabular-nums lg:block">{c.stakes}</span>
                  <span className="hidden text-right tabular-nums lg:block">{c.attention}</span>
                  <span className="hidden text-right tabular-nums lg:block">{c.radar}</span>
                  <p className="text-xs tabular-nums text-stone-600 lg:hidden">Stakes {c.stakes}, attention {c.attention}, radar {c.radar}</p>
                  <div>
                    {o ? <span className="inline-flex items-center gap-2 text-xs">{o.action === "pin" ? "Pinned" : "Hidden"}<RadarButton op="clear" refId={c.ref} /></span>
                      : <span className="inline-flex gap-1.5"><RadarButton op="pin" refId={c.ref} /><RadarButton op="hide" refId={c.ref} /></span>}
                  </div>
                </div>
              ),
            };
          })} />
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
