// Step 7: run the full coach on saved transcripts and check the written feedback.
// Usage: npx tsx --env-file=.env.local scripts/write.ts [--runs N]
// Reads the cached samples/<n>.m4a.json only. It never transcribes: a missing cache is an error.
import { existsSync } from "node:fs";
import { transcribeSample } from "../lib/engine/transcribe";
import { coach } from "../lib/engine";
import { askJson, moderate } from "../lib/llm";
import { type Draft, bannedTopic, fixIsForNextTopic, MAX_WORDS, problem, studentQuotes, wordCount } from "../lib/engine/write";
import { quotesAreReal } from "../lib/engine/quotes";
import { quoteParts } from "../lib/ui/plain-text";
import type { AskJson, Check } from "../lib/engine/types";

// Expected fix per sample (tests/samples.test.ts). Sample 5 is information only.
const EXPECTED: Record<string, Check | null | undefined> = { "1": null, "2": "pauses", "3": "structure", "4": null, "5": undefined };
// Sample 3 has no structure, so its win must not claim any.
const STRUCTURE_PRAISE = /structure|loop|point|reason|number|step by step|two things|clear(ly)? (start|open)/i;

async function runSample(id: string): Promise<boolean> {
  const path = `samples/${id}.m4a`;
  if (!existsSync(`${path}.json`)) throw new Error(`No cached transcript for ${path}; this script never transcribes.`);
  const t = await transcribeSample(path); // returns the cache
  // Record every writer reply, so a rejected try is printed with its reason.
  const rejected: string[] = [];
  let move = "none";
  const ask: AskJson = async (args) => {
    const out = await askJson(args);
    if (args.user.startsWith("FOCUS")) {
      const reply = out as Draft;
      move = reply.move;
      const kept = studentQuotes(reply.quotes);
      const why = problem({ ...reply, quotes: kept }, t.text);
      if (args.user.includes("REMINDER: ")) rejected.push(args.user.slice(args.user.lastIndexOf("REMINDER: ")));
      if (why) rejected.push(`${why}: ${JSON.stringify(out)}`);
      else if (kept.length < reply.quotes.length)
        rejected.push(`(accepted; lecture lines dropped from quotes: ${JSON.stringify(reply.quotes.filter((q) => !kept.includes(q)))})`);
    }
    return out;
  };
  // With the real moderation too, so a false flag on a normal speech would show here.
  const r = await coach(t, { currentFix: null, timesLanded: 0 }, ask, { moderate });
  // Samples run at the same time, so each prints its lines in one go.
  const print = (ok: boolean) => (console.log(out.join("\n")), ok);
  const out: string[] = [`\n=== sample ${id} ===`];
  if (r.status !== "done") {
    out.push(`  needs_retake: ${r.reason}`);
    return print(EXPECTED[id] === undefined);
  }
  const f = r.feedback;
  const usedFallback = f.quotes.length === 0; // only the fallback has no quotes
  const n = wordCount(f);
  out.push(`  checks: structure=${r.checks.structure} pauses=${r.checks.pauses} | fix=${r.next.currentFix}`);
  out.push(`  move: ${move}\n  win: ${f.win}\n  gap: ${f.gap}\n  fix: ${f.fix}`);
  out.push(`  quotes: ${JSON.stringify(f.quotes)} | words: ${n} | fallback: ${usedFallback ? "YES" : "no"}`);
  rejected.forEach((x) => out.push(`  rejected try: ${x}`));

  const tests: [string, boolean][] = [
    ["quotes real", usedFallback || quotesAreReal(f.quotes, t.text)],
    ["one fix, next topic", fixIsForNextTopic(f.fix)],
    [`under ${MAX_WORDS} words`, n < MAX_WORDS],
    ["no banned topic", bannedTopic(f) === null],
    ["no fallback", !usedFallback],
    ["win quotes the student", quoteParts(f.win).some((p) => p.quoted && quotesAreReal([p.text], t.text))],
  ];
  if (id === "3") tests.push(["no structure praise", !STRUCTURE_PRAISE.test(f.win)]);
  if (EXPECTED[id] !== undefined) tests.push([`fix is ${EXPECTED[id]}`, r.next.currentFix === EXPECTED[id]]);
  out.push("  " + tests.map(([name, ok]) => `${ok ? "PASS" : "FAIL"} ${name}`).join(" | "));
  if (bannedTopic(f)) out.push(`  banned word: ${bannedTopic(f)}`);
  return print(EXPECTED[id] === undefined || tests.every(([, ok]) => ok));
}

async function main() {
  const args = process.argv.slice(2);
  const runsAt = args.indexOf("--runs");
  const runs = runsAt >= 0 ? Number(args[runsAt + 1]) : 1;
  if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs needs a whole number of 1 or more");

  let allPassed = true;
  for (let run = 1; run <= runs; run++) {
    console.log(`\n##### run ${run} of ${runs}`);
    const results = await Promise.all(["1", "2", "3", "4", "5"].map(runSample));
    const ok = results.every(Boolean);
    allPassed &&= ok;
    console.log(`RUN ${run}: ${ok ? "PASS" : "FAIL"} (samples 1-4 checked, 5 information only)`);
  }
  console.log(`\nALL RUNS: ${allPassed ? "PASS" : "FAIL"}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
