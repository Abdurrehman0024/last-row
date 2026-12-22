import { afterEach, describe, expect, test, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  OFFLINE,
  RECORDING_FAILED,
  cleanMessage,
  describeFailure,
  failureCode,
  failureKindOf,
  failureMessage,
  isAuthTrouble,
  type FailureKind,
} from "../lib/failures";
import { ClientReport, describeClientReport } from "../lib/client-report";
import { consoleLine, report, type AppEvent } from "../lib/log";
import { processRecording } from "../lib/recordings/service";
import { chatTurn, type ChatStore } from "../lib/chat/service";
import type { AskJson, Transcript } from "../lib/engine/types";
import type { Card } from "../lib/assistant/cards";

const err = (props: Record<string, unknown>, message = "") => Object.assign(new Error(message), props);
const DASH = /[\u2013\u2014]/;

describe("describeFailure: what failed and why, in plain words", () => {
  test("OpenAI rate limit is busy, and retryable", () => {
    const f = describeFailure(err({ name: "RateLimitError", status: 429 }, "Rate limit reached for gpt-5.4-mini"));
    expect(f).toMatchObject({ kind: "busy", service: "ai", retryable: true });
    expect(f.why).toBe("the OpenAI language model is overloaded or we went over its rate limit (HTTP 429), even after retrying.");
  });

  test("out of credit is setup (only the owner can fix it), even though OpenAI sends it as a 429", () => {
    const f = describeFailure(err({ name: "RateLimitError", status: 429, code: "insufficient_quota" }));
    expect(f).toMatchObject({ kind: "setup", retryable: false });
    expect(f.why).toMatch(/out of credit/);
  });

  test("a rejected key is setup, and the provider's message (which can hold part of the key) is never copied", () => {
    const f = describeFailure(err({ name: "AuthenticationError", status: 401 }, "Incorrect API key provided: sk-abc123***xyz"));
    expect(f.kind).toBe("setup");
    expect(JSON.stringify(f)).not.toMatch(/sk-|abc123|Incorrect/);
  });

  test("timeouts from both SDKs and from undici", () => {
    expect(describeFailure(err({ name: "APIConnectionTimeoutError" }, "Request timed out.")).kind).toBe("timeout");
    expect(describeFailure(err({ name: "ElevenLabsTimeoutError" }, "Timeout exceeded when calling POST /v1/speech-to-text."), "speech")).toMatchObject({
      kind: "timeout",
      service: "speech",
    });
    const undici = err({ name: "TypeError" }, "fetch failed");
    undici.cause = err({ code: "UND_ERR_CONNECT_TIMEOUT" });
    expect(describeFailure(undici, "database").kind).toBe("timeout");
  });

  test("5xx is down, 529 and ElevenLabs' system_busy are busy", () => {
    expect(describeFailure(err({ name: "ElevenLabsError", statusCode: 503 }), "speech")).toMatchObject({ kind: "down", service: "speech" });
    expect(describeFailure(err({ name: "InternalServerError", status: 529 })).kind).toBe("busy");
    expect(describeFailure(err({ name: "ElevenLabsError", statusCode: 503, body: { detail: { status: "system_busy" } } }), "speech").kind).toBe("busy");
  });

  test("a connection failure names the network code from the cause", () => {
    const e = err({ name: "TypeError" }, "fetch failed");
    e.cause = err({ code: "ECONNREFUSED" });
    const f = describeFailure(e, "storage");
    expect(f).toMatchObject({ kind: "down", service: "storage" });
    expect(f.why).toBe("We couldn't reach Supabase audio storage (ECONNREFUSED).");
  });

  test("our own wrapped database errors", () => {
    expect(describeFailure(new Error("student lookup failed: TypeError: fetch failed"))).toMatchObject({ kind: "down", service: "database" });
    expect(describeFailure(new Error("daily count failed: sorry, too many connections")).kind).toBe("busy");
    expect(describeFailure(new Error("Supabase URL or secret key missing"))).toMatchObject({ kind: "setup", retryable: false });
  });

  test("a bug in our code is blamed on our code, with a cleaned message", () => {
    const f = describeFailure(new TypeError("Cannot read properties of undefined (reading 'end')"), "speech");
    expect(f).toMatchObject({ kind: "bug", service: "app", retryable: false });
    expect(f.why).toBe("Unexpected error in Last Row's own code (TypeError: Cannot read properties of undefined (reading …)).");
  });

  test("an unusable model answer never copies the answer (it can hold the student's words)", () => {
    const f = describeFailure(new SyntaxError(`Unexpected token 'I', "I hate my boss Ali" is not valid JSON`));
    expect(f).toMatchObject({ kind: "bug", service: "ai" });
    expect(f.why).not.toMatch(/boss|Ali/);
  });

  test("cleanMessage drops quoted text, emails, long numbers and keys", () => {
    expect(cleanMessage(`bad "secret words" for ali@x.com on 0300 1234567 with sk-live_abc`)).toBe("bad … for [email] on [number] with [key]");
  });
});

