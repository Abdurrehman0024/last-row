/** The words the student said, without the sounds the transcriber notes in brackets ("[laughs]"). */
export const spokenText = (s: string) => s.replace(/\[[^\]]*\]\s*/g, "");

const clean = (s: string) =>
  spokenText(s).toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function quotesAreReal(quotes: string[], transcript: string): boolean {
  const spoken = ` ${clean(transcript)} `;
  return quotes.length > 0 && quotes.every((q) => clean(q) !== "" && spoken.includes(` ${clean(q)} `));
}
