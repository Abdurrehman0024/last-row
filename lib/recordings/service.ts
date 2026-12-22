// Server-side recording logic as plain functions taking the secret-key client, so the route
// handlers stay thin and scripts can call the same code with injected dependencies.
// Never import this from the browser (it reaches the speech and language model APIs).
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { coach } from "../engine";
import { transcribe as realTranscribe } from "../engine/transcribe";
import type { AskJson, Check, Transcript } from "../engine/types";
import { askJson as realAskJson } from "../llm";
import { RECORDING_FAILED, SERVICE_NAMES, describeFailure, failureCode, type Failure, type Service } from "../failures";
import { report as realReport, type Area, type Report } from "../log";
import {
  BUCKET,
  DAILY_LIMIT,
  DAILY_LIMIT_MESSAGE,
  NO_CONSENT_MESSAGE,
  audioPath,
  extensionFor,
  pickTopic,
  practiceDaysThisWeek,
  safeTimeZone,
  startOfLocalDay,
  startOfLocalWeek,
  type RecordingStatus,
} from "./rules";

export type Reply = { status: number; body: Record<string, unknown> };

type StudentRow = {
  time_zone: string | null;
  current_fix: Check | null;
  times_landed: number;
  consented_at: string | null;
};
type RecordingRow = {
  id: string;
  student_id: string;
  status: RecordingStatus;
  audio_path: string | null;
  processing_started_at: string | null;
};

async function getStudent(db: SupabaseClient, studentId: string): Promise<StudentRow | null> {
  const { data, error } = await db
    .from("students")
    .select("time_zone, current_fix, times_landed, consented_at")
    .eq("id", studentId)
    .maybeSingle();
  if (error) throw new Error(`student lookup failed: ${error.message}`);
  return data as StudentRow | null;
}

async function countToday(db: SupabaseClient, studentId: string, timeZone: string, now: Date) {
  const { count, error } = await db
    .from("recordings")
    .select("id", { count: "exact", head: true })
    .eq("student_id", studentId)
    .gte("created_at", startOfLocalDay(now, timeZone).toISOString());
  if (error) throw new Error(`daily count failed: ${error.message}`);
  return count ?? 0;
}

/** Topics of the student's recordings that got feedback, for the topic rotation. */
async function seenTopics(db: SupabaseClient, studentId: string): Promise<string[]> {
  const { data, error } = await db.from("recordings").select("topic").eq("student_id", studentId).eq("status", "done");
  if (error) throw new Error(`topic lookup failed: ${error.message}`);
  return (data ?? []).map((r) => r.topic as string);
}

/** The student's next topic: none repeats until they have seen them all (Step 13). */
export async function nextTopic(db: SupabaseClient, studentId: string): Promise<string> {
  return pickTopic(await seenTopics(db, studentId));
}

/** How many recordings the student has left today, and their topic. For the record and home pages. */
export async function today(db: SupabaseClient, studentId: string, now = new Date()) {
  const student = await getStudent(db, studentId);
  const tz = safeTimeZone(student?.time_zone);
  const [used, topic] = await Promise.all([countToday(db, studentId, tz, now), nextTopic(db, studentId)]);
  return { topic, used, left: Math.max(0, DAILY_LIMIT - used), consented: Boolean(student?.consented_at) };
}

/** Step 10.1: check the daily limit, create the row, hand back a signed upload URL. */
export async function createRecording(
  db: SupabaseClient,
  studentId: string,
  mimeType: unknown,
  now = new Date(),
): Promise<Reply> {
  const ext = typeof mimeType === "string" ? extensionFor(mimeType) : null;
  if (!ext) return { status: 400, body: { error: "bad_format", message: "This browser recorded in a format we can't use." } };

  const student = await getStudent(db, studentId);
  if (!student) return { status: 403, body: { error: "no_student" } };
  // Step 13: nobody records before agreeing to store recordings, whatever the page showed.
  if (!student.consented_at) return { status: 403, body: { error: "no_consent", message: NO_CONSENT_MESSAGE } };
  const tz = safeTimeZone(student.time_zone);
  if ((await countToday(db, studentId, tz, now)) >= DAILY_LIMIT) {
    return { status: 429, body: { error: "daily_limit", message: DAILY_LIMIT_MESSAGE } };
  }

  const id = randomUUID();
  const path = audioPath(studentId, id, ext);
  const topic = await nextTopic(db, studentId);
  const insert = await db.from("recordings").insert({ id, student_id: studentId, topic, audio_path: path, status: "created" });
  if (insert.error) throw new Error(`insert failed: ${insert.error.message}`);

  const signed = await db.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (signed.error) {
    await db.from("recordings").delete().eq("id", id); // don't count a recording that can't be uploaded
    throw new Error(`signed upload url failed: ${signed.error.message}`);
  }
  return { status: 201, body: { id, path, token: signed.data.token, topic } };
}

