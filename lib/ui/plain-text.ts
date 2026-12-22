// Display-time text helpers for words the language model wrote (feedback today, chat later).
// The engine's text is stored as written; these only change how it is shown.

/**
 * Spaced or doubled dots become one proper ellipsis: "Number one .. Number two ." reads
 * "Number one… Number two…". A normal full stop is left alone.
 */
export function tidyDots(text: string): string {
  return text
    .replace(/\s*\.(?:[^\S\n]*\.)+/g, "…") // "..", "...", ". . .", " ..."
    .replace(/[^\S\n]+\.(?=\s|$)/g, "…") // a full stop with a space before it
    .replace(/\s+…/g, "…")
    .replace(/…(?=[\p{L}\p{N}])/gu, "… ");
}

/**
 * Last Row shows no long dashes. Turns em and en dashes into plain punctuation:
 *  - between digits ("1–3") becomes " to "
 *  - before a new sentence ("well — Next") becomes ". "
 *  - anywhere else becomes ", "
 */
export function noDashes(text: string): string {
  return tidyDots(text)
    .trim()
    .replace(/^[—–]+\s*|\s*[—–]+$/g, "")
    .replace(/(\d)\s*[–—]\s*(\d)/g, "$1 to $2")
    // A capital after the dash starts a new sentence, except "I" ("pause — I noticed" stays one sentence).
    .replace(/\s*[—–]\s*(?=[A-Z])(?!I\b)/g, ". ")
    .replace(/\s*[—–]+\s*/g, ", ")
    .replace(/^,\s*/, "")
    .replace(/,\s*$/, "")
    .replace(/,\s*([.,!?;:])/g, "$1")
    .replace(/\.\s*\./g, ".")
    .replace(/ {2,}/g, " ")
    .trim();
}

export type TextPart = { text: string; quoted: boolean };

/** Splits out "double-quoted" words (straight or curly) so the student's own words can be set apart. */
export function quoteParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const re = /["“]([^"“”]+)["”]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), quoted: false });
    parts.push({ text: m[1], quoted: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), quoted: false });
  return parts;
}
