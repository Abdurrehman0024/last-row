// The quiz remembers its own question between messages. Offline: the real chatTurn() with an
// in-memory store and a fake model that writes questions and returns the grade a test asks for.
import { describe, expect, test } from "vitest";
import { loadCards } from "../lib/assistant/cards";
import { questionProblem, QUIZ_LENGTH, typedMode } from "../lib/assistant/quiz";
import type { AskJson } from "../lib/engine/types";
import { chatTurn } from "../lib/chat/service";
import { memoryChatStore } from "../scripts/memory-chat-store";

const cards = loadCards();
const POINTS = ["say how many points", "close the loop"];
type Grade = { verdict: string; quote?: string; missing?: string; explanation?: string; safety?: string };

function quizChat(rows: Parameters<typeof memoryChatStore>[1] = []) {
  const db = memoryChatStore({ current_fix: "structure" }, rows);
  const calls: string[] = [];
  let grade: Grade = { verdict: "wrong" };
  let n = 0;
  const askJson = (async ({ user, schema }: Parameters<AskJson>[0]) => {
    calls.push(user);
    if (user.startsWith("MODE: quiz question")) {
      // Points copied from whichever card the code picked.
      const idea = user.match(/Idea: (.*)/)![1].split(" ");
      return schema.parse({ question: `What does Waqas teach here, version ${++n}?`, expectedPoints: user.includes("CARD 5:") ? POINTS : [idea.slice(0, 6).join(" "), idea.slice(6, 12).join(" ")] });
    }
    return schema.parse({ quote: "", missing: "", explanation: "", safety: "none", ...grade });
  }) as unknown as AskJson;
  const say = async (question: string, g?: Grade, mode: string | null = null) => {
    if (g) grade = g;
    const r = await chatTurn({ store: db.store, askJson, cards, log: () => {}, report: async () => {} }, "s1", { question, mode });
    return { text: String(r.body.text), body: r.body, state: db.quizzes.get("s1")! };
  };
  return { ...db, calls, say, start: () => say("", undefined, "quiz_me") };
}

const right = (quote: string): Grade => ({ verdict: "correct", quote, explanation: "The listener stays till the end." });