describe("the recordings.error column: <step>:<kind>", () => {
  test("round trip, and old rows read as the generic message", () => {
    expect(failureCode("transcribe_failed", "busy")).toBe("transcribe_failed:busy");
    expect(failureKindOf("transcribe_failed:busy")).toBe("busy");
    expect(failureKindOf("transcribe_failed")).toBe("bug");
    expect(failureKindOf("x:nonsense")).toBe("bug");
    expect(failureKindOf(null)).toBe("bug");
  });
});

describe("what the student sees", () => {
  const kinds: FailureKind[] = ["busy", "down", "timeout", "setup", "bug"];
  const all = [
    ...kinds.flatMap((k) => [RECORDING_FAILED[k].title, RECORDING_FAILED[k].body]),
    ...kinds.flatMap((k) => (["upload", "chat", "general"] as const).map((c) => failureMessage(k, c))),
    ...Object.values(OFFLINE),
  ];

  test("no long dashes anywhere (CLAUDE.md rule 7)", () => {
    for (const line of all) expect(line).not.toMatch(DASH);
  });

  test("every recording and upload message says the work is safe", () => {
    for (const k of kinds) expect(`${RECORDING_FAILED[k].title} ${RECORDING_FAILED[k].body}`).toMatch(/recording is safe/);
    for (const k of kinds) expect(failureMessage(k, "upload")).toContain("Your recording is safe on this phone.");
  });

  test("a failed question tells the student it didn't count", () => {
    for (const k of kinds) expect(failureMessage(k, "chat")).toContain("didn't count toward today's limit");
  });
});

describe("reports from the phone", () => {
  test("only the fixed shapes pass, and free text never reaches the sentence", () => {
    const parsed = ClientReport.safeParse({ kind: "chat_unreachable", offline: true, message: "my private question" });
    expect(parsed.success).toBe(true);
    const line = describeClientReport(parsed.data!);
    expect(line).not.toMatch(/private/);
    expect(line).toMatch(/offline/);
    expect(ClientReport.safeParse({ kind: "feedback_unreachable", recordingId: "not-an-id", offline: false }).success).toBe(false);
    expect(ClientReport.safeParse({ kind: "anything", offline: false }).success).toBe(false);
  });

  test("an upload failure says where it failed and that the take is on the phone", () => {
    const line = describeClientReport({ kind: "upload_failed", step: "storage", offline: false, status: 503, seconds: 92.4 });
    expect(line).toBe('A 92 s take failed to upload while sending the audio to storage (HTTP 503). The take is kept on the phone and the student was offered "Try the upload again".');
    expect(line).not.toMatch(DASH);
  });
});

describe("the log writer", () => {
  afterEach(() => vi.restoreAllMocks());

  test("console line: area, level, the story, then the ids", () => {
    expect(consoleLine({ level: "error", area: "recording", message: "Feedback failed.", recordingId: "r1", studentId: "s1" })).toBe(
      "[recording] ERROR Feedback failed. (recording r1, student s1)",
    );
  });

  test("without Supabase settings it writes to the console only and never throws", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(report({ level: "warn", area: "chat", message: "A fallback." })).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledWith("[chat] WARN A fallback.");
  });
});

// ---------- processRecording against a fake database ----------

const STUDENT = "11111111-1111-1111-1111-111111111111";
const REC = "22222222-2222-2222-2222-222222222222";

