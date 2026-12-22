import { expect, test } from "vitest";
import { typedMode } from "../lib/assistant/quiz";

test.each([
  ["Summarize", "summarize"],
  ["Can you summarise the closed loop?", "summarize"],
  ["Summarize this for me.", "summarize"],
  ["another example please", "another_example"],
  ["Give me another example of a pause", "another_example"],
  ["Explain it differently", "explain_differently"],
  ["could you explain pauses in a different way?", "explain_differently"],
  ["Quiz me", "quiz_me"],
  ["Can you quiz me on pauses?", "quiz_me"],
])("asking in words works like the button: %s", (q, mode) => {
  expect(typedMode(q)).toBe(mode);
});

test.each([
  "What is the closed loop?",
  "How do I summarize my talk at the end?",
  "Should I give another example in my speech?",
  "Why do people explain things differently?",
  "I have a quiz tomorrow",
])("an ordinary question starts no mode: %s", (q) => {
  expect(typedMode(q)).toBeNull();
});

test("during a quiz an answer that sounds like a request is still an answer", () => {
  expect(typedMode("Summarize your points at the end", true)).toBeNull();
  expect(typedMode("summarize", true)).toBeNull();
  expect(typedMode("give another example of the point", true)).toBeNull();
  expect(typedMode("explain it differently", true)).toBe("explain_differently");
  expect(typedMode("summarize the lecture", true)).toBe("summarize");
});
