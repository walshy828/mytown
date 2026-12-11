import "server-only";
import { q, TOWN } from "./db";
import type { Cite } from "./curation";

/**
 * Corrections editors made to the AI's reading of a source (worker/towndigest/corrections.py). The corrected text is
 * already in meeting_summaries.summary / document_cards.card; these rows are for the editor's view (who, why, Undo,
 * and corrections that need review after the AI rewrote the source).
 */
export type Correction = {
  id: number; target_kind: "meeting_item" | "document_page"; item_idx: number | null; page: number | null;
  action: "correct" | "remove"; wrong: string | null; right_text: string | null; cite: Cite | null; reason: string;
  status: "live" | "needs_review"; review_note: string | null; author: string; created_at: string;
};

/** What the AI's text carries for each applied correction (editor_corrections on an item or a card). */
export type CorrectionNote = { id: number; action: string; wrong: string; right: string; reason: string; cite: Cite | null; page?: number | null };

const COLS = `id::int, target_kind, item_idx, page, action, wrong, right_text, cite, reason, status, review_note, author,
  to_char(created_at,'YYYY-MM-DD') AS created_at`;

export function getMeetingCorrections(meetingId: number) {
  return q<Correction>(`SELECT ${COLS} FROM source_corrections WHERE town_slug=$1 AND meeting_id=$2 AND revoked_at IS NULL ORDER BY id`,
    [TOWN, meetingId]);
}

export function getDocumentCorrections(documentId: number) {
  return q<Correction>(`SELECT ${COLS} FROM source_corrections WHERE town_slug=$1 AND document_id=$2 AND revoked_at IS NULL ORDER BY page, id`,
    [TOWN, documentId]);
}

/** Corrections that stopped fitting after the AI rewrote their source, for the admin Overview. */
export function getCorrectionsToReview() {
  return q<{ id: number; meeting_id: number | null; document_id: number | null; page: number | null; review_note: string | null }>(
    `SELECT id::int, meeting_id, document_id::int, page, review_note FROM source_corrections
      WHERE town_slug=$1 AND revoked_at IS NULL AND status='needs_review' ORDER BY created_at`, [TOWN]);
}

/** The AI card's text about one page (its part's headline and summary, the sections covering the page), for editors. */
export async function getCardScope(documentId: number, page: number) {
  const rows = await q<{ part: number; page_from: number | null; page_to: number | null; card: CardJson }>(
    `SELECT part, page_from, page_to, card FROM document_cards
      WHERE document_id=$1 AND town_slug=$2 AND coalesce(page_from,1) <= $3 AND $3 <= coalesce(page_to, 1000000) ORDER BY part`,
    [documentId, TOWN, page]);
  return rows.map((r) => ({
    part: r.part, headline: r.card.headline, summary: r.card.summary,
    sections: (r.card.sections ?? []).filter((s) => !s.pages?.length || (s.pages[0] <= page && page <= s.pages[s.pages.length - 1])),
  }));
}

type CardJson = {
  headline: string; summary: string;
  sections?: { name: string; pages?: number[]; summary: string; metrics?: { label: string; value: number; unit: string }[];
    money?: { label?: string; amount_usd?: number }[]; accomplishments?: string[]; challenges?: string[] }[];
};