/** A fresh signed upload URL for a retry (the first one is valid for 2 hours). */
export async function renewUploadUrl(db: SupabaseClient, studentId: string, id: string): Promise<Reply> {
  const row = await getRecording(db, id);
  if (!row || row.student_id !== studentId) return { status: 404, body: { error: "not_found" } };
  if (row.status !== "created" || !row.audio_path) return { status: 409, body: { error: "already_uploaded", status: row.status } };
  const signed = await db.storage.from(BUCKET).createSignedUploadUrl(row.audio_path, { upsert: true });
  if (signed.error) throw new Error(`signed upload url failed: ${signed.error.message}`);
  return { status: 200, body: { id, path: row.audio_path, token: signed.data.token } };
}

async function getRecording(db: SupabaseClient, id: string): Promise<RecordingRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await db
    .from("recordings")
    .select("id, student_id, status, audio_path, processing_started_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`recording lookup failed: ${error.message}`);
  return data as RecordingRow | null;
}

export type ProcessDeps = {
  db: SupabaseClient;
  transcribe?: (audio: Blob) => Promise<Transcript>;
  askJson?: AskJson;
  /** One plain-words line per failure (scripts and tests read it). Events also go to `report`. */
  log?: (line: string) => void;
  /** The event log (lib/log.ts). Default: the console and the app_events table. */
  report?: Report;
  /** Time budget for the whole job. Default PROCESS_BUDGET_MS. */
  budgetMs?: number;
};

/**
 * The whole job (download, transcribe, coach, save) must end inside this budget. The process route
 * may run 120 s; past that the platform kills it mid-step and the row would sit in "processing"
 * for 3 minutes. At 100 s we stop waiting, mark it failed with a clear reason, and the student can
 * try again at once. The work still running can't write afterwards: every write checks the claim.
 */
export const PROCESS_BUDGET_MS = 100_000;

class StepError extends Error {
  constructor(public code: string, cause: unknown) {
    super(code);
    this.cause = cause;
  }
}

// The steps, in order: which service each one talks to, and how the owner's log names it.
const STEPS: Record<string, { service: Service; label: string }> = {
  student_failed: { service: "database", label: "loading the student" },
  download_failed: { service: "storage", label: "downloading the audio" },
  transcribe_failed: { service: "speech", label: "transcribing the audio" },
  coach_failed: { service: "ai", label: "writing the feedback" },
  save_failed: { service: "database", label: "saving the feedback" },
  state_changed: { service: "app", label: "saving the feedback" },
  too_slow: { service: "app", label: "the whole job" },
  unexpected: { service: "app", label: "an unknown step" },
};

/** Why a step failed, in plain words. */
function stepFailure(code: string, cause: unknown, waitingOn: string, budgetMs: number): Failure {
  if (code === "state_changed")
    return {
      kind: "bug",
      service: "app",
      retryable: true,
      why: "The student's progress changed while this recording was processed (another recording finished first), so nothing was saved. Try again works it out from the new progress.",
      tech: { name: "StateChanged" },
    };
  if (code === "too_slow") {
    const svc = STEPS[waitingOn]?.service ?? "app";
    return {
      kind: "timeout",
      service: svc,
      retryable: true,
      why: `The job ran past its ${Math.round(budgetMs / 1000)} s budget and was stopped while ${STEPS[waitingOn]?.label ?? "working"} (waiting on ${SERVICE_NAMES[svc]}).`,
      tech: { name: "Deadline" },
    };
  }
  // The coach step talks to OpenAI, but a bug in our own engine code fails there too.
  return describeFailure(cause, code === "coach_failed" ? undefined : STEPS[code]?.service);
}

