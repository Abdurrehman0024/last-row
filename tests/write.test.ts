import { expect, test } from "vitest";
import { bannedTopic, fallback, MAX_WORDS, userMessage, wordCount, write } from "../lib/engine/write";
import { measure } from "../lib/engine/measure";
import type { AskJson, Check, Checks, Feedback, Transcript } from "../lib/engine/types";

const text = "Here are the two reasons I run. Number one, the day feels easy. Number two, my brain feels sharp.";
let clock = 0;
const words = text.split(" ").map((w) => {
  const word = { text: w, start: clock, end: clock + 0.3 };
  clock += 0.35;
  return word;
});
const t: Transcript = { text, language: "eng", clarity: 0.95, words };
const m = measure(words);
const checks: Checks = { structure: "landed", pauses: "not_yet", variety: "not_yet" };

const good: Feedback = {
  win: 'You said "Here are the two reasons", and I knew where you were going.',
  gap: "Your points ran together, so they had less weight.",
  fix: "On the next topic, after number one, give a brief pause before number two.",
  quotes: ["Here are the two reasons"],
};

// A fake model that returns each reply in turn and records every user message.
const replies = (list: Feedback[], seen: string[] = []): AskJson => async ({ user, schema }) => {
  seen.push(user);
  return schema.parse(list[Math.min(seen.length - 1, list.length - 1)]);
};

test("a good reply passes straight through", async () => {
  const seen: string[] = [];
  expect(await write(t, m, checks, "pauses", replies([good], seen))).toEqual(good);
  expect(seen).toHaveLength(1);
});

test("an over-70-word reply is retried, then replaced by the fallback", async () => {
  const long = { ...good, gap: "Your points ran together. ".repeat(20) };
  expect(wordCount(long)).toBeGreaterThanOrEqual(MAX_WORDS);
  const seen: string[] = [];
  expect(await write(t, m, checks, "pauses", replies([long], seen))).toEqual(fallback("pauses"));
  expect(seen).toHaveLength(2);
});

test.each(["Your accent was clear.", "Lift your energy.", "Cut the um sounds.", "Slow down a little.", "Stretch the key word."])(
  "a reply mentioning a banned topic is retried: %s",
  async (gap) => {
    const seen: string[] = [];
    expect(await write(t, m, checks, "pauses", replies([{ ...good, gap }, good], seen))).toEqual(good);
    expect(seen).toHaveLength(2);
  },
);

test("a fix that redoes this topic is retried", async () => {
  const seen: string[] = [];
  const redo = { ...good, fix: "Redo this one with a pause after number one." };
  expect(await write(t, m, checks, "pauses", replies([redo, good], seen))).toEqual(good);
  expect(seen).toHaveLength(2);
});

test.each<Check | null>(["structure", "pauses", null])("the fallback for FOCUS %s passes the code checks", (focus) => {
  const f = fallback(focus);
  expect(bannedTopic(f)).toBeNull();
  expect(wordCount(f)).toBeLessThan(MAX_WORDS);
  expect(f.fix).toMatch(/^On the next topic/);
});

test.each<Check | null>(["structure", "pauses", null])("the user message for FOCUS %s never mentions vocal variety", (focus) => {
  expect(userMessage(t, m, checks, focus)).not.toMatch(/variety|stretch/i);
});

test("FOCUS structure carries the closed-loop lecture lines", () => {
  const user = userMessage(t, m, { ...checks, structure: "not_yet" }, "structure");
  expect(user).toContain("end that loop by making a call back");
  expect(user).toContain("their mind keeps drifting");
});

test("lecture lines in quotes are dropped, and the student quotes are kept without a retry", async () => {
  const seen: string[] = [];
  const mixed = {
    ...good,
    quotes: [
      "Here are the two reasons",
      "After you say number one, share the point, then give a brief pause before moving to number two.",
      "Is he ending?",
    ],
  };
  const r = await write(t, m, checks, "pauses", replies([mixed], seen));
  expect(seen).toHaveLength(1);
  expect(r.quotes).toEqual(["Here are the two reasons"]);
});

test("a reply whose only quotes are lecture lines is still rejected", async () => {
  const seen: string[] = [];
  const lectureOnly = { ...good, quotes: ["Pause creates importance. Silence forces processing."] };
  expect(await write(t, m, checks, "pauses", replies([lectureOnly], seen))).toEqual(fallback("pauses"));
  expect(seen).toHaveLength(2);
});
