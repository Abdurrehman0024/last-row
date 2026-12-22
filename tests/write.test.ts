import { expect, test } from "vitest";
import { bannedTopic, fallback, MAX_WORDS, movesFor, userMessage, winProblem, type Draft, wordCount, write } from "../lib/engine/write";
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
  win: 'You took a clear position in your first sentence: "Here are the two reasons I run".',
  gap: "Your points ran together, so they had less weight.",
  fix: "On the next topic, after number one, give a brief pause before number two.",
  quotes: ["Here are the two reasons"],
};

// A fake model that returns each reply in turn and records every user message.
const replies = (list: (Feedback | Draft)[], seen: string[] = []): AskJson => async ({ user, schema }) => {
  seen.push(user);
  return schema.parse({ move: "position", ...list[Math.min(seen.length - 1, list.length - 1)] });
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

const judgement = { opensLoop: true, numbersPoints: true, closesLoop: false, pauses: [] };
const draft = (move: Draft["move"], win: string): Draft => ({ ...good, win, move });

test("only moves that happened are offered", () => {
  expect(movesFor(m)).toEqual(["position", "concrete_detail", "clear_sentence"]);
  expect(movesFor(m, { judgement })).toEqual(["position", "numbered", "concrete_detail", "clear_sentence"]);
  const paused = { ...m, pauses: [{ after: "run.", before: "Number", at: 1, seconds: 2 }] };
  expect(movesFor(paused, { judgement: { ...judgement, pauses: ["hesitation"] } })).not.toContain("paused");
  expect(movesFor(paused, { judgement: { ...judgement, pauses: ["deliberate"] } })).toContain("paused");
});

test("the win must name a speaking move and show it in the student's words", () => {
  const why = (d: Draft) => winProblem(d, t, m, { judgement });
  expect(why(draft("numbered", 'You numbered your points: "Number one, the day feels easy".'))).toBeNull();
  // The rejected feedback: praise for content, dressed up as an example.
  expect(why(draft("concrete_detail", 'You shared a real example: "the day feels easy".'))).toMatch(/which speaking move/);
  expect(why(draft("concrete_detail", 'You gave a concrete detail: "my brain feels sharp".'))).toMatch(/no name, number or moment/);
  expect(why(draft("numbered", "You numbered your points well."))).toMatch(/exact words/);
  expect(why(draft("closed_loop", 'You closed the loop: "my brain feels sharp".'))).toMatch(/not in MOVES/);
  expect(why(draft("position", 'You took a clear position: "my brain feels sharp".'))).toMatch(/first sentence/);
});

test("sounds the transcriber notes in brackets are not the student's words", async () => {
  const laughed = { ...t, text: t.text.replace("Number one, the", "Number one, [laughs] the") };
  const d = draft("numbered", 'You numbered your points: "Number one, the day feels easy".');
  const r = await write(laughed, m, checks, "pauses", replies([{ ...d, quotes: ["Number one, the day feels easy"] }]), { judgement });
  expect(r.win).toBe(d.win);
});

test("everything landed: the gap is always the one lecture sentence", async () => {
  expect((await write(t, m, checks, null, replies([good]))).gap).toBe("Structure and pauses are becoming automatic with repetition.");
});