/** Step 11: claim, transcribe, coach, save — the same coach() the terminal uses. */
export async function processRecording(deps: ProcessDeps, studentId: string, id: string): Promise<Reply> {
  const { db } = deps;
  const transcribe = deps.transcribe ?? realTranscribe;
  const ask = deps.askJson ?? realAskJson;
  const report = deps.report ?? realReport;
  const budgetMs = deps.budgetMs ?? PROCESS_BUDGET_MS;

  // 1. Ownership and audio. Another student's id looks exactly like a missing one.
  const row = await getRecording(db, id);
  if (!row || row.student_id !== studentId) return { status: 404, body: { error: "not_found" } };
  if (!row.audio_path) return { status: 409, body: { error: "no_audio", status: row.status } };
  if (row.status === "created" || row.status === "failed") {
    const exists = await db.storage.from(BUCKET).exists(row.audio_path);
    if (!exists.data) return { status: 409, body: { error: "no_audio", status: row.status } };
  }

  // 2. Claim with one update. No row back means it is already running or finished.
  const claim = await db.rpc("claim_recording", { p_id: id, p_student: studentId });
  if (claim.error) throw new Error(`claim failed: ${claim.error.message}`);
  const claimed = (claim.data as RecordingRow[] | null)?.[0];
  if (!claimed) {
    const now = await getRecording(db, id);
    return { status: 409, body: { error: "not_claimed", status: now?.status ?? row.status } };
  }
  const claimedAt = claimed.processing_started_at!;
  // Writes only while the claim is still ours (nobody re-claimed it, and the budget didn't run out).
  const updateIfOurs = (values: Record<string, unknown>) =>
    db
      .from("recordings")
      .update(values)
      .eq("id", id)
      .eq("status", "processing")
      .eq("processing_started_at", claimedAt)
      .select("id");

  // The step running now, so a deadline can say what it was waiting on.
  let current = "student_failed";
  const step = async <T>(code: string, run: () => Promise<T>): Promise<T> => {
    current = code;
    try {
      return await run();
    } catch (e) {
      throw e instanceof StepError ? e : new StepError(code, e);
    }
  };
  // Fallback notes from the engine ("[feedback] The feedback writer missed ..."), reported after the job.
  const notes: string[] = [];

  const job = async (): Promise<Reply> => {
    // 3. Audio → words → the engine, from the student's current fix.
    const student = await step("student_failed", async () => {
      const s = await getStudent(db, studentId);
      if (!s) throw new Error("student missing");
      return s;
    });
    const audio = await step("download_failed", async () => {
      const { data, error } = await db.storage.from(BUCKET).download(row.audio_path!);
      if (error || !data) throw error ?? new Error("empty download");
      return data;
    });
    const transcript = await step("transcribe_failed", () => transcribe(audio));
    const state = { currentFix: student.current_fix, timesLanded: student.times_landed };
    const result = await step("coach_failed", () => coach(transcript, state, ask, { log: (line) => notes.push(line) }));
    const words = transcript.words;
    const seconds = words.length ? Number((words.at(-1)!.end - words[0].start).toFixed(1)) : 0;

    // 5a. Unusable audio: ask for a retake, progress untouched.
    if (result.status === "needs_retake") {
      current = "save_failed";
      const upd = await updateIfOurs({ status: "needs_retake", error: result.reason, seconds, transcript });
      if (upd.error) throw new StepError("save_failed", upd.error);
      if (!upd.data?.length) return { status: 409, body: { error: "not_claimed", status: "processing" } };
      return { status: 200, body: { status: "needs_retake", reason: result.reason } };
    }

    // 4. Result and progress together, in one transaction (finish_recording in SQL).
    current = "save_failed";
    const fin = await db.rpc("finish_recording", {
      p_id: id,
      p_student: studentId,
      p_claimed_at: claimedAt,
      p_seconds: seconds,
      p_transcript: transcript,
      p_checks: result.checks,
      p_feedback: result.feedback,
      p_expected_fix: state.currentFix,
      p_expected_landed: state.timesLanded,
      p_next_fix: result.next.currentFix,
      p_next_landed: result.next.timesLanded,
    });
    if (fin.error) throw new StepError("save_failed", fin.error);
    if (fin.data === "not_claimed") return { status: 409, body: { error: "not_claimed", status: "processing" } };
    if (fin.data === "state_changed") throw new StepError("state_changed", null);
    return { status: 200, body: { status: "done", fix: result.next.currentFix } };
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const running = job();
  running.catch(() => {}); // if the budget wins, a late failure of the abandoned job is not an unhandled rejection
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StepError("too_slow", null)), budgetMs);
  });

  try {
    const done = await Promise.race([running, deadline]);
    await reportNotes(report, notes, studentId, id);
    return done;
  } catch (e) {
    // 5b. Any error: failed, with "<step>:<kind>" so the screen can say what happened. The audio stays for a retry.
    const code = e instanceof StepError ? e.code : "unexpected";
    const failure = stepFailure(code, e instanceof StepError ? e.cause : e, current, budgetMs);
    const shown = RECORDING_FAILED[failure.kind];
    const message =
      `Feedback failed while ${STEPS[code]?.label ?? "working"}. ${failure.why} ` +
      `The student saw "${shown.title}" with a Try again button${failure.retryable ? ", and the screen tries once more by itself" : ""}. Their audio is safe in storage.`;
    deps.log?.(`[process] recording=${id} failed: ${code} (${failure.kind}). ${failure.why}`);
    // Never let this write stop the event below from being logged (the database may be the failure).
    await Promise.resolve(updateIfOurs({ status: "failed", error: failureCode(code, failure.kind) })).catch(() => {});
    await report({
      level: "error",
      area: "recording",
      message,
      kind: failure.kind,
      service: failure.service,
      studentId,
      recordingId: id,
      details: { step: code, ...failure.tech },
    });
    await reportNotes(report, notes, studentId, id);
    return { status: 500, body: { status: "failed", error: failureCode(code, failure.kind), kind: failure.kind } };
  } finally {
    clearTimeout(timer);
  }
}

