// Step 15: server-side chat logic as plain functions over a small store, so the route handlers stay
// thin and tests can use an in-memory store with a fake askJson. Never import this from the browser.
// Logs only ids, statuses and timings: never the question, the answer or a key.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ask, BUTTON_PROMPTS, HISTORY_LIMIT, type Fix } from "../assistant/chat";
import { loadCards, type Card } from "../assistant/cards";
import type { AskJson } from "../engine/types";
import { safeTimeZone, startOfLocalDay } from "../recordings/rules";
import type { Reply } from "../recordings/service";
import { noDashes } from "../ui/plain-text";
import { report as realReport, type Report } from "../log";
import {
  CHAT_DAILY_LIMIT,
  CHAT_LIMIT_MESSAGE,
  CHAT_NO_CONSENT_MESSAGE,
  CONVERSATION_LIMIT,
  ChatRequest,
  HelpfulRequest,
  questionsLeft,
  toHistory,
} from "./rules";

export type ChatStudent = { job: string; current_fix: string | null; time_zone: string | null; consented_at: string | null };
export type SavedMessage = { id: string; question: string; answer: string; helpful: boolean | null; created_at: string };

/** Everything the chat needs from the database. */
export type ChatStore = {
  student(studentId: string): Promise<ChatStudent | null>;
  countSince(studentId: string, since: Date): Promise<number>;
  /** The student's newest messages, newest first. */
  recent(studentId: string, n: number): Promise<SavedMessage[]>;
  save(row: { student_id: string; question: string; answer: string }): Promise<string>;
  owner(messageId: string): Promise<string | null>;
  setHelpful(messageId: string, helpful: boolean): Promise<void>;
};

/** The store over the secret-key client (students may only SELECT chat_messages). */
export function supabaseChatStore(db: SupabaseClient): ChatStore {
  const must = <T>(where: string, r: { data: T; error: { message: string } | null }) => {
    if (r.error) throw new Error(`${where} failed: ${r.error.message}`);
    return r.data;
  };
  return {
    async student(id) {
      const r = await db.from("students").select("job, current_fix, time_zone, consented_at").eq("id", id).maybeSingle();
      return must("student lookup", r) as ChatStudent | null;
    },
    async countSince(id, since) {
      const r = await db
        .from("chat_messages")
        .select("id", { count: "exact", head: true })
        .eq("student_id", id)
        .gte("created_at", since.toISOString());
      must("daily count", r);
      return r.count ?? 0;
    },
    async recent(id, n) {
      const r = await db
        .from("chat_messages")
        .select("id, question, answer, helpful, created_at")
        .eq("student_id", id)
        .order("created_at", { ascending: false })
        .limit(n);
      return (must("history lookup", r) ?? []) as SavedMessage[];
    },
    async save(row) {
      const r = await db.from("chat_messages").insert(row).select("id").single();
      return (must("save message", r) as { id: string }).id;
    },
    async owner(messageId) {
      const r = await db.from("chat_messages").select("student_id").eq("id", messageId).maybeSingle();
      return (must("message lookup", r) as { student_id: string } | null)?.student_id ?? null;
    },
    async setHelpful(messageId, helpful) {
      must("save helpful", await db.from("chat_messages").update({ helpful }).eq("id", messageId));
    },
  };
}

// The engine's fixes are structure and pauses; "variety" (everything landed) has no quiz focus.
const toFix = (f: string | null): Fix => (f === "structure" || f === "pauses" ? f : null);

const used = (store: ChatStore, studentId: string, student: ChatStudent, now: Date) =>
  store.countSince(studentId, startOfLocalDay(now, safeTimeZone(student.time_zone)));

export type ChatDeps = {
  store: ChatStore;
  askJson: AskJson;
  cards?: Card[];
  now?: Date;
  log?: (line: string) => void;
  /** The event log for fallbacks (lib/log.ts). Default: the console and the app_events table. */
  report?: Report;
};

// The fallbacks worth the owner's attention, in plain words. Other guards (small talk, unrelated,
// injection, harmful, self-harm) are the assistant working as designed, so they are not logged.
const FALLBACK_NOTES: Partial<Record<string, string>> = {
  no_answer: "The coach couldn't write a usable answer in two tries, so the student got the fixed \"couldn't answer\" reply.",
  output_flagged: "The safety check flagged the coach's answer, so the student got a fixed safe reply instead.",
};

