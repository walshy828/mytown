import "server-only";
import { connection } from "next/server";
import { TOWN } from "./db";

/** Admin → YouTube: the worker's caption queue (worker/towndigest/youtube_queue.py), read and changed through the worker. */
export type QueueVideo = {
  video_id: string; url: string; source_id: string; source: string; title: string | null; board: string | null;
  meeting_date: string | null; status: "queued" | "pending" | "failed" | "no_captions" | "skipped"; first: boolean;
  reason: string | null; retry_at: string | null;
};
export type QueueEvent = "listed" | "fetched" | "pending" | "no_captions" | "refused" | "error" | "paused" | "resumed" | "edited";
export type YouTubeStatus = {
  active: boolean; why: string; scheduler: boolean;
  cooldown: { until: string; at: string; hours: number; strikes: number; reason: string; video_id?: string | null; title?: string | null } | null;
  running: { id: number; detail: string | null } | null;
  batch: number; full_batch: number; every_min: number; next_batch_at: string | null;
  counts: Partial<Record<"ok" | "queued" | "pending" | "failed" | "no_captions" | "skipped", number>>;
  due: number; last_24h: Partial<Record<QueueEvent, number>>;
  queue: QueueVideo[]; later: QueueVideo[]; stuck: QueueVideo[];
  log: { at: string; source_id: string; event: QueueEvent; video_id: string | null; title: string | null; detail: string | null }[];
};

const url = () => `${process.env.WORKER_URL ?? "http://localhost:8077"}/youtube?town=${encodeURIComponent(TOWN)}`;
const token = () => ({ "x-api-token": process.env.WORKER_API_TOKEN ?? "" });

/** Null when the worker can't be reached (the page says so). */
export async function getYouTubeStatus(): Promise<YouTubeStatus | null> {
  await connection();
  try {
    const res = await fetch(url(), { cache: "no-store", signal: AbortSignal.timeout(6000), headers: token() });
    return res.ok ? ((await res.json()) as YouTubeStatus) : null;
  } catch {
    return null;
  }
}

export async function changeYouTubeQueue(body: Record<string, string>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url(), {
      method: "POST", cache: "no-store", headers: { ...token(), "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    return res.ok ? { ok: true } : { ok: false, error: out.error ?? `Worker returned HTTP ${res.status}` };
  } catch {
    return { ok: false, error: "Couldn't reach the worker. Is `towndigest serve` running?" };
  }
}
