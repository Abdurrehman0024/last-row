// Step 15 (app): the chat API's logic, offline, with an in-memory store and a fake askJson.
import { describe, expect, test } from "vitest";
import { BUTTON_PROMPTS, HISTORY_LIMIT, type Reply } from "../lib/assistant/chat";
import type { Card } from "../lib/assistant/cards";
import type { AskJson } from "../lib/engine/types";
import { CHAT_DAILY_LIMIT, ChatRequest, sourceLine, toHistory } from "../lib/chat/rules";
import { chatTurn, conversation, markHelpful, type ChatStore, type ChatStudent, type SavedMessage } from "../lib/chat/service";

const CARDS: Card[] = [
  { n: 5, title: "Structure and the closed loop", time: "", idea: "Open a loop and close it.", examples: [], try: "" },
  { n: 10, title: "Tone 5: pause", time: "", idea: "Pause.", examples: [], try: "" },
];

type Row = SavedMessage & { student_id: string };

function memoryStore(student: Partial<ChatStudent> | null, rows: Row[] = []) {
  const s: ChatStudent | null = student
    ? { job: "nurse", current_fix: "pauses", time_zone: "Asia/Karachi", consented_at: "2026-12-01T00:00:00Z", ...student }
    : null;
  let next = 1;
  const store: ChatStore = {
    student: async () => s,
    countSince: async (id, since) => rows.filter((r) => r.student_id === id && new Date(r.created_at) >= since).length,
    recent: async (id, n) =>
      rows
        .filter((r) => r.student_id === id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, n),
    save: async (row) => {
      const id = `00000000-0000-0000-0000-${String(next++).padStart(12, "0")}`;
      rows.push({ ...row, id, helpful: null, created_at: new Date().toISOString() });
      return id;
    },
    owner: async (id) => rows.find((r) => r.id === id)?.student_id ?? null,
    setHelpful: async (id, helpful) => {
      rows.find((r) => r.id === id)!.helpful = helpful;
    },
  };
  return { store, rows };
}

const reply = (over: Partial<Reply> = {}): Reply => ({
  answer: "The closed loop: you say how many points, cover them, then close it.",
  covered: true,
  cardsUsed: [5],
  safety: "none",
  manipulation: false,
  aboutInstructions: false,
  ...over,
});

/** A fake model that records what it was asked. */
function fakeAsk(r: Reply = reply()) {
  const calls: string[] = [];
  const askJson = (async ({ user }: { user: string }) => {
    calls.push(user);
    return r;
  }) as unknown as AskJson;
  return { askJson, calls };
}

const row = (i: number, created_at: string, student_id = "s1"): Row => ({
  id: `id-${i}`,
  student_id,
  question: `q${i}`,
  answer: `a${i}`,
  helpful: null,
  created_at,
});

