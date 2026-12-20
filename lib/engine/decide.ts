import type { Check, Checks, Judgement, Result, Transcript } from "./types";
import type { Measures } from "./measure";

export const MIN_CLARITY = 0.75; // starting guess, tune with sample 5
// Vocal variety is hidden (guide Step 4 fallback, chosen 2026-12-20). On real recordings,
// timing alone could not tell a stretched key word from the natural slowing at the end of
// a phrase. It is still measured, but never chosen as the fix or shown to the writer.
export const ORDER: Check[] = ["structure", "pauses"];

export function needsRetake(t: Transcript, m: Measures): string | null {
  if (m.minutes * 60 < 20) return "too_short";
  if (!["en", "eng"].includes(t.language)) return "not_english";
  if (m.wordCount / m.minutes < 40) return "too_little_speech";
  if (t.clarity < MIN_CLARITY) return "unclear_audio";
  return null;
}

const perMinute = (count: number, minutes: number): Result => {
  const rate = count / Math.max(minutes, 1);
  return rate >= 2 ? "landed" : count >= 1 ? "almost" : "not_yet";
};

export function runChecks(j: Judgement, m: Measures): Checks {
  const parts = [j.opensLoop, j.numbersPoints, j.closesLoop].filter(Boolean).length;
  const deliberate = j.pauses.filter((p) => p === "deliberate").length;
  return {
    structure: parts === 3 ? "landed" : parts === 2 ? "almost" : "not_yet",
    pauses: perMinute(deliberate, m.minutes),
    variety: perMinute(m.stretched.length, m.minutes),
  };
}

export type FixState = { currentFix: Check | null; timesLanded: number };

// A fix stays until it lands in two recordings. Then the next one starts.
export function nextFix(state: FixState, checks: Checks): FixState {
  const firstOpen = (skip?: Check) =>
    ORDER.find((c) => c !== skip && checks[c] !== "landed") ?? null;

  if (!state.currentFix || !ORDER.includes(state.currentFix)) return { currentFix: firstOpen(), timesLanded: 0 };
  if (checks[state.currentFix] !== "landed") return state;
  if (state.timesLanded + 1 < 2) return { ...state, timesLanded: state.timesLanded + 1 };
  return { currentFix: firstOpen(state.currentFix), timesLanded: 0 };
}
