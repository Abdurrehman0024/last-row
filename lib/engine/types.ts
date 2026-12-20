import { z } from "zod";

export type Word = { text: string; start: number; end: number };
export type Transcript = {
  text: string;
  language: string;
  clarity: number; // 0 to 1, how sure Scribe is about the words
  words: Word[];
};

export type Check = "structure" | "pauses" | "variety";
export type Result = "landed" | "almost" | "not_yet";
export type Checks = Record<Check, Result>;

export const Judgement = z.object({
  opensLoop: z.boolean(),
  numbersPoints: z.boolean(),
  closesLoop: z.boolean(),
  pauses: z.array(z.enum(["deliberate", "hesitation"])),
});
export type Judgement = z.infer<typeof Judgement>;

export const Feedback = z.object({
  win: z.string(),
  gap: z.string(),
  fix: z.string(),
  quotes: z.array(z.string()).min(1),
});
export type Feedback = z.infer<typeof Feedback>;

// The only place that knows which language model is used.
export type AskJson = <T>(args: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  /** Guardrail: hard cap on the reply's tokens (max_output_tokens). Optional. */
  maxOutputTokens?: number;
}) => Promise<T>;
