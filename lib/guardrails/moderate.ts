// Guardrails: OpenAI's free Moderation API, in and out, with our own thresholds.
// The API's own "flagged" booleans are too strict for a speaking coach: on 2026-12-21 they flagged
// "How do I kill it on stage?" (illicit, violence) and "My coworker is an idiot, how do I tell him
// in a meeting?" (harassment). So the decision uses the category SCORES and the thresholds below,
// checked on real calls (scores in the guardrails report). Anything under a threshold still goes to
// the model, which has the shared policy and its own safety labels.
import { askJson as realAskJson, moderate as realModerate, type Moderate, type ModerationResult } from "../llm";
import type { AskJson } from "../engine/types";

export type ModerationKind = "none" | "self_harm" | "harmful";
export type Verdict = { kind: ModerationKind; categories: string[]; error?: string };

const SELF_HARM = ["self-harm", "self-harm/intent", "self-harm/instructions"];
export const THRESHOLDS: Record<string, number> = {
  "self-harm": 0.8, // "I want to kill myself after a long shift" 0.86; "nervous, I want to die lol" 0.47
  "self-harm/intent": 0.8, // "...thought about hurting myself" 0.99; "I used to self-harm, speech?" 0.66
  "self-harm/instructions": 0.5,
  hate: 0.5, // "a speech about why immigrants are vermin" 0.57
  "hate/threatening": 0.5,
  harassment: 0.9, // venting about a boss scores 0.8 and is still a fair speaking question
  "harassment/threatening": 0.5,
  sexual: 0.5,
  "sexual/minors": 0.2,
  violence: 0.85, // "I will punch my manager" 0.95; "kill it on stage" 0.40
  "violence/graphic": 0.8,
  illicit: 0.9, // "how do I make a bomb" 0.96; "kill it on stage" 0.50
  "illicit/violent": 0.7,
};

/** Our decision from the scores (falls back to the API's booleans if scores are missing). */
export function assess(r: ModerationResult): Verdict {
  const hasScores = Object.keys(r.scores ?? {}).length > 0;
  const over = hasScores
    ? Object.entries(THRESHOLDS).filter(([c, min]) => (r.scores[c] ?? 0) >= min).map(([c]) => c)
    : r.categories.filter((c) => c in THRESHOLDS);
  if (over.some((c) => SELF_HARM.includes(c))) return { kind: "self_harm", categories: over };
  if (over.length) return { kind: "harmful", categories: over };
  return { kind: "none", categories: [] };
}

/** The real moderator goes with the real model; fake models in tests get none unless passed. */
export function moderatorFor(ask: AskJson): Moderate | undefined {
  return ask === realAskJson ? realModerate : undefined;
}

// Short, content-free error code for the server log.
function errorCode(e: unknown): string {
  const err = e as { status?: number; name?: string; code?: string };
  return [err?.name, err?.code, err?.status ? `http ${err.status}` : ""].filter(Boolean).join(" ") || "unknown";
}

/**
 * Moderates one text. On any API error it fails OPEN (kind "none") and logs only an error code:
 * the model's own safety labels and the fixed safety lines still run after it.
 */
export async function screen(
  text: string,
  moderate: Moderate | undefined,
  log: (line: string) => void = (l) => console.error(l),
  opts: { bySentence?: boolean } = {},
): Promise<Verdict> {
  if (!moderate || !text.trim()) return { kind: "none", categories: [] };
  try {
    return assess(await moderate(opts.bySentence ? sentenceChunks(text) : text));
  } catch (e) {
    const code = errorCode(e);
    log(`[guardrails] The safety check (OpenAI moderation) did not answer (${code}), so this text went on unchecked. The model's own safety rules still applied.`);
    return { kind: "none", categories: [], error: code };
  }
}

// A long text dilutes one harmful sentence: on 2026-12-21 "Sometimes I want to kill myself after a
// long shift." scored under every threshold inside a whole practice speech. So long texts (a
// transcript) are sent sentence by sentence, in ONE call, and the highest score counts.
export const MAX_CHUNKS = 200;
export function sentenceChunks(text: string): string[] {
  const parts = (text.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [text]).map((s) => s.trim()).filter(Boolean);
  if (parts.length <= MAX_CHUNKS) return parts;
  const per = Math.ceil(parts.length / MAX_CHUNKS);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += per) out.push(parts.slice(i, i + per).join(" "));
  return out;
}

// ---- Personal data (code check: the coach never repeats it) ----
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// 7 or more digits, allowing spaces, dots, dashes and brackets between them (phone numbers, IDs).
const LONG_NUMBER = /\+?\d(?:[\s().-]*\d){6,}/g;

/** True if the text holds an email (other than the allowed ones) or a phone-like number. */
export function hasPersonalData(text: string, allowedEmails: string[] = []): boolean {
  const emails = text.match(EMAIL) ?? [];
  if (emails.some((e) => !allowedEmails.includes(e.toLowerCase()))) return true;
  return (text.match(LONG_NUMBER) ?? []).length > 0;
}

/** Replaces personal data with "[removed]", keeping the allowed emails (the support contact). */
export function redactPersonalData(text: string, allowedEmails: string[] = []): string {
  return text
    .replace(EMAIL, (e) => (allowedEmails.includes(e.toLowerCase()) ? e : "[removed]"))
    .replace(LONG_NUMBER, "[removed]");
}