describe("daily limit: 10 questions per student per local day", () => {
  // 2026-12-21 10:00 UTC is 15:00 in Karachi (UTC+5): the local day started at 2026-12-20 19:00 UTC.
  const now = new Date("2026-12-21T10:00:00Z");
  const today = (i: number) => row(i, new Date(Date.parse("2026-12-20T19:00:00Z") + i * 60_000).toISOString());

  test("the 10th question is answered, the 11th gets 429 without a model call or a new row", async () => {
    const { store, rows } = memoryStore({}, Array.from({ length: 9 }, (_, i) => today(i)));
    const { askJson, calls } = fakeAsk();
    const tenth = await chatTurn({ store, askJson, cards: CARDS, now, log: () => {} }, "s1", { question: "What is the closed loop?" });
    expect(tenth.status).toBe(200);
    expect(tenth.body.left).toBe(0);
    const eleventh = await chatTurn({ store, askJson, cards: CARDS, now, log: () => {} }, "s1", { question: "And again?" });
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error).toBe("daily_limit");
    expect(calls).toHaveLength(1);
    expect(rows).toHaveLength(CHAT_DAILY_LIMIT);
  });

  test("questions from before local midnight don't count, in the student's own time zone", async () => {
    // 10 questions from 18:30 UTC on the 20th: 23:30 on the 20th in Karachi (yesterday), 03:30 on the 21st in Tokyo (today).
    const late = Array.from({ length: 10 }, (_, i) => row(i, `2026-12-20T18:${String(30 + i).padStart(2, "0")}:00Z`));
    const karachi = memoryStore({ time_zone: "Asia/Karachi" }, [...late]);
    const r1 = await chatTurn({ store: karachi.store, askJson: fakeAsk().askJson, cards: CARDS, now, log: () => {} }, "s1", { question: "hi" });
    expect(r1.status).toBe(200); // all 10 were yesterday in Karachi
    const tokyo = memoryStore({ time_zone: "Asia/Tokyo" }, [...late]);
    const r2 = await chatTurn({ store: tokyo.store, askJson: fakeAsk().askJson, cards: CARDS, now, log: () => {} }, "s1", { question: "hi" });
    expect(r2.status).toBe(429);
  });

  test("other students' questions don't count", async () => {
    const { store } = memoryStore({}, Array.from({ length: 10 }, (_, i) => ({ ...today(i), student_id: "s2" })));
    const r = await chatTurn({ store, askJson: fakeAsk().askJson, cards: CARDS, now, log: () => {} }, "s1", { question: "hi" });
    expect(r.status).toBe(200);
    expect(r.body.left).toBe(9);
  });
});

