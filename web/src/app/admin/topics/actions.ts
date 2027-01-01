"use server";

import { actionEditor, SIGNED_OUT } from "@/lib/auth";

import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { TOWN } from "@/lib/db";

export type TopicState = { message: string; ok: boolean } | null;

const WORKER = () => process.env.WORKER_URL ?? "http://localhost:8077";

/** Topic edits go through the worker (towndigest.topics), so the CLI, the admin page and (later) MCP share one set of rules. */
async function send(body: Record<string, unknown>, ok: (r: Record<string, unknown>) => string): Promise<TopicState> {
  try {
    const res = await fetch(`${WORKER()}/topics?town=${encodeURIComponent(TOWN)}`, {
      method: "POST", cache: "no-store",
      headers: { "x-api-token": process.env.WORKER_API_TOKEN ?? "", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: out.error ?? `Worker returned HTTP ${res.status}` };
    refresh();
    return { ok: true, message: ok(out.result ?? {}) };
  } catch {
    return { ok: false, message: "Couldn't reach the worker. Is `towndigest serve` running?" };
  }
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function fields(f: FormData) {
  const out: Record<string, unknown> = {
    title: str(f, "title"), brief: str(f, "brief"), search_terms: str(f, "search_terms"),
    exclude_terms: str(f, "exclude_terms"), parent_topic_id: str(f, "parent_topic_id") || null,
    status: str(f, "status") || undefined, featured: f.get("featured") === "on", hidden: f.get("hidden") === "on",
    boost: Number(str(f, "boost") || 0), boost_reason: str(f, "boost_reason"),
  };
  if (str(f, "boost_until")) out.boost_until = str(f, "boost_until");
  if (f.has("area_id")) {
    out.area_id = str(f, "area_id") || null;
    out.also_area_ids = f.getAll("also_area_ids").map(String).filter(Boolean);
  }
  return out;
}

export async function createTopic(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "create", topic_id: str(f, "topic_id"), ...fields(f) },
    (r) => `Created ${r.topic_id}. It is now offered to the AI for every new meeting and document.`);
}

export async function updateTopic(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "update", topic_id: str(f, "topic_id"), ...fields(f) }, () => "Saved.");
}

export async function mergeTopic(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "merge", from: str(f, "from"), into: str(f, "into") },
    (r) => `Merged ${r.merged} into ${r.into} (${r.mentions_moved} pieces of evidence moved).`);
}

export async function decideProposal(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const res = await send({ action: "decide", id: Number(str(f, "id")), decision: str(f, "decision"), into: str(f, "into"), title: str(f, "title") },
    (r) => r.merged ? `Merged ${r.merged} into ${r.into}.` : r.created ? `Created ${r.created}.` : "Marked as not a topic.");
  // The review moves on here, to the destination the page worked out before the decision: afterwards the decided item
  // has lost its evidence or its place in the queue, so "next" can't be worked out from it any more.
  const next = str(f, "next");
  if (res?.ok && /^\/admin\/topics\/review(\?|$)/.test(next)) {
    const u = new URL(next, "http://local");
    u.searchParams.set("done", res.message);
    redirect(u.pathname + u.search, RedirectType.replace);
  }
  return res;
}

export async function matchTopic(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "match", topic_id: str(f, "topic_id") }, (r) => {
    const n = Number(r.new_candidates ?? 0);
    return n ? `Found ${n} new passage${n === 1 ? "" : "s"} to check. Ask Claude to "judge the topic matches" (town-refresh).`
      : "No new passages found (add or change search terms to look for more).";
  });
}

/** Set aside dollar figures that are wrong or off-topic: the topic's "biggest figure" then comes from the next one down. */
export async function setIgnoredFigures(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const ignore = f.getAll("ignore").map(String).filter(Boolean);
  return send({ action: "update", topic_id: str(f, "topic_id"), usd_ignore: ignore },
    () => ignore.length ? `Saved. ${ignore.length} figure${ignore.length === 1 ? "" : "s"} set aside.` : "Saved. All figures count.");
}

/** Area, other areas and parent of one topic (marks the grouping as yours when any of them changes). */
export async function setGrouping(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "update", topic_id: str(f, "topic_id"), area_id: str(f, "area_id") || null,
    also_area_ids: f.getAll("also_area_ids").map(String).filter(Boolean), parent_topic_id: str(f, "parent_topic_id") || null },
    () => "Saved.");
}

/** Accept proposed groupings as they are: one topic, or every proposed topic in an area. */
export async function confirmGrouping(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const topicIds = f.getAll("topic_id").map(String).filter(Boolean);
  return send({ action: "confirm_grouping", topic_ids: topicIds, area_id: str(f, "area_id") || null },
    (r) => `Confirmed ${r.confirmed}.`);
}

export async function saveArea(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "area", area_id: str(f, "area_id"), title: str(f, "title"), blurb: str(f, "blurb"), sort: str(f, "sort") },
    (r) => `Saved ${r.area_id}.`);
}

export async function deleteArea(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "area_delete", area_id: str(f, "area_id"), move_to: str(f, "move_to") || null },
    (r) => `Deleted. ${r.moved} topic${r.moved === 1 ? "" : "s"} ${r.to ? `moved to ${r.to}` : "left without an area"}.`);
}

/** One suggested change to an existing topic (weekly filing check): approve or dismiss. */
export async function decideSuggestion(_prev: TopicState, f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "suggestion", id: Number(str(f, "id")), decision: str(f, "decision"),
    refs: f.has("choose") ? f.getAll("ref").map(String) : undefined, terms: f.has("terms") ? str(f, "terms") : undefined }, () => "Saved.");
}

export async function approveAllTerms(_prev: TopicState, _f: FormData): Promise<TopicState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return send({ action: "approve_terms" }, (r) => `Saved search terms for ${r.approved} topics.`);
}