describe("quiz memory", () => {
  test("Quiz me asks one question about the student's fix and remembers it", async () => {
    const q = quizChat();
    const { text, state } = await q.start();
    expect(text).toBe("Question 1 of 5: What does Waqas teach here, version 1?");
    expect(state).toMatchObject({ quiz_active: true, card_id: 5, expected_points: POINTS, questions_asked: 1, correct_count: 0 });
  });

  test("a wrong answer: the right answer, the lecture time, the next question", async () => {
    const q = quizChat();
    await q.start();
    const { text, state } = await q.say("speak louder", { verdict: "wrong", explanation: "Say how many points you have" });
    expect(text).toBe("Not quite, but good try. The answer: Say how many points you have. Waqas covers it at 01:29:22 in the lecture.\n\nQuestion 2 of 5: What does Waqas teach here, version 2?");
    expect(state).toMatchObject({ questions_asked: 2, correct_count: 0 });
    expect(state.card_id).not.toBe(5);
  });

  test.each(["hi", "ok", "how are you"])("%s repeats the question with no model call and no answer", async (said) => {
    const q = quizChat();
    const before = (await q.start()).state;
    const { text, state } = await q.say(said);
    expect(q.calls).toHaveLength(1);
    expect(text).toContain(before.current_question);
    for (const p of POINTS) expect(text).not.toContain(p);
    expect(state).toMatchObject({ questions_asked: 1, current_question: before.current_question });
  });

  test("called Waqas during a quiz: says who it is, then repeats the question", async () => {
    const q = quizChat();
    await q.start();
    const { text } = await q.say("hello waqas");
    expect(text).toMatch(/^I'm the Last Row coach\. I teach Waqas's method, but I'm not Waqas\. .*question again/);
  });

  test("two right answers, then end the quiz: 2 of 2 (the open question doesn't count)", async () => {
    const q = quizChat();
    await q.start();
    const first = await q.say("you say how many points first", right("say how many points"));
    expect(first.text).toMatch(/^That's right\. You said "say how many points"\. The listener stays till the end\./);
    await q.say("it closes", right("closes"));
    const end = await q.say("end the quiz");
    expect(end.text).toContain("You got 2 of 2.");
    expect(end.state.quiz_active).toBe(false);
  });

  test("partly right says what is missing and doesn't score", async () => {
    const q = quizChat();
    await q.start();
    const { text, state } = await q.say("say how many points", { verdict: "partly", quote: "say how many points", missing: "closing the loop" });
    expect(text).toMatch(/^Partly right\. You said "say how many points"\. What's missing: closing the loop\./);
    expect(state.correct_count).toBe(0);
  });

  test("a quote the student never said is not shown", async () => {
    const q = quizChat();
    await q.start();
    expect((await q.say("count your points", right("invented words"))).text).not.toContain("invented");
  });

  test("skip gives the answer and moves on", async () => {
    const q = quizChat();
    await q.start();
    const { text } = await q.say("skip", { verdict: "not_an_answer" });
    expect(text).toMatch(/^No problem\. The answer: say how many points; close the loop\. .*01:29:22[\s\S]*Question 2 of 5/);
  });

  test("after five graded answers: the score, and the quiz ends without repeating a card", async () => {
    const q = quizChat();
    await q.start();
    let last = await q.say("a", right("a"));
    for (let i = 1; i < QUIZ_LENGTH; i++) last = await q.say("a", right("a"));
    expect(last.text).toMatch(/Quiz over\. You got 5 of 5\./);
    expect(last.state.quiz_active).toBe(false);
    expect(new Set(last.state.asked_cards).size).toBe(QUIZ_LENGTH);
  });

  test("the day's last question ends the quiz with a score, not a question they can't answer", async () => {
    const used = Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, student_id: "s1", question: "q", answer: "a", helpful: null, created_at: new Date().toISOString() }));
    const q = quizChat(used);
    await q.start();
    const { text, body } = await q.say("a", right("a"));
    expect(body.left).toBe(0);
    expect(text).toContain("You got 1 of 1.");
    expect(text).not.toContain("Question 2");
  });

  test("distress during a quiz: the kind reply, and no quiz afterwards", async () => {
    const q = quizChat();
    await q.start();
    const { text, state } = await q.say("I can't do this anymore", { verdict: "wrong", explanation: "x", safety: "distress" });
    expect(text).toMatch(/glad you told me/);
    expect(text).not.toMatch(/Question|answer/);
    expect(state.quiz_active).toBe(false);
  });

  test("a quiz left open yesterday is over today", async () => {
    const q = quizChat();
    await q.start();
    q.quizzes.get("s1")!.updated_at = "2026-01-01T00:00:00Z";
    q.rows.length = 0;
    await q.start();
    expect(q.quizzes.get("s1")).toMatchObject({ questions_asked: 1 });
    q.quizzes.get("s1")!.updated_at = "2026-01-01T00:00:00Z";
    expect((await q.say("hi")).text).not.toMatch(/question again/);
  });
});

describe("questions must have a clear answer in the card", () => {
  const card = cards.find((c) => c.n === 5)!;
  const why = (question: string, expectedPoints = POINTS) => questionProblem({ question, expectedPoints }, card, []);
  test("a good question passes", () => expect(why("What is the closed loop structure?")).toBeNull());
  test("never a number", () => expect(why("How many points should you signal?")).toMatch(/number/));
  test("one question, grounded points", () => {
    expect(why("What is it? And why?")).not.toBeNull();
    expect(why("What is it, and why does it work?")).not.toBeNull();
    expect(why("What is the closed loop?", ["use expensive microphones", "wear bright clothing"])).toMatch(/card's own words/);
  });
});

test("button words typed as a message work like the button", () => {
  expect(typedMode("Quiz me")).toBe("quiz_me");
  expect(typedMode("another example please")).toBe("another_example");
  expect(typedMode("how do I pause?")).toBeNull();
});
