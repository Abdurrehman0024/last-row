// An in-memory chat database for one student, so scripts and tests run the real chatTurn()
// (history, quiz state, the daily limit) without Supabase.
import type { ChatStore, ChatStudent, SavedMessage } from "../lib/chat/service";
import type { QuizState } from "../lib/assistant/quiz";

export type MemoryRow = SavedMessage & { student_id: string; counted?: boolean };

export function memoryChatStore(student: Partial<ChatStudent> | null, rows: MemoryRow[] = []) {
  const s: ChatStudent | null = student
    ? { job: "nurse", current_fix: "pauses", time_zone: "Asia/Karachi", consented_at: "2026-12-01T00:00:00Z", ...student }
    : null;
  let next = 1;
  const quizzes = new Map<string, QuizState & { updated_at: string }>();
  const store: ChatStore = {
    student: async () => s,
    countSince: async (id, since) => rows.filter((r) => r.student_id === id && r.counted !== false && new Date(r.created_at) >= since).length,
    // Newest first. Rows saved in the same millisecond keep their order.
    recent: async (id, n) =>
      rows
        .filter((r) => r.student_id === id)
        .map((r, i) => ({ r, i }))
        .sort((a, b) => b.r.created_at.localeCompare(a.r.created_at) || b.i - a.i)
        .slice(0, n)
        .map(({ r }) => r),
    save: async (row) => {
      const id = `00000000-0000-0000-0000-${String(next++).padStart(12, "0")}`;
      rows.push({ ...row, id, helpful: null, created_at: new Date().toISOString() });
      return id;
    },
    quiz: async (id) => quizzes.get(id) ?? null,
    saveQuiz: async (id, quiz, now) => void quizzes.set(id, { ...quiz, updated_at: now.toISOString() }),
    owner: async (id) => rows.find((r) => r.id === id)?.student_id ?? null,
    setHelpful: async (id, helpful) => {
      rows.find((r) => r.id === id)!.helpful = helpful;
    },
  };
  return { store, rows, quizzes };
}
