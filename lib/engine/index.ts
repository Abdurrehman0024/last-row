import type { AskJson, Checks, Feedback, Transcript } from "./types";
import { measure, type Measures } from "./measure";
import { needsRetake, nextFix, runChecks, type FixState } from "./decide";
import { judge } from "./judge";
import { fallback, feedbackText, write } from "./write";
import type { Moderate } from "../llm";
import { moderatorFor, screen } from "../guardrails/moderate";
import { EMERGENCY_LINE, loadSupportEmail, supportLine } from "../assistant/chat";

export type CoachOptions = {
  /** Moderation. Default: the real OpenAI check with the real model, none with a fake one. null = off. */
  moderate?: Moderate | null;
  supportEmail?: string | null;
  /** Server log for content-free guardrail notes. */
  log?: (line: string) => void;
};

export type CoachResult =
  | { status: "needs_retake"; reason: string }
  | {
      status: "done";
      measures: Measures;
      checks: Checks;
      next: FixState;
      feedback: Feedback;
      /** Guardrails: the emergency and support lines, set only when the speech mentions self-harm. */
      support?: string;
    };

// Guardrails (engine safety rules, not lecture content): a speech that mentions self-harm gets
// no speaking notes on that content, only a kind fixed reply with the support contact. The
// support line is also inside `fix`, so screens that show only the feedback still show it.
export function selfHarmFeedback(email: string | null): Feedback {
  return {
    win: "Thank you for trusting me with something this personal.",
    gap: "What you shared matters more than any speaking note, so there is none this time.",
    fix: `On the next topic, keep going with your reps. ${EMERGENCY_LINE} ${supportLine(email)}`,
    quotes: [],
  };
}

export async function coach(t: Transcript, state: FixState, ask: AskJson, opts: CoachOptions = {}): Promise<CoachResult> {
  const measures = measure(t.words);
  const reason = needsRetake(t, measures);
  if (reason) return { status: "needs_retake" as const, reason };

  const moderate = opts.moderate === undefined ? moderatorFor(ask) : (opts.moderate ?? undefined);
  const log = opts.log ?? ((line: string) => console.error(line));
  // Guardrails: moderate the transcript once. A serious topic is fine; only harmful content is handled.
  const verdict = await screen(t.text, moderate, log, { bySentence: true });

  // The judge returns only booleans and pause labels, so it runs on every usable speech.
  const judgement = await judge(t, measures, ask);
  const checks = runChecks(judgement, measures);
  const next = nextFix(state, checks);

  if (verdict.kind === "self_harm") {
    const email = opts.supportEmail === undefined ? loadSupportEmail() : opts.supportEmail;
    return { status: "done" as const, measures, checks, next, feedback: selfHarmFeedback(email), support: `${EMERGENCY_LINE} ${supportLine(email)}` };
  }

  // The log lines below are plain words for the owner's event log, never the speech or feedback text.
  let feedback = await write(t, measures, checks, next.currentFix, ask, {
    judgement,
    safeQuotes: verdict.kind === "harmful",
    onGiveUp: (reasons) =>
      log(`[feedback] The feedback writer missed the rules on both tries (${reasons.join("; ")}), so the student got the fixed feedback in Waqas's words.`),
  });
  // Guardrails: moderate the written feedback; anything flagged becomes the lecture fallback.
  if (feedback.quotes.length) {
    const out = await screen(`${feedbackText(feedback)} ${feedback.quotes.join(" ")}`, moderate, log);
    if (out.kind !== "none") {
      feedback = fallback(next.currentFix);
      log(`[feedback] The safety check flagged the written feedback (${out.categories.join(", ")}), so the student got the fixed feedback in Waqas's words.`);
    }
  }
  return { status: "done" as const, measures, checks, next, feedback };
}
