import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  CARDS_PATH, TRANSCRIPT_PATH, checkQuote, findNames, loadWaqas, parseCards, participantNames,
} from "../scripts/check-cards";

const md = readFileSync(CARDS_PATH, "utf8");
const { cards, errors } = parseCards(md);

describe("content/cards.md format", () => {
  test("parses with no format errors", () => expect(errors).toEqual([]));
  test("has at least 16 cards, numbered in order", () => {
    expect(cards.length).toBeGreaterThanOrEqual(16);
    cards.forEach((c, i) => expect(c.num).toBe(i + 1));
  });
  test("every card has Time, Idea, 1-4 timestamped examples and Try", () => {
    for (const c of cards) {
      expect(c.time, `card ${c.num}`).toMatch(/^\d\d:\d\d:\d\d-\d\d:\d\d:\d\d$/);
      expect(c.idea.length, `card ${c.num}`).toBeGreaterThan(20);
      expect(c.examples.length, `card ${c.num}`).toBeGreaterThanOrEqual(1);
      expect(c.examples.length, `card ${c.num}`).toBeLessThanOrEqual(4);
      for (const e of c.examples) expect(e.ts).toMatch(/^\d\d:\d\d:\d\d$/);
      expect(c.try.length, `card ${c.num}`).toBeGreaterThan(10);
    }
  });
  test("no email addresses, no Hitler example", () => {
    expect(md).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(md.toLowerCase()).not.toContain("hitler");
  });
  test("Slytherin card says it is for awareness and defence only", () => {
    const c = cards.find((x) => /slytherin/i.test(x.title));
    expect(c?.idea).toMatch(/awareness and defen[cs]e/i);
  });
  test("parser rejects a malformed card", () => {
    const bad = parseCards("# Lecture cards\n\n## 2. Wrong number\nTime: 1:00\nExamples:\n- no quote\n");
    expect(bad.errors.length).toBeGreaterThan(2);
  });
});

describe.skipIf(!existsSync(TRANSCRIPT_PATH))("cards against the private transcript", () => {
  const transcript = existsSync(TRANSCRIPT_PATH) ? readFileSync(TRANSCRIPT_PATH, "utf8") : "";
  const waqas = loadWaqas(transcript);

  test("every example quote is Waqas's words, near its timestamp", () => {
    const failures = cards.flatMap((c) => c.examples
      .map((e) => ({ card: c.num, ts: e.ts, r: checkQuote(e, waqas) }))
      .filter((x) => !x.r.ok)
      .map((x) => `card ${x.card} ${x.ts}: ${x.r.reason}`));
    expect(failures).toEqual([]);
  });

  test("the quote check catches invented quotes and wrong timestamps", () => {
    expect(checkQuote({ quote: "Always speak as fast as you can to sound fluent and smart.", ts: "01:20:31" }, waqas).ok).toBe(false);
    expect(checkQuote({ quote: "Pause is the ultimate champion tonal pattern.", ts: "00:30:05" }, waqas).ok).toBe(false);
    // a documented transcript fix ("different or method" -> "Gryffindor method") still matches
    expect(checkQuote({ quote: "I used the Gryffindor method to make you imagine a future 30 days from now.", ts: "02:52:47" }, waqas).ok).toBe(true);
  });

  test("no participant name appears on any card", () => {
    const names = participantNames(transcript);
    expect(names.length).toBeGreaterThan(10);
    expect(findNames(md, names)).toEqual([]);
    expect(findNames("A note about " + names[0], names).length).toBe(1);
  });
});
