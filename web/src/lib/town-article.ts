import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";
import { type Election, getElections, type Question } from "./elections";
import { getArticles, type TmArticle, type TmPoint } from "./town-meeting";
import { getTownRecord } from "./town-record";
import type { RecordRow } from "./town-record-shared";
import { type Ask, returns } from "./town-votes";
import asks from "../../content/town-meeting/returns.json";

/**
 * One warrant article with everything the site holds on it (docs/town-article-design.md): the plain-words card
 * (tm_article_cards), the boards, the vote, what was said, earlier and later tries, and the ballot question it led to.
 */
export type PointSrc =
  | { kind: "warrant" | "advisory" | "clerk"; doc_id: number | null; page: number | null }
  | { kind: "debate"; meeting_id: number; time: string | null; speaking_as: TmPoint["speaking_as"]; as_body: string | null }
  | { kind: "meeting"; meeting_id: number; item: number; board: string; date: string };
export type CardPoint = { side: "for" | "against"; point: string; quote: string | null; src: PointSrc };
export type ArticleCard = {
  area_id: string | null; bottom_line: string; what: string; vote_story: string | null; points: CardPoint[]; by: string; written_at: string;
};
export type TownArticle = {
  row: RecordRow; article: TmArticle; card: ArticleCard | null; money: { what: string | null; use: string; source: string; amount: number }[];
  /** The same meeting's articles in warrant order, for previous and next. */
  siblings: RecordRow[];
  /** The same request at other Town Meetings, oldest first, this one included. */
  tries: { ask: string; rows: RecordRow[] } | null;
  ballot: { e: Election; q: Question }[];
  minutes_doc_id: number | null; advisory_doc_ids: number[];
};

export const getTownArticle = cache(async (tmKey: string, num: number): Promise<TownArticle | null> => {
  const all = await getTownRecord();
  const siblings = all.filter((r) => r.tm_key === tmKey).sort((a, b) => a.num - b.num);
  const row = siblings.find((r) => r.num === num);
  if (!row) return null;
  const [articles, cards, money, tm] = await Promise.all([
    getArticles(tmKey),
    q<ArticleCard>(`SELECT area_id, bottom_line, what, vote_story, points, by, to_char(written_at,'YYYY-MM-DD') AS written_at
                      FROM tm_article_cards WHERE town_slug=$1 AND tm_key=$2 AND num=$3`, [TOWN, tmKey, num]),
    q<TownArticle["money"][number]>(`SELECT what, use, source, amount::float8 AS amount FROM tm_money
                      WHERE town_slug=$1 AND tm_key=$2 AND num=$3 ORDER BY line`, [TOWN, tmKey, num]),
    q<{ minutes_doc_id: number | null; advisory_doc_ids: number[] }>(
      `SELECT minutes_doc_id::int, ARRAY(SELECT x::int FROM unnest(advisory_doc_ids) x) AS advisory_doc_ids
         FROM town_meetings WHERE town_slug=$1 AND tm_key=$2`, [TOWN, tmKey]),
  ]);
  const article = articles.find((a) => a.num === num);
  if (!article) return null;
  const mine = (asks as Ask[]).filter((a) => a.refs.includes(`${tmKey}#${num}`));
  const came = returns(all, mine)[0];
  return {
    row, article, card: cards[0] ?? null, money, siblings,
    tries: came ? { ask: came.ask, rows: came.tries } : null,
    ballot: getElections().flatMap((e) => e.questions.filter((x) => x.article && x.article.date === row.meeting_date && x.article.num === num).map((x) => ({ e, q: x }))),
    minutes_doc_id: tm[0]?.minutes_doc_id ?? null, advisory_doc_ids: tm[0]?.advisory_doc_ids ?? [],
  };
});
