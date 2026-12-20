// Step 15: pure rules for the Ask screen. No I/O, safe to import from the browser, the server and tests.
import { z } from "zod";
import type { Mode } from "../assistant/chat";

export const CHAT_DAILY_LIMIT = 10;
export const MAX_QUESTION = 600;
// Messages shown on the Ask screen when it opens.
export const CONVERSATION_LIMIT = 20;

export const MODES = ["summarize", "another_example", "explain_differently", "quiz_me"] as const satisfies readonly Mode[];

/** The four buttons, in the order the screen shows them. */
export const MODE_LABELS: Record<Mode, string> = {
  summarize: "Summarize",
  another_example: "Another example",
  explain_differently: "Explain it differently",
  quiz_me: "Quiz me",
};

export const CHAT_LIMIT_MESSAGE =
  "You've asked 10 questions today, which is the daily limit. Come back tomorrow with more.";

export const CHAT_NO_CONSENT_MESSAGE = "Before you ask, please finish the welcome page.";

/** POST /api/chat body: a question, a button (mode), or both. */
export const ChatRequest = z
  .object({
    question: z.string().trim().max(MAX_QUESTION).optional().default(""),
    mode: z.enum(MODES).nullable().optional().default(null),
  })
  .refine((b) => b.question.length > 0 || b.mode !== null, { message: "empty" });
export type ChatRequest = z.infer<typeof ChatRequest>;

export const HelpfulRequest = z.object({ helpful: z.boolean() });

export type ChatRow = { question: string; answer: string };

/** Saved question/answer rows (any order of created_at, newest first from the database) to engine history, oldest first. */
export function toHistory(rowsNewestFirst: ChatRow[], limit: number): { role: "student" | "coach"; text: string }[] {
  const msgs = [...rowsNewestFirst].reverse().flatMap((r) => [
    { role: "student" as const, text: r.question },
    { role: "coach" as const, text: r.answer },
  ]);
  return msgs.slice(-limit);
}

/** "From the lecture: A and B", or null when there is nothing to name. */
export function sourceLine(titles: string[]): string | null {
  if (!titles.length) return null;
  const list = titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(", ")} and ${titles.at(-1)}`;
  return `From the lecture: ${list}`;
}

export const questionsLeft = (used: number) => Math.max(0, CHAT_DAILY_LIMIT - used);
