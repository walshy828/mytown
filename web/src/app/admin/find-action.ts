"use server";

import { getSources } from "@/lib/admin";
import { actionEditor } from "@/lib/auth";
import { q, TOWN } from "@/lib/db";
import { fmtWhen, kindLabel, type RunKind, runKindSql } from "@/lib/sources";
import type { IconName } from "@/lib/visual";

export type FindHit = { href: string; icon: IconName; title: string; note: string };

/** Topics, sources and runs for quick find. Pages are matched in the browser (lib/admin-nav.ts). */
export async function adminFind(text: string): Promise<FindHit[]> {
  if (!(await actionEditor())) return [];
  const term = String(text ?? "").trim().slice(0, 80);
  if (!term) return [];
  const run = term.match(/^(?:run\s*)?#?(\d{1,7})$/i)?.[1];
  const words = term.toLowerCase().split(/\s+/).map((w) => `%${w.replace(/[\\%_]/g, "\\$&")}%`);
  const sources = await getSources();
  const [topics, runs] = await Promise.all([
    q<{ topic_id: string; title: string; status: string; hidden: boolean }>(
      `SELECT topic_id, title, status, hidden FROM topics
        WHERE town_slug=$1 AND lower(title || ' ' || replace(topic_id,'-',' ')) LIKE ALL($2::text[])
        ORDER BY status='closed', hidden, length(title) LIMIT 7`, [TOWN, words]),
    run ? q<{ id: number; kind: RunKind; started_at: string; status: string }>(
      `SELECT id::int, ${runKindSql(sources)} AS kind, started_at::text, status FROM runs WHERE town_slug=$1 AND id=$2`, [TOWN, run]) : [],
  ]);
  const plain = term.toLowerCase().split(/\s+/);
  return [
    ...runs.map((r) => ({ href: `/admin/runs/${r.id}`, icon: "History" as const, title: `Run #${r.id}`, note: `${kindLabel(r.kind)}, ${fmtWhen(r.started_at)}` })),
    ...topics.map((t) => ({ href: `/admin/topics?q=${encodeURIComponent(t.title)}`, icon: "MessagesSquare" as const, title: t.title,
      note: t.hidden ? "Topic, hidden" : t.status === "closed" ? "Topic, closed" : "Topic" })),
    ...sources.filter((s) => plain.every((w) => `${s.label} ${s.id}`.toLowerCase().includes(w))).slice(0, 5)
      .map((s) => ({ href: `/admin/collection?q=${encodeURIComponent(s.label)}`, icon: "Rss" as const, title: s.label, note: "Source" })),
  ];
}
