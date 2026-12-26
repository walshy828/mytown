"use server";

import { type CurateState, send } from "@/lib/worker";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Approve (with the words as edited) or decline a picture; the same form changes or takes down one on the site. */
export async function decidePicture(_prev: CurateState, f: FormData): Promise<CurateState> {
  const status = s(f, "status");
  return send({ action: "picture_decide", id: Number(s(f, "id")), status, kind: s(f, "kind"), caption: s(f, "caption"), alt: s(f, "alt"),
    credit: s(f, "credit"), lead: f.get("lead") === "on" }, status === "approved" ? "Saved. It is on the topic page." : "Declined. It won't be proposed again.");
}

/** An editor's own picture: a file, or a page of a stored document with its edges trimmed. On the site at once. */
export async function addPicture(_prev: CurateState, f: FormData): Promise<CurateState> {
  const file = f.get("file"), link = s(f, "page_link");
  const words = { topic_id: s(f, "topic_id"), kind: s(f, "kind"), caption: s(f, "caption"), alt: s(f, "alt"), credit: s(f, "credit"), lead: f.get("lead") === "on" };
  const done = "Added. It is on the topic page.";
  if (file instanceof File && file.size > 0) {
    if (link) return { ok: false, message: "Choose a file or a document page, not both." };
    if (file.size > 5 * 1024 * 1024) return { ok: false, message: `The picture is ${(file.size / 1048576).toFixed(1)} MB; the limit is 5 MB.` };
    return send({ action: "picture_add", ...words, upload: { name: file.name, b64: Buffer.from(await file.arrayBuffer()).toString("base64") } }, done);
  }
  const m = /\/documents\/(\d+)\?(?:[^\s#]*&)?page=(\d+)/.exec(link) ?? /^doc\s*(\d+)\s*p\.?\s*(\d+)$/i.exec(link);
  if (!m) return { ok: false, message: "Choose a file, or paste the link of a document page on this site (/documents/12?page=4)." };
  const [left, top, right, bottom] = ["left", "top", "right", "bottom"].map((k) => (Number(s(f, k)) || 0) / 100);
  return send({ action: "picture_add", ...words, doc: Number(m[1]), page: Number(m[2]), box: [left, top, 1 - right, 1 - bottom] }, done);
}
