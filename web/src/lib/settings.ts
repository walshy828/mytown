import "server-only";
import { q, TOWN } from "./db";

/** Editor switches, shown in admin → Settings. Add a row here to add a switch; the default applies until it is saved. */
export const FLAGS = {
  goal_judgment: {
    label: "Goal priority and status",
    group: "Select Board goals",
    default: true,
    on: "Show the priority and on-track / at-risk / behind status you set in goals.yaml on the Goals page.",
    off: "Hidden everywhere. The values stay in goals.yaml and nothing is lost; only activity signals show.",
    why: "Status is set by hand from public records, so it can miss work done outside public view.",
  },
} as const;

export type FlagKey = keyof typeof FLAGS;

export async function getFlags(): Promise<Record<FlagKey, boolean>> {
  const rows = await q<{ key: string; value: unknown }>(`SELECT key, value FROM app_settings WHERE town_slug=$1`, [TOWN]);
  const saved = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(
    (Object.keys(FLAGS) as FlagKey[]).map((k) => [k, typeof saved.get(k) === "boolean" ? (saved.get(k) as boolean) : FLAGS[k].default]),
  ) as Record<FlagKey, boolean>;
}

export async function getFlag(k: FlagKey) {
  return (await getFlags())[k];
}

export async function setFlag(k: FlagKey, on: boolean) {
  await q(
    `INSERT INTO app_settings (town_slug, key, value) VALUES ($1,$2,to_jsonb($3::boolean))
     ON CONFLICT (town_slug, key) DO UPDATE SET value=excluded.value, updated_at=now()`,
    [TOWN, k, on],
  );
}