/** The engine's fallback notes, one warning each: "[feedback] ..." or "[guardrails] ...". */
async function reportNotes(report: Report, notes: string[], studentId: string, recordingId: string) {
  for (const line of notes) {
    const m = line.match(/^\[(\w+)\]\s*([\s\S]*)$/);
    const area: Area = m?.[1] === "guardrails" ? "guardrails" : "feedback";
    await report({ level: "warn", area, message: m ? m[2] : line, studentId, recordingId });
  }
}

/** Everything Home needs in one go (Step 13). */
export async function homeSummary(db: SupabaseClient, studentId: string, now = new Date()) {
  const student = await getStudent(db, studentId);
  const tz = safeTimeZone(student?.time_zone);
  const [used, seen, week, latest] = await Promise.all([
    countToday(db, studentId, tz, now),
    seenTopics(db, studentId),
    db
      .from("recordings")
      .select("status, seconds, created_at")
      .eq("student_id", studentId)
      .gte("created_at", startOfLocalWeek(now, tz).toISOString()),
    db
      .from("recordings")
      .select("feedback, fix")
      .eq("student_id", studentId)
      .eq("status", "done")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (week.error) throw new Error(`week lookup failed: ${week.error.message}`);
  if (latest.error) throw new Error(`latest feedback lookup failed: ${latest.error.message}`);
  const last = latest.data as { feedback: { fix?: string } | null; fix: string | null } | null;
  return {
    consented: Boolean(student?.consented_at),
    topic: pickTopic(seen),
    left: Math.max(0, DAILY_LIMIT - used),
    /** The latest feedback's own fix text and its check, so Home says what that feedback page says. */
    latestFix: last?.feedback?.fix ? { text: last.feedback.fix, check: last.fix } : null,
    practised: practiceDaysThisWeek(week.data ?? [], now, tz),
  };
}
