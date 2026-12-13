import "server-only";
import { TOWN } from "@/lib/db";

/**
 * Pictures of document pages for the reader come from the worker (it holds the kept PDFs and OCR page images; the web
 * container has no data volume). worker/towndigest/page_images.reader_page never fetches from the town site.
 */
const WORKER = () => process.env.WORKER_URL ?? "http://localhost:8077";
const headers = () => ({ "x-api-token": process.env.WORKER_API_TOKEN ?? "" });

export type PictureInfo = { all: boolean; pages: number[] };

/** Which pages of a document have a picture. Never throws: no worker means no pictures. */
export async function pictureInfo(doc: number): Promise<PictureInfo> {
  try {
    const r = await fetch(`${WORKER()}/page-image/info?town=${encodeURIComponent(TOWN)}&doc=${doc}`,
      { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (!r.ok) return { all: false, pages: [] };
    const j = (await r.json()) as Partial<PictureInfo>;
    return { all: !!j.all, pages: Array.isArray(j.pages) ? j.pages : [] };
  } catch {
    return { all: false, pages: [] };
  }
}

export const hasPicture = (info: PictureInfo, page: number) => info.all || info.pages.includes(page);

/** One page's JPEG from the worker, or null. */
export async function pictureBytes(doc: number, page: number): Promise<ArrayBuffer | null> {
  try {
    const r = await fetch(`${WORKER()}/page-image?town=${encodeURIComponent(TOWN)}&doc=${doc}&page=${page}`,
      { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(30_000) });
    return r.ok ? await r.arrayBuffer() : null;
  } catch {
    return null;
  }
}
