// Server-side recording logic as plain functions taking the secret-key client, so the route
// handlers stay thin and scripts can call the same code with injected dependencies.
// Never import this from the browser (it reaches the speech and language model APIs).
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { coach } from "../engine";
import { transcribe as realTranscribe } from "../engine/transcribe";
import type { AskJson, Check, Transcript } from "../engine/types";
import { askJson as realAskJson } from "../llm";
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
  log?: (line: string) => void;
};

class StepError extends Error {
  constructor(public code: string, cause: unknown) {
    super(code);
    this.cause = cause;
  }
}
async function step<T>(code: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw e instanceof StepError ? e : new StepError(code, e);
  }
}

// Short, safe description for the server log: never the student's speech, never a key.
function safeCause(e: unknown): string {
  const err = e as { statusCode?: number; status?: number; name?: string; code?: string };
  const status = err?.statusCode ?? err?.status;
  return [err?.name, err?.code, status ? `http ${status}` : ""].filter(Boolean).join(" ");
}

/** Step 11: claim, transcribe, coach, save — the same coach() the terminal uses. */
export async function processRecording(deps: ProcessDeps, studentId: string, id: string): Promise<Reply> {
  const { db } = deps;
  const transcribe = deps.transcribe ?? realTranscribe;
  const ask = deps.askJson ?? realAskJson;
  const log = deps.log ?? ((line: string) => console.error(line));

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
  // Writes only while the claim is still ours (nobody re-claimed it after 3 minutes).
  const updateIfOurs = (values: Record<string, unknown>) =>
    db
      .from("recordings")
      .update(values)
      .eq("id", id)
      .eq("status", "processing")
      .eq("processing_started_at", claimedAt)
      .select("id");

  try {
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
    const result = await step("coach_failed", () => coach(transcript, state, ask));
    const words = transcript.words;
    const seconds = words.length ? Number((words.at(-1)!.end - words[0].start).toFixed(1)) : 0;

    // 5a. Unusable audio: ask for a retake, progress untouched.
    if (result.status === "needs_retake") {
      const upd = await updateIfOurs({ status: "needs_retake", error: result.reason, seconds, transcript });
      if (upd.error) throw new StepError("save_failed", upd.error);
      if (!upd.data?.length) return { status: 409, body: { error: "not_claimed", status: "processing" } };
      return { status: 200, body: { status: "needs_retake", reason: result.reason } };
    }

    // 4. Result and progress together, in one transaction (finish_recording in SQL).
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
  } catch (e) {
    // 5b. Any error: failed, with a short code. The audio stays in storage for a retry.
    const code = e instanceof StepError ? e.code : "unexpected";
    log(`[process] recording=${id} failed: ${code}${e instanceof StepError && e.cause ? ` (${safeCause(e.cause)})` : ""}`);
    await updateIfOurs({ status: "failed", error: code });
    return { status: 500, body: { status: "failed", error: code } };
  }
}

/** Everything Home needs in one go (Step 13). */
export async function homeSummary(db: SupabaseClient, studentId: string, now = new Date()) {
  const student = await getStudent(db, studentId);
  const tz = safeTimeZone(student?.time_zone);
  const [used, seen, week] = await Promise.all([
    countToday(db, studentId, tz, now),
    seenTopics(db, studentId),
    db
      .from("recordings")
      .select("status, seconds, created_at")
      .eq("student_id", studentId)
      .gte("created_at", startOfLocalWeek(now, tz).toISOString()),
  ]);
  if (week.error) throw new Error(`week lookup failed: ${week.error.message}`);
  return {
    consented: Boolean(student?.consented_at),
    topic: pickTopic(seen),
    left: Math.max(0, DAILY_LIMIT - used),
    currentFix: student?.current_fix ?? null,
    hasFeedback: seen.length > 0,
    practised: practiceDaysThisWeek(week.data ?? [], now, tz),
  };
}