function fakeDb() {
  const recording: Record<string, unknown> = {
    id: REC,
    student_id: STUDENT,
    status: "created",
    audio_path: `${STUDENT}/${REC}.webm`,
    processing_started_at: null,
    error: null,
  };
  const student = { time_zone: "Asia/Karachi", current_fix: null, times_landed: 0, consented_at: "2026-12-01T00:00:00Z" };
  const from = (table: string) => {
    let update: Record<string, unknown> | null = null;
    const filters: [string, unknown][] = [];
    const result = () => {
      if (table === "students") return { data: student, error: null };
      if (update) {
        const ours = filters.every(([k, v]) => recording[k] === v);
        if (ours) Object.assign(recording, update);
        return { data: ours ? [{ id: REC }] : [], error: null };
      }
      return { data: { ...recording }, error: null };
    };
    const b = {
      select: () => b,
      update: (v: Record<string, unknown>) => ((update = v), b),
      eq: (k: string, v: unknown) => (filters.push([k, v]), b),
      maybeSingle: async () => result(),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad),
    };
    return b;
  };
  let claims = 0;
  const db = {
    from,
    storage: { from: () => ({ exists: async () => ({ data: true, error: null }), download: async () => ({ data: new Blob(["audio"]), error: null }) }) },
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "claim_recording") {
        Object.assign(recording, { status: "processing", processing_started_at: `2026-12-21T10:00:0${claims++}Z`, error: null });
        return { data: [{ ...recording }], error: null };
      }
      Object.assign(recording, { status: "done", feedback: args.p_feedback, fix: args.p_next_fix });
      return { data: "done", error: null };
    },
  };
  return { db: db as unknown as SupabaseClient, recording };
}

const speech = "Here are two reasons I run. " + "Running makes my whole day feel easier and better. ".repeat(8);
let clock = 0;
const transcript: Transcript = {
  text: speech,
  language: "eng",
  clarity: 0.95,
  words: speech.trim().split(" ").map((w) => ({ text: w, start: clock, end: (clock += 0.4) })),
};
// Judge says only the loop was opened; the writer quotes words the student never said (so it fails twice).
const inventedQuote: AskJson = async ({ user, schema }) =>
  schema.parse(
    user.startsWith("FOCUS")
      ? { win: 'You took a clear position: "five reasons".', gap: "g", fix: "On the next topic, f.", quotes: ["five reasons"], move: "position" }
      : { opensLoop: true, numbersPoints: false, closesLoop: false, pauses: [] },
  );

function collector() {
  const events: AppEvent[] = [];
  const lines: string[] = [];
  return { events, lines, report: async (e: AppEvent) => void events.push(e), log: (l: string) => void lines.push(l) };
}

