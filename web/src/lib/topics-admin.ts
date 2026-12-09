import "server-only";
import { q, TOWN } from "./db";
import { getTopicScores, type TopicScore } from "./priority";

export type AdminTopic = {
  topic_id: string; title: string; status: "open" | "watching" | "closed"; origin: "discovered" | "admin";
  brief: string | null; search_terms: string[]; exclude_terms: string[]; parent_topic_id: string | null;
  boost: number; boost_reason: string | null; boost_until: string | null; boost_expired: boolean;
  featured: boolean; hidden: boolean; aliases: string[]; has_summary: boolean;
  to_judge: number; swept_at: string | null; dossier_at: string | null;
  score: TopicScore | null;
};

/** Every topic, hidden ones too, with its ranking (when it has one). Ranked topics first, by rank. */
export async function getAdminTopics(): Promise<AdminTopic[]> {
  const [rows, scores] = await Promise.all([
    q<Omit<AdminTopic, "score">>(
      `SELECT t.topic_id, t.title, t.status, t.origin, t.brief, t.search_terms, t.exclude_terms, t.parent_topic_id,
              t.boost, t.boost_reason, to_char(t.boost_until,'YYYY-MM-DD') AS boost_until,
              coalesce(t.boost_until < current_date, false) AS boost_expired, t.featured, t.hidden,
              t.data <> '{}'::jsonb AS has_summary,
              (SELECT count(*)::int FROM topic_candidates k WHERE k.town_slug=t.town_slug AND k.topic_id=t.topic_id AND k.status='pending') AS to_judge,
              to_char(t.swept_at,'YYYY-MM-DD') AS swept_at, to_char(t.dossier_at,'YYYY-MM-DD') AS dossier_at,
              coalesce((SELECT array_agg(a.alias_id ORDER BY a.alias_id) FROM topic_aliases a
                         WHERE a.town_slug=t.town_slug AND a.topic_id=t.topic_id), '{}') AS aliases
         FROM topics t WHERE t.town_slug=$1 ORDER BY t.title`, [TOWN]),
    getTopicScores(),
  ]);
  const byId = new Map(scores.map((s) => [s.topic_id, s]));
  return rows
    .map((r) => ({ ...r, score: byId.get(r.topic_id) ?? null }))
    .sort((a, b) => (a.score?.rank ?? 1e9) - (b.score?.rank ?? 1e9) || a.title.localeCompare(b.title));
}

export type Proposal = {
  id: number; kind: "new_topic" | "merge"; topic_id: string; target_id: string | null; title: string | null;
  payload: {
    mentions?: number; documents?: number; last?: string | null; suggested?: string | null; suggested_score?: number;
    model?: { action: "merge" | "create" | "reject"; into: string | null; title: string | null; brief: string | null; reason: string; by: string };
  };
  proposed_by: string; created_at: string;
};

export async function getProposals(limit = 40): Promise<{ rows: Proposal[]; total: number }> {
  const [rows, [{ n }]] = await Promise.all([
    q<Proposal>(
      `SELECT id::int, kind, topic_id, target_id, title, payload, proposed_by, to_char(created_at,'YYYY-MM-DD') AS created_at
         FROM topic_proposals WHERE town_slug=$1 AND status='pending'
        ORDER BY payload ? 'model' DESC, kind = 'merge' DESC, (payload->>'mentions')::int DESC NULLS LAST, topic_id LIMIT $2`, [TOWN, limit]),
    q<{ n: number }>("SELECT count(*)::int AS n FROM topic_proposals WHERE town_slug=$1 AND status='pending'", [TOWN]),
  ]);
  return { rows, total: n };
}

export async function getEvidenceCounts() {
  const [r] = await q<{ meeting_items: number; cards: number; sweeps: number; admin: number; to_judge: number; passages: number }>(
    `SELECT count(*) FILTER (WHERE source='meeting_item')::int AS meeting_items, count(*) FILTER (WHERE source='card')::int AS cards,
            count(*) FILTER (WHERE source='sweep')::int AS sweeps, count(*) FILTER (WHERE source='admin')::int AS admin,
            (SELECT count(*)::int FROM topic_candidates WHERE town_slug=$1 AND status='pending') AS to_judge,
            (SELECT count(*)::int FROM doc_chunks WHERE town_slug=$1) AS passages
       FROM topic_mentions WHERE town_slug=$1 AND status='accepted'`, [TOWN]);
  return r;
}

export type EnrichRun = { id: number; status: string; started_at: string; finished_at: string | null; steps: string[];
  counts: Record<string, number>; started_by: string | null };

/** The latest enrichment runs (worker/towndigest/enrich.py), newest first. */
export async function getEnrichRuns(limit = 3) {
  return q<EnrichRun>(
    `SELECT id, status, started_at::text, finished_at::text, sources AS steps, counts, options->>'started_by' AS started_by
       FROM runs WHERE town_slug=$1 AND trigger='enrich' ORDER BY started_at DESC LIMIT $2`, [TOWN, limit]);
}
