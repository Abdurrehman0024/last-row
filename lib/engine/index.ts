import type { AskJson, Transcript } from "./types";
import { measure } from "./measure";
import { needsRetake, nextFix, runChecks, type FixState } from "./decide";
import { judge } from "./judge";
import { write } from "./write";

export async function coach(t: Transcript, state: FixState, ask: AskJson) {
  const measures = measure(t.words);
  const reason = needsRetake(t, measures);
  if (reason) return { status: "needs_retake" as const, reason };

  const checks = runChecks(await judge(t, measures, ask), measures);
  const next = nextFix(state, checks);
  const feedback = await write(t, measures, checks, next.currentFix, ask);
  return { status: "done" as const, measures, checks, next, feedback };
}
