import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";
import type { PictureKind } from "./picture-kinds";

/** Pictures that stand for a topic (worker/towndigest/topic_pictures.py, docs/topic-pictures-design.md). */
export type TopicPicture = {
  id: number; topic_id: string; topic_title: string; upload_id: number; width: number; height: number; kind: PictureKind;
  caption: string; alt: string; credit: string; is_lead: boolean; status: "proposed" | "approved" | "declined";
  document_id: number | null; page: number | null; doc_title: string | null; proposed_by: string; reviewed_by: string | null; on: string;
  /** The document it was cut from says "all rights reserved" (admin page only). */
  rights?: boolean;
};

const SELECT = `SELECT p.id::int, p.topic_id, t.title AS topic_title, p.upload_id::int, u.width, u.height, p.kind, p.caption, p.alt, p.credit,
       p.is_lead, p.status, p.document_id::int, p.page, d.title AS doc_title, p.proposed_by, p.reviewed_by,
       to_char(coalesce(p.reviewed_at, p.created_at),'YYYY-MM-DD') AS on
  FROM topic_pictures p JOIN topics t USING (town_slug, topic_id) JOIN uploads u ON u.id=p.upload_id LEFT JOIN documents d ON d.id=p.document_id
 WHERE p.town_slug=$1`;

/** A topic's approved pictures, the lead first. With no lead chosen, none stands at the top of the page. */
export const getTopicPictures = cache((topicId: string) =>
  q<TopicPicture>(`${SELECT} AND p.topic_id=$2 AND p.status='approved' ORDER BY p.is_lead DESC, p.position, p.id`, [TOWN, topicId]));

/** The lead picture of every topic that has one, for lists. */
export const getLeadPictures = cache(async () => new Map((await q<TopicPicture>(`${SELECT} AND p.is_lead AND p.status='approved' AND NOT t.hidden`, [TOWN]))
  .map((p) => [p.topic_id, p])));

/** Everything, for the admin page: waiting ones in the order they are reviewed. */
export const getAllPictures = cache(() => q<TopicPicture>(
  `SELECT x.*, EXISTS (SELECT 1 FROM documents d WHERE d.id=x.document_id AND d.body ILIKE '%all rights reserved%') AS rights
     FROM (${SELECT} ORDER BY p.topic_id, p.is_lead DESC, p.position, p.id) x`, [TOWN]));