/** POST /api/chat: consent, the daily limit, history, the engine, save. */
export async function chatTurn(deps: ChatDeps, studentId: string, body: unknown): Promise<Reply> {
  const { store } = deps;
  const now = deps.now ?? new Date();
  const log = deps.log ?? ((line: string) => console.log(line));
  const started = Date.now();

  const parsed = ChatRequest.safeParse(body);
  if (!parsed.success) {
    return { status: 400, body: { error: "bad_request", message: "Type a question of up to 600 characters, or tap a button." } };
  }

  const student = await store.student(studentId);
  if (!student) return { status: 403, body: { error: "no_student" } };
  if (!student.consented_at) return { status: 403, body: { error: "no_consent", message: CHAT_NO_CONSENT_MESSAGE } };

  const count = await used(store, studentId, student, now);
  if (count >= CHAT_DAILY_LIMIT) return { status: 429, body: { error: "daily_limit", message: CHAT_LIMIT_MESSAGE, left: 0 } };

  const cards = deps.cards ?? loadCards();
  const { mode } = parsed.data;
  const rows = await store.recent(studentId, Math.ceil(HISTORY_LIMIT / 2));
  const history = toHistory(rows, HISTORY_LIMIT);
  const notes: string[] = [];
  const result = await ask(
    { question: parsed.data.question, mode, job: student.job ?? "", currentFix: toFix(student.current_fix), history },
    deps.askJson,
    { cards, log: (line) => notes.push(line.replace(/^\[\w+\]\s*/, "")) },
  );

  // A button with no typed words saves its ready-made prompt as the question.
  const question = parsed.data.question || (mode ? BUTTON_PROMPTS[mode] : "");
  const id = await store.save({ student_id: studentId, question, answer: result.text });
  const byNumber = new Map(cards.map((c) => [c.n, c.title]));
  const sources =
    result.covered && result.safety === "none" ? result.cardsUsed.map((n) => byNumber.get(n)).filter((t): t is string => Boolean(t)) : [];
  log(`[chat] message=${id} status=200 in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const fallback = result.guard ? FALLBACK_NOTES[result.guard] : undefined;
  if (fallback) notes.push(fallback);
  const sendReport = deps.report ?? realReport;
  for (const message of notes) await sendReport({ level: "warn", area: "chat", message, studentId, details: { message_id: id } });

  return {
    status: 200,
    body: {
      id,
      question,
      text: noDashes(result.text),
      covered: result.covered,
      safety: result.safety,
      sources,
      left: questionsLeft(count + 1),
    },
  };
}

/** POST /api/chat/[id]/helpful: only on the student's own message; anyone else's looks missing. */
export async function markHelpful(store: ChatStore, studentId: string, messageId: string, body: unknown): Promise<Reply> {
  const parsed = HelpfulRequest.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "bad_request" } };
  if (!/^[0-9a-f-]{36}$/i.test(messageId)) return { status: 404, body: { error: "not_found" } };
  const owner = await store.owner(messageId);
  if (owner !== studentId) return { status: 404, body: { error: "not_found" } };
  await store.setHelpful(messageId, parsed.data.helpful);
  return { status: 200, body: { id: messageId, helpful: parsed.data.helpful } };
}

export type ConversationMessage = { id: string; question: string; answer: string; helpful: boolean | null };

/** What the Ask page opens with: the last messages, oldest first, and questions left today. */
export async function conversation(store: ChatStore, studentId: string, now = new Date()) {
  const student = await store.student(studentId);
  if (!student) return { consented: false, messages: [] as ConversationMessage[], left: 0 };
  const [rows, count] = await Promise.all([store.recent(studentId, CONVERSATION_LIMIT), used(store, studentId, student, now)]);
  const messages = [...rows].reverse().map((r) => ({ id: r.id, question: r.question, answer: noDashes(r.answer), helpful: r.helpful }));
  return { consented: Boolean(student.consented_at), messages, left: questionsLeft(count) };
}