describe("processRecording: every failure is a clear code, a clear screen and one plain event", () => {
  test("a busy ElevenLabs: the row says busy, the event says why and what the student saw", async () => {
    const { db, recording } = fakeDb();
    const c = collector();
    const busy = async (): Promise<Transcript> => {
      throw err({ name: "ElevenLabsError", statusCode: 429 }, "Status code: 429 Body: too many requests from sk-secret");
    };
    const r = await processRecording({ db, transcribe: busy, report: c.report, log: c.log }, STUDENT, REC);
    expect(r).toEqual({ status: 500, body: { status: "failed", error: "transcribe_failed:busy", kind: "busy" } });
    expect(recording).toMatchObject({ status: "failed", error: "transcribe_failed:busy" });
    expect(c.events).toHaveLength(1);
    expect(c.events[0]).toMatchObject({ level: "error", area: "recording", kind: "busy", service: "speech", studentId: STUDENT, recordingId: REC });
    expect(c.events[0].message).toBe(
      "Feedback failed while transcribing the audio. ElevenLabs speech to text is overloaded or we went over its rate limit (HTTP 429), even after retrying. " +
        'The student saw "Lots of people are practising right now." with a Try again button, and the screen tries once more by itself. Their audio is safe in storage.',
    );
    expect(JSON.stringify(c)).not.toMatch(/sk-secret|too many requests/);
  });

  test("a rejected key is setup, and Try again works once it is fixed", async () => {
    const { db, recording } = fakeDb();
    const c = collector();
    const badKey = async (): Promise<Transcript> => {
      throw err({ name: "ElevenLabsError", statusCode: 401 }, "Status code: 401 Body: invalid_api_key");
    };
    await processRecording({ db, transcribe: badKey, report: c.report }, STUDENT, REC);
    expect(recording.error).toBe("transcribe_failed:setup");
    expect(c.events[0].message).toContain("rejected our API key or permissions (HTTP 401)");
    expect(c.events[0].message).not.toContain("invalid_api_key");

    const again = await processRecording({ db, transcribe: async () => transcript, askJson: inventedQuote, report: c.report }, STUDENT, REC);
    expect(again.status).toBe(200);
    expect(recording.status).toBe("done");
  });

  test("a job that runs past its budget ends as a timeout, naming what it was waiting on", async () => {
    const { db, recording } = fakeDb();
    const c = collector();
    const never = () => new Promise<Transcript>(() => {});
    const r = await processRecording({ db, transcribe: never, report: c.report, budgetMs: 30 }, STUDENT, REC);
    expect(r.body).toMatchObject({ error: "too_slow:timeout" });
    expect(recording).toMatchObject({ status: "failed", error: "too_slow:timeout" });
    expect(c.events[0]).toMatchObject({ kind: "timeout", service: "speech" });
    expect(c.events[0].message).toContain("ran past its 0 s budget and was stopped while transcribing the audio (waiting on ElevenLabs speech to text)");
  });

  test("a feedback fallback still finishes the recording, and leaves one warning saying why", async () => {
    const { db, recording } = fakeDb();
    const c = collector();
    const r = await processRecording({ db, transcribe: async () => transcript, askJson: inventedQuote, report: c.report }, STUDENT, REC);
    expect(r.status).toBe(200);
    expect(recording.status).toBe("done");
    expect(c.events).toEqual([
      {
        level: "warn",
        area: "feedback",
        message:
          "The feedback writer missed the rules on both tries (quote not in the speech; quote not in the speech), so the student got the fixed feedback in Waqas's words.",
        studentId: STUDENT,
        recordingId: REC,
      },
    ]);
  });
});

describe("chat: a fallback answer leaves a warning", () => {
  test("no usable answer in two tries", async () => {
    const cards: Card[] = [{ n: 5, title: "Structure", time: "", idea: "Open a loop.", examples: [], try: "" }];
    const store: ChatStore = {
      student: async () => ({ job: "nurse", current_fix: null, time_zone: "Asia/Karachi", consented_at: "2026-12-01T00:00:00Z" }),
      countSince: async () => 0,
      recent: async () => [],
      save: async () => "33333333-3333-3333-3333-333333333333",
      quiz: async () => null,
      saveQuiz: async () => {},
      owner: async () => null,
      setHelpful: async () => {},
    };
    const cutOff: AskJson = async () => {
      throw new Error("OpenAI returned an incomplete answer (status: incomplete, reason: max_output_tokens)");
    };
    const c = collector();
    const r = await chatTurn({ store, askJson: cutOff, cards, log: () => {}, report: c.report }, STUDENT, { question: "What is the closed loop?" });
    expect(r.status).toBe(200);
    expect(c.events).toHaveLength(1);
    expect(c.events[0]).toMatchObject({ level: "warn", area: "chat", studentId: STUDENT });
    expect(c.events[0].message).toMatch(/couldn't write a usable answer in two tries/);
  });
});

describe("isAuthTrouble: a network blip is never \"signed out\"", () => {
  test("can't reach Supabase auth → trouble (say try again)", () => {
    expect(isAuthTrouble(err({ name: "AuthRetryableFetchError", status: 0 }, "fetch failed"))).toBe(true);
    expect(isAuthTrouble(err({ name: "AuthApiError", status: 503 }, "Service Unavailable"))).toBe(true);
    expect(isAuthTrouble(err({ name: "AuthRetryableFetchError", status: 504 }))).toBe(true);
  });
  test("no session or a bad token → really signed out (log in again)", () => {
    expect(isAuthTrouble(null)).toBe(false);
    expect(isAuthTrouble(err({ name: "AuthSessionMissingError", status: 400 }, "Auth session missing!"))).toBe(false);
    expect(isAuthTrouble(err({ name: "AuthApiError", status: 403, code: "bad_jwt" }, "invalid JWT"))).toBe(false);
  });
});
