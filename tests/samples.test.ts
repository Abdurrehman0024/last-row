import { describe, expect, test } from "vitest";
import { coach } from "../lib/engine";
import { transcribeSample } from "../lib/engine/transcribe";
import { askJson } from "../lib/llm";

const expected = [
  ["samples/1.m4a", null],
  ["samples/2.m4a", "pauses"],
  ["samples/3.m4a", "structure"],
  ["samples/4.m4a", "variety"],
] as const;

// Runs only when the API keys are loaded: npm run test:live
describe.skipIf(!process.env.ELEVENLABS_API_KEY)("real recordings", () => {
  test.each(expected)("%s gets the right fix", async (path, fix) => {
    const r = await coach(await transcribeSample(path), { currentFix: null, timesLanded: 0 }, askJson);
    expect(r.status === "done" && r.next.currentFix).toBe(fix);
  }, 60_000);

  test("samples/5.m4a asks for a new recording", async () => {
    const r = await coach(await transcribeSample("samples/5.m4a"), { currentFix: null, timesLanded: 0 }, askJson);
    expect(r.status).toBe("needs_retake");
  }, 60_000);
});
