import { Suspense } from "react";
import { Badge, Loading, Section } from "@/components/ui";
import { FLAGS, getFlags, type FlagKey } from "@/lib/settings";
import { AdminHeader } from "../admin-header";
import { saveFlag } from "./actions";

export const metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const flags = await getFlags();
  const groups = new Map<string, FlagKey[]>();
  for (const k of Object.keys(FLAGS) as FlagKey[]) groups.set(FLAGS[k].group, [...(groups.get(FLAGS[k].group) ?? []), k]);
  return (
    <div className="space-y-8">
      <AdminHeader title="Settings" intro="Switches for what the public pages show. They change the display only; no data is deleted." />
      {[...groups].map(([group, keys]) => (
        <Section key={group} title={group}>
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
            {keys.map((k) => {
              const f = FLAGS[k], on = flags[k];
              return (
                <li key={k} className="flex flex-wrap items-start justify-between gap-4 p-4">
                  <div className="max-w-2xl">
                    <p className="font-medium text-stone-900">{f.label} <Badge tone={on ? "green" : "stone"}>{on ? "On" : "Off"}</Badge></p>
                    <p className="mt-1 text-sm text-stone-700">{on ? f.on : f.off}</p>
                    <p className="mt-1 text-xs text-stone-500">{f.why}</p>
                  </div>
                  <form action={saveFlag}>
                    <input type="hidden" name="key" value={k} />
                    <input type="hidden" name="on" value={String(!on)} />
                    <button type="submit" className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100">
                      Turn {on ? "off" : "on"}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        </Section>
      ))}
    </div>
  );
}
