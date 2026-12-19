// Step 3: print measure() for each saved transcript, plus near-misses for tuning.
// Usage: npx tsx --env-file=.env.local scripts/measure.ts samples/1.m4a samples/2.m4a ...
// transcribeSample caches to <path>.json, so each file is paid for once.
import { transcribeSample } from "../lib/engine/transcribe";
import { measure, MIN_PAUSE, STRETCH } from "../lib/engine/measure";
import { needsRetake, MIN_CLARITY } from "../lib/engine/decide";

const f2 = (n: number) => n.toFixed(2);

async function report(path: string) {
  const t = await transcribeSample(path);
  const m = measure(t.words);
  const w = t.words;
  const duration = w.length ? w.at(-1)!.end - w[0].start : 0;

  console.log(`\n=== ${path} ===`);
  console.log(`text: ${t.text}`);
  console.log(`duration (first word to last): ${f2(duration)} s  (minutes ${m.minutes.toFixed(3)})`);
  console.log(`language: ${t.language}`);
  console.log(
    `clarity: ${t.clarity.toFixed(4)}  (finite: ${Number.isFinite(t.clarity)}, MIN_CLARITY ${MIN_CLARITY})`,
  );
  console.log(`wordCount: ${m.wordCount}  words/min: ${m.minutes ? (m.wordCount / m.minutes).toFixed(1) : "n/a"}`);
  console.log(`needsRetake: ${needsRetake(t, m)}`);

  console.log(`pauses (>= MIN_PAUSE ${MIN_PAUSE} s): ${m.pauses.length}`);
  for (const p of m.pauses) console.log(`  at ${f2(p.at)} s  ${p.seconds} s  after "${p.after}" before "${p.before}"`);

  const gaps = w.slice(1).map((x, i) => ({ at: w[i].end, secs: x.start - w[i].end, after: w[i].text, before: x.text }));
  const longest = gaps.reduce((a, b) => (b.secs > a.secs ? b : a), { at: 0, secs: 0, after: "", before: "" });
  console.log(`longest gap: ${f2(longest.secs)} s at ${f2(longest.at)} s ("${longest.after}" | "${longest.before}")`);
  console.log(`all gaps >= 0.5 s:`);
  for (const g of gaps.filter((g) => g.secs >= 0.5))
    console.log(`  at ${f2(g.at).padStart(6)}  ${f2(g.secs)} s  "${g.after}" | "${g.before}"`);

  console.log(`stretched (>= ${STRETCH}x median): ${m.stretched.length} ${JSON.stringify(m.stretched)}`);

  // Same per-letter pace definition as measure.ts, recomputed only to show near-misses.
  const pace = w
    .map((x) => ({ text: x.text, start: x.start, letters: x.text.replace(/[^a-z]/gi, "").length, secs: x.end - x.start }))
    .filter((x) => x.letters >= 4)
    .map((x) => ({ ...x, rate: x.secs / x.letters }));
  const sorted = pace.map((p) => p.rate).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  console.log(`per-letter pace median: ${median.toFixed(4)} s/letter (over ${pace.length} words of 4+ letters)`);
  console.log(`top 8 by pace ratio:`);
  for (const p of [...pace].sort((a, b) => b.rate - a.rate).slice(0, 8))
    console.log(`  ${(p.rate / median).toFixed(2)}x  "${p.text}" at ${f2(p.start)} s  (${f2(p.secs)} s / ${p.letters} letters)`);

  // Spread-out words for checking times by ear.
  // Spread across the file; skip ahead to a word of 5+ letters so it is easy to hear.
  const picks = [0.1, 0.5, 0.85]
    .map((q) => w.slice(Math.floor(q * (w.length - 1))).find((x) => x.text.replace(/[^a-z]/gi, "").length >= 5))
    .filter((x) => x !== undefined);
  console.log(`listen-check words: ${picks.map((x) => `"${x.text}" @ ${f2(x.start)} s`).join(", ")}`);
}

async function main() {
  const paths = process.argv.slice(2);
  if (!paths.length) throw new Error("Usage: npx tsx --env-file=.env.local scripts/measure.ts samples/1.m4a ...");
  for (const p of paths) await report(p);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
