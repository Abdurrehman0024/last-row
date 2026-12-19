import { transcribeSample } from "../lib/engine/transcribe";
import { coach } from "../lib/engine";
import { askJson } from "../lib/llm";

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: npm run engine -- samples/2.m4a");
  const result = await coach(await transcribeSample(path), { currentFix: null, timesLanded: 0 }, askJson);
  console.dir(result, { depth: null });
}

main();
