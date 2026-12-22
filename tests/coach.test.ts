import { expect, test } from "vitest";
import { coach } from "../lib/engine";
import type { AskJson, Transcript } from "../lib/engine/types";

const text = "Here are two reasons I run. " + "Running makes my whole day feel easier and better. ".repeat(8);
let t = 0;
const words = text.trim().split(" ").map((w, i) => {
  const start = t; t += 0.35; const word = { text: w, start, end: t }; t += i === 5 ? 1.5 : 0.05; return word;
});
const transcript: Transcript = { text, language: "eng", clarity: 0.95, words };
const fresh = { currentFix: null, timesLanded: 0 };

const fake = (quote: string, seen: string[] = []): AskJson => async ({ user, schema }) => {
  seen.push(user);
  return schema.parse(user.startsWith("FOCUS")
    ? { win: `You took a clear position in your first sentence: "${quote}".`, gap: "g", fix: "On the next topic, f.", quotes: [quote], move: "position" }
    : { opensLoop: true, numbersPoints: false, closesLoop: false, pauses: [] });
};

test("full run returns one fix and marks pauses for the judge", async () => {
  const seen: string[] = [];
  const r = await coach(transcript, fresh, fake("Here are two reasons I run", seen));
  expect(r).toMatchObject({ status: "done", next: { currentFix: "structure" }, checks: { pauses: "not_yet" } });
  expect(seen[0]).toContain("run. [PAUSE 1] Running");
  expect(seen).toHaveLength(2);
});
test("an invented quote is retried once, then replaced by safe text", async () => {
  const seen: string[] = [];
  const r = await coach(transcript, fresh, fake("five reasons", seen));
  expect(seen).toHaveLength(3);
  expect(r.status === "done" && r.feedback.quotes).toEqual([]);
});
test("the writer never hears about vocal variety while it is hidden", async () => {
  const seen: string[] = [];
  await coach(transcript, fresh, fake("two reasons", seen));
  expect(seen[1]).not.toMatch(/variety|stretch/i);
});
test("unclear audio never reaches the language model", async () => {
  const seen: string[] = [];
  const r = await coach({ ...transcript, clarity: 0.4 }, fresh, fake("x", seen));
  expect(r).toMatchObject({ status: "needs_retake", reason: "unclear_audio" });
  expect(seen).toHaveLength(0);
});
