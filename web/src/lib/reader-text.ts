/**
 * Page text made readable: PDFs and OCR break lines mid-sentence and pad with runs of spaces. Rejoin a line onto the
 * one before when it carries on the sentence (the next line starts in lower case), drop padding, and keep anything
 * that looks like a table row exactly as printed. The words and figures are unchanged, so highlights still match.
 */
const NUMS = (l: string) => l.match(/\$?\d[\d,]*(\.\d+)?%?/g)?.length ?? 0;
const GAPS = (l: string) => l.trim().match(/ {3,}(?=\S)/g)?.length ?? 0;
/** A table row: several figures, or figures set apart by wide gaps. Justified prose has gaps but few figures. */
const TABULAR = (l: string) => NUMS(l) >= 3 || (GAPS(l) >= 2 && NUMS(l) >= 1) || GAPS(l) >= 3;
const ENDS_SENTENCE = /[.:;!?)\]"”’]$/;
/** Title Case or ALL CAPS: every word of four letters or more starts with a capital. */
const TITLE = (l: string) => (l.match(/[A-Za-z]{4,}/g) ?? []).every((w) => /^[A-Z]/.test(w));
const LIST_ITEM = /^([•●▪◦*–-]|\(?[0-9a-z]{1,2}[.)])\s/;

export function readable(text: string): string {
  const out: string[] = [];
  let blank = 0;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      if (++blank <= 1 && out.length) out.push("");
      continue;
    }
    blank = 0;
    const tab = TABULAR(line);
    const clean = tab ? line : line.trim().replace(/ {2,}/g, " ");
    const i = out.length - 1;
    const prev = i >= 0 ? out[i] : "";
    // Carry on the sentence unless the line before ended one, is a short heading, or this line starts a list item.
    const heading = prev.length < 60 && /^[A-Z]/.test(clean) && TITLE(prev);
    if (prev && !tab && !TABULAR(prev) && !ENDS_SENTENCE.test(prev) && !heading && !LIST_ITEM.test(clean)) {
      out[i] = prev.endsWith("-") ? prev + clean : `${prev} ${clean}`;
    } else out.push(clean);
  }
  return out.join("\n").trim();
}
