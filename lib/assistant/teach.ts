// "What Waqas teaches" on the feedback screen: one or two of his own lines from the lecture
// cards (content/cards.md) for the fix the student just got. The lines are picked here by card
// and opening words, and read from the cards at run time, so the screen never holds a copy.
import type { Card, CardExample } from "./cards";
import type { Check } from "../engine/types";

export type FixKey = "structure" | "pauses" | "none";
export type Teachings = Record<FixKey, CardExample[]>;

// Each set matches the engine's fix line for that focus (lib/engine/write.ts FALLBACK, LECTURE).
const PICKS: Record<FixKey, { card: number; starts: string }[]> = {
  // Fix: open with "I have two opinions ...", number one, number two, a call back (01:34:59, 01:33:51).
  structure: [
    { card: 5, starts: "I have two opinions on this thing" }, // 01:34:59
    { card: 5, starts: "If the listener knows the ending" }, // 01:38:11
  ],
  // Fix: after number one, share the point, then a brief pause (approved demo feedback, 02:59:44).
  pauses: [
    { card: 10, starts: "Pause is the ultimate champion" }, // 01:56:25
    { card: 10, starts: "Whatever feels like a normal pause" }, // 01:59:53
  ],
  // Everything landed. Fix: the harder goal, pause midway through a sentence (01:56:25).
  none: [
    { card: 10, starts: "Just pause midway" }, // 01:56:25
    { card: 10, starts: "Whatever feels like a normal pause" }, // 01:59:53
  ],
};

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

/** The recording's fix (recordings.fix) as a key. Null means everything landed. */
export function fixKey(fix: Check | string | null | undefined): FixKey {
  return fix === "structure" || fix === "pauses" ? fix : "none";
}

/** His lines for one fix, in order. A pick that is missing from the cards is left out. */
export function quotesFor(cards: readonly Card[], key: FixKey): CardExample[] {
  return PICKS[key].flatMap(({ card, starts }) => {
    const hit = cards.find((c) => c.n === card)?.examples.find((e) => norm(e.quote).startsWith(norm(starts)));
    return hit ? [{ quote: hit.quote, time: hit.time }] : [];
  });
}

export function teachings(cards: readonly Card[]): Teachings {
  return { structure: quotesFor(cards, "structure"), pauses: quotesFor(cards, "pauses"), none: quotesFor(cards, "none") };
}
