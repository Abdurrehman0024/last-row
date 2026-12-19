import type { Word } from "./types";

export const MIN_PAUSE = 1.0; // seconds
export const STRETCH = 1.6; // times the speaker's own median

export function measure(words: Word[]) {
  const minutes = words.length ? (words.at(-1)!.end - words[0].start) / 60 : 0;

  const pauses = words.slice(1).flatMap((w, i) => {
    const seconds = w.start - words[i].end;
    return seconds >= MIN_PAUSE
      ? [{ after: words[i].text, before: w.text, at: words[i].end, seconds: Number(seconds.toFixed(2)) }]
      : [];
  });

  // Seconds per letter, so long words don't look "stretched" just for being long.
  const pace = words
    .map((w) => ({ text: w.text, letters: w.text.replace(/[^a-z]/gi, "").length, secs: w.end - w.start }))
    .filter((w) => w.letters >= 4)
    .map((w) => ({ text: w.text, rate: w.secs / w.letters }));
  const sorted = pace.map((p) => p.rate).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const stretched = pace.filter((p) => median > 0 && p.rate >= median * STRETCH).map((p) => p.text);

  return { minutes, wordCount: words.length, pauses, stretched };
}
export type Measures = ReturnType<typeof measure>;