describe("consent and input", () => {
  test("no consent: 403 no_consent, no model call", async () => {
    const { store, rows } = memoryStore({ consented_at: null });
    const { askJson, calls } = fakeAsk();
    const r = await chatTurn({ store, askJson, cards: CARDS, log: () => {} }, "s1", { question: "hi" });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe("no_consent");
    expect(calls).toHaveLength(0);
    expect(rows).toHaveLength(0);
  });

  test("validation: empty, too long, unknown mode are refused", () => {
    expect(ChatRequest.safeParse({ question: "   " }).success).toBe(false);
    expect(ChatRequest.safeParse({ question: "x".repeat(601) }).success).toBe(false);
    expect(ChatRequest.safeParse({ question: "x".repeat(600) }).success).toBe(true);
    expect(ChatRequest.safeParse({ mode: "write_my_speech" }).success).toBe(false);
    expect(ChatRequest.safeParse({ mode: "quiz_me" }).success).toBe(true);
  });

  test("a bad body gets 400 and no model call", async () => {
    const { store } = memoryStore({});
    const { askJson, calls } = fakeAsk();
    const r = await chatTurn({ store, askJson, cards: CARDS, log: () => {} }, "s1", { question: "" });
    expect(r.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  test("a button with an empty question uses the engine's button prompt, and saves it as the question", async () => {
    const { store, rows } = memoryStore({});
    const { askJson, calls } = fakeAsk(reply({ answer: "What do you say before your points?", cardsUsed: [5] }));
    const r = await chatTurn({ store, askJson, cards: CARDS, log: () => {} }, "s1", { question: "", mode: "quiz_me" });
    expect(r.status).toBe(200);
    expect(calls[0]).toContain(`<question>${BUTTON_PROMPTS.quiz_me}</question>`);
    expect(calls[0]).toContain("MODE: quiz_me");
    expect(rows[0].question).toBe(BUTTON_PROMPTS.quiz_me);
    expect(r.body.question).toBe(BUTTON_PROMPTS.quiz_me);
  });
});

describe("history", () => {
  test("the last 6 messages (3 question/answer pairs), oldest first", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => row(i, `2026-12-01T10:0${i}:00Z`));
    const { store } = memoryStore({}, rows);
    const { askJson, calls } = fakeAsk();
    await chatTurn({ store, askJson, cards: CARDS, log: () => {} }, "s1", { question: "next" });
    const history = calls[0].match(/<history>\n([\s\S]*?)\n<\/history>/)![1].split("\n");
    expect(history).toEqual(["student: q2", "coach: a2", "student: q3", "coach: a3", "student: q4", "coach: a4"]);
  });

  test("toHistory trims to the limit and orders oldest to newest", () => {
    const newestFirst = [4, 3, 2, 1].map((i) => ({ question: `q${i}`, answer: `a${i}` }));
    const h = toHistory(newestFirst, HISTORY_LIMIT);
    expect(h).toHaveLength(6);
    expect(h[0]).toEqual({ role: "student", text: "q2" });
    expect(h.at(-1)).toEqual({ role: "coach", text: "a4" });
  });
});

describe("what the student sees", () => {
  test("the answer goes through noDashes, and sources name the lecture cards used", async () => {
    const { store, rows } = memoryStore({});
    const { askJson } = fakeAsk(reply({ answer: "Say how many points — then close the loop.", cardsUsed: [5, 10] }));
    const r = await chatTurn({ store, askJson, cards: CARDS, log: () => {} }, "s1", { question: "What is the closed loop?" });
    expect(r.body.text).toBe("Say how many points, then close the loop.");
    expect(String(r.body.text)).not.toMatch(/[—–]/);
    expect(r.body.sources).toEqual(["Structure and the closed loop", "Tone 5: pause"]);
    expect(r.body.covered).toBe(true);
    // Stored as written; shown without dashes.
    expect(rows[0].answer).toContain("—");
    const conv = await conversation(store, "s1");
    expect(conv.messages[0].answer).not.toMatch(/[—–]/);
    expect(sourceLine(r.body.sources as string[])).toBe("From the lecture: Structure and the closed loop and Tone 5: pause");
  });

  test("not covered: the engine's prefix, no sources", async () => {
    const { store } = memoryStore({});
    const { askJson } = fakeAsk(reply({ answer: "Thank the hosts and keep it short.", covered: false, cardsUsed: [] }));
    const r = await chatTurn({ store, askJson, cards: CARDS, log: () => {} }, "s1", { question: "Wedding speech?" });
    expect(String(r.body.text).startsWith("Waqas didn't cover this in the lecture.")).toBe(true);
    expect(r.body.sources).toEqual([]);
  });

  test("the log line carries only the id, the status and a time", async () => {
    const lines: string[] = [];
    const { store } = memoryStore({});
    await chatTurn({ store, askJson: fakeAsk().askJson, cards: CARDS, log: (l) => lines.push(l) }, "s1", { question: "secret words" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[chat\] message=\S+ status=200 in \d+\.\d s$/);
  });
});

describe("helpful: only on the student's own message", () => {
  const id = "11111111-1111-1111-1111-111111111111";
  test("own message: saved", async () => {
    const { store, rows } = memoryStore({}, [{ ...row(1, "2026-12-01T00:00:00Z"), id }]);
    const r = await markHelpful(store, "s1", id, { helpful: true });
    expect(r.status).toBe(200);
    expect(rows[0].helpful).toBe(true);
    await markHelpful(store, "s1", id, { helpful: false });
    expect(rows[0].helpful).toBe(false);
  });
  test("another student's message, a missing one and a bad id all look missing", async () => {
    const { store, rows } = memoryStore({}, [{ ...row(1, "2026-12-01T00:00:00Z", "s2"), id }]);
    expect((await markHelpful(store, "s1", id, { helpful: true })).status).toBe(404);
    expect((await markHelpful(store, "s1", "22222222-2222-2222-2222-222222222222", { helpful: true })).status).toBe(404);
    expect((await markHelpful(store, "s1", "not-an-id", { helpful: true })).status).toBe(404);
    expect(rows[0].helpful).toBeNull();
  });
  test("a body without a boolean is refused", async () => {
    const { store } = memoryStore({}, [{ ...row(1, "2026-12-01T00:00:00Z"), id }]);
    expect((await markHelpful(store, "s1", id, { helpful: "yes" })).status).toBe(400);
  });
});
