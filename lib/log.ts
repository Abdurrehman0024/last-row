// The app's event log, in plain words: every failure and every fallback the student was given,
// so the owner can read what failed, why, and what the student saw. Each event goes to the server
// console and to the app_events table (supabase/migrations/003_app_events.sql). Read it in the
// Supabase table editor or with `npx tsx --env-file=.env.local scripts/logs.ts`.
//
// Never log speech, questions, answers, feedback text, emails or keys: only ids, plain sentences
// built from content-free facts (lib/failures.ts) and short codes.
//
// Server code only. Not marked "server-only" so the offline tests can import it; without the
// Supabase settings (as in tests) events go to the console only.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cleanMessage, type FailureKind, type Service } from "./failures";

export type Level = "error" | "warn" | "info";
/** Where it happened, from the student's point of view. */
export type Area = "recording" | "upload" | "chat" | "page" | "guardrails" | "feedback" | "phone";

export type AppEvent = {
  level: Level;
  area: Area;
  /** The story in plain words: what failed, why, and what the student saw or what happens next. */
  message: string;
  kind?: FailureKind;
  service?: Service;
  studentId?: string | null;
  recordingId?: string | null;
  /** Content-free facts for searching: step, HTTP status, error name and code, digest. */
  details?: Record<string, string | number | boolean | null | undefined>;
};

export type Report = (event: AppEvent) => Promise<void>;

/** The console line: "[recording] ERROR Feedback failed ... (recording 1f3c…, student 9ab2…)". */
export function consoleLine(e: AppEvent): string {
  const ids = [e.recordingId && `recording ${e.recordingId}`, e.studentId && `student ${e.studentId}`].filter(Boolean);
  return `[${e.area}] ${e.level.toUpperCase()} ${e.message}${ids.length ? ` (${ids.join(", ")})` : ""}`;
}

let client: SupabaseClient | null | undefined;
function store(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  client = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return client;
}

// One warning per server process when the table can't be written (most often: migration 003 not run yet).
let warned = false;
function warnOnce(why: string) {
  if (warned) return;
  warned = true;
  const missing = /PGRST205|does not exist|could not find the table/i.test(why);
  console.warn(`[log] Events are going to the console only: ${why}.${missing ? " Run supabase/migrations/003_app_events.sql once." : ""}`);
}

const SAVE_TIMEOUT_MS = 3000;

// ---------- Test events ----------
// The check scripts (scripts/check-*.ts) create users with app_metadata.test = true, which only the
// secret key can set. Their events are saved with details.test = true, so scripts/logs.ts can hide
// them and a failure the checks cause on purpose (a fake bad key) isn't mistaken for a real one.

/** True for a user made by the check scripts. */
export function isTestUser(user: { app_metadata?: Record<string, unknown> } | null | undefined): boolean {
  return user?.app_metadata?.test === true;
}

// One lookup per student per server process. A failed lookup isn't cached: the event is saved untagged.
const testStudents = new Map<string, boolean>();
async function isTestStudent(db: SupabaseClient, studentId: string): Promise<boolean> {
  const known = testStudents.get(studentId);
  if (known !== undefined) return known;
  const { data, error } = await db.auth.admin.getUserById(studentId);
  if (error) return false;
  const test = isTestUser(data.user);
  testStudents.set(studentId, test);
  return test;
}

/** Write one event. Never throws and never waits more than 3 s: logging must not break a request. */
export const report: Report = async (e) => {
  const line = consoleLine(e);
  if (e.level === "error") console.error(line);
  else if (e.level === "warn") console.warn(line);
  else console.log(line);

  const details = Object.fromEntries(Object.entries(e.details ?? {}).filter(([, v]) => v !== undefined));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Inside the try: even making the client can throw (an old Node without WebSocket, a bad URL).
    const db = store();
    if (!db) return;
    const insert = (async () => {
      const test = e.studentId ? await isTestStudent(db, e.studentId).catch(() => false) : false;
      return db.from("app_events").insert({
        level: e.level,
        area: e.area,
        message: e.message.slice(0, 2000),
        kind: e.kind ?? null,
        service: e.service ?? null,
        student_id: e.studentId ?? null,
        recording_id: e.recordingId ?? null,
        details: test ? { ...details, test: true } : details,
      });
    })();
    const timeout = new Promise<{ error: { message: string } }>((resolve) => {
      timer = setTimeout(() => resolve({ error: { message: "timed out" } }), SAVE_TIMEOUT_MS);
    });
    const { error } = await Promise.race([insert, timeout]);
    if (error) warnOnce(`saving to app_events failed (${error.message})`);
  } catch (err) {
    warnOnce(`the log store could not start or answer (${err instanceof Error ? cleanMessage(err.message) || err.name : "unknown error"})`);
  } finally {
    clearTimeout(timer);
  }
};

/** A report that does nothing, for tests and scripts that don't want events. */
export const noReport: Report = async () => {};
