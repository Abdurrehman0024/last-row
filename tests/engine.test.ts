import { describe, expect, test } from "vitest";
import { measure } from "../lib/engine/measure";
import { needsRetake, nextFix, runChecks } from "../lib/engine/decide";
import { quotesAreReal } from "../lib/engine/quotes";
import type { Checks, Word } from "../lib/engine/types";

// Builds words at a steady pace. "|1.2" adds a pause, "word*3" stretches a word.
function speak(script: string): Word[] {
  let t = 0;
  return script.split(" ").flatMap((token) => {
    if (token.startsWith("|")) { t += Number(token.slice(1)); return []; }
    const [text, stretch = "1"] = token.split("*");
    const start = t;
    t += text.length * 0.07 * Number(stretch);
    const word = { text, start, end: t };
    t += 0.05;
    return [word];
  });
}

test("finds a pause of one second or more, and ignores short gaps", () => {
  const m = measure(speak("Number one |1.2 running |0.4 helps"));
  expect(m.pauses).toHaveLength(1);
  expect(m.pauses[0]).toMatchObject({ after: "one", before: "running" });
});

test("finds stretched words, not just long ones", () => {
  const m = measure(speak("Melbourne really does have some beautiful*2 beaches along that coast"));
  expect(m.stretched).toEqual(["beautiful"]);
});

test("handles silence without crashing", () => {
  const m = measure([]);
  expect(m).toMatchObject({ minutes: 0, wordCount: 0, pauses: [], stretched: [] });
  expect(needsRetake({ text: "", language: "eng", clarity: 0, words: [] }, m)).toBe("too_short");
});

test("a hesitation does not count as a pause", () => {
  const m = { minutes: 1, wordCount: 130, pauses: [], stretched: [] };
  const j = { opensLoop: true, numbersPoints: true, closesLoop: false, pauses: ["hesitation", "hesitation"] as const };
  const c = runChecks({ ...j, pauses: [...j.pauses] }, m);
  expect(c).toEqual({ structure: "almost", pauses: "not_yet", variety: "not_yet" });
});

describe("choosing the fix", () => {
  const all = (r: Partial<Checks>): Checks => ({ structure: "landed", pauses: "landed", variety: "landed", ...r });
  const fresh = { currentFix: null, timesLanded: 0 };
  test("structure comes first", () =>
    expect(nextFix(fresh, all({ structure: "almost", pauses: "not_yet" })).currentFix).toBe("structure"));
  test("no fix when everything landed", () => expect(nextFix(fresh, all({})).currentFix).toBeNull());
  test("stays until it lands twice, then moves on", () => {
    const s1 = nextFix({ currentFix: "structure", timesLanded: 0 }, all({ pauses: "not_yet" }));
    expect(s1).toEqual({ currentFix: "structure", timesLanded: 1 });
    expect(nextFix(s1, all({ pauses: "not_yet" }))).toEqual({ currentFix: "pauses", timesLanded: 0 });
  });
  // Vocal variety is hidden (guide Step 4 fallback): timing alone can't tell emphasis
  // from the natural slowing at the end of a phrase.
  test("vocal variety is never chosen while it is hidden", () => {
    expect(nextFix(fresh, all({ variety: "not_yet" })).currentFix).toBeNull();
    expect(nextFix({ currentFix: "pauses", timesLanded: 1 }, all({ variety: "not_yet" })))
      .toEqual({ currentFix: null, timesLanded: 0 });
  });
  test("an old variety fix is replaced by the first open visible check", () =>
    expect(nextFix({ currentFix: "variety", timesLanded: 1 }, all({ pauses: "almost", variety: "not_yet" })))
      .toEqual({ currentFix: "pauses", timesLanded: 0 }));
});

test("rejects a quote the student never said", () => {
  const said = "I have two reasons. Number one, it's hard.";
  expect(quotesAreReal(["two reasons", "its hard"], said)).toBe(true);
  expect(quotesAreReal(["three reasons"], said)).toBe(false);
  expect(quotesAreReal([], said)).toBe(false);
});
