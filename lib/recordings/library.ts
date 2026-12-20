// "Your recordings" (guide Step 17): the list, first vs latest, playback and deletion.
// The functions take the secret-key client and the logged-in student's id, and check ownership
// themselves: another student's recording looks exactly like a missing one (404).
// Storage paths never leave the server; playback gets a short-lived signed URL.
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET, safeTimeZone, type RecordingStatus } from "./rules";
import type { Reply } from "./service";

export const AUDIO_URL_SECONDS = 600; // a signed playback URL lives 10 minutes

export type LibraryRow = {
  id: string;
  status: RecordingStatus;
  topic: string;
  seconds: number | string | null;
  feedback: { fix?: string } | null;
  created_at: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (s: string) => UUID.test(s);

/** The short status a row shows. */
export function statusLabel(status: RecordingStatus): string {
  switch (status) {
    case "done":
      return "Feedback ready";
    case "needs_retake":
      return "Needs a retake";
    case "failed":
      return "Failed";
    default:
      return "Still listening";
  }
}

/** "Mon 21 Dec, 14:05" in the student's own time zone. */
export function formatWhen(iso: string, timeZone: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: safeTimeZone(timeZone),
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/**
 * First vs latest (guide Step 17): the first ever recording that got feedback and the latest
 * one, from the second finished recording on. Null before that.
 */
export function firstVsLatest<T extends Pick<LibraryRow, "status" | "created_at">>(rows: readonly T[]): { first: T; latest: T } | null {
  const done = rows.filter((r) => r.status === "done").sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (done.length < 2) return null;
  return { first: done[0], latest: done[done.length - 1] };
}

/** The student's recordings, newest first. */
export async function listRecordings(db: SupabaseClient, studentId: string): Promise<LibraryRow[]> {
  if (!isId(studentId)) return [];
  const { data, error } = await db
    .from("recordings")
    .select("id, status, topic, seconds, feedback, created_at")
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`recordings list failed: ${error.message}`);
  return (data ?? []) as LibraryRow[];
}

async function ownRecording(db: SupabaseClient, studentId: string, id: string) {
  if (!isId(studentId) || !isId(id)) return null;
  const { data, error } = await db.from("recordings").select("id, student_id, audio_path").eq("id", id).maybeSingle();
  if (error) throw new Error(`recording lookup failed: ${error.message}`);
  const row = data as { id: string; student_id: string; audio_path: string | null } | null;
  return row && row.student_id === studentId ? row : null;
}

/** Only files inside the student's own folder are ever touched. */
const inFolder = (studentId: string, path: string | null): path is string =>
  Boolean(path) && path!.startsWith(`${studentId}/`) && !path!.includes("..");

/** A 10-minute signed URL to play one of the student's own recordings. */
export async function audioUrl(db: SupabaseClient, studentId: string, id: string): Promise<Reply> {
  const row = await ownRecording(db, studentId, id);
  if (!row || !inFolder(studentId, row.audio_path)) return { status: 404, body: { error: "not_found" } };
  const signed = await db.storage.from(BUCKET).createSignedUrl(row.audio_path, AUDIO_URL_SECONDS);
  // Not uploaded (yet, or any more): nothing to play.
  if (signed.error || !signed.data?.signedUrl) return { status: 404, body: { error: "no_audio" } };
  return { status: 200, body: { url: signed.data.signedUrl, expiresIn: AUDIO_URL_SECONDS } };
}

async function removeFiles(db: SupabaseClient, paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`storage delete failed: ${error.message}`);
  }
}

/** Delete one recording: its audio file, then its row. Progress (the one fix) stays. */
export async function deleteRecording(db: SupabaseClient, studentId: string, id: string): Promise<Reply> {
  const row = await ownRecording(db, studentId, id);
  if (!row) return { status: 404, body: { error: "not_found" } };
  if (inFolder(studentId, row.audio_path)) await removeFiles(db, [row.audio_path]);
  const del = await db.from("recordings").delete().eq("id", id).eq("student_id", studentId);
  if (del.error) throw new Error(`recording delete failed: ${del.error.message}`);
  return { status: 200, body: { deleted: 1 } };
}

/** Every file in recordings/<student_id>/ (the folder listing, page by page). */
async function filesInFolder(db: SupabaseClient, studentId: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(BUCKET).list(studentId, { limit: 1000, offset });
    if (error) throw new Error(`storage list failed: ${error.message}`);
    for (const f of data ?? []) if (f.name && f.id) paths.push(`${studentId}/${f.name}`);
    if (!data || data.length < 1000) return paths;
  }
}

/**
 * "Delete my recordings" (guide Step 17): every audio file in the student's folder, every
 * recordings row, and the one fix starts fresh. Nothing outside this student's folder and rows.
 */
export async function deleteAllRecordings(db: SupabaseClient, studentId: string): Promise<Reply> {
  if (!isId(studentId)) return { status: 404, body: { error: "not_found" } };
  const rows = await db.from("recordings").select("audio_path").eq("student_id", studentId);
  if (rows.error) throw new Error(`recordings lookup failed: ${rows.error.message}`);
  const fromRows = (rows.data ?? []).map((r) => r.audio_path as string | null).filter((p) => inFolder(studentId, p));
  const files = [...new Set([...(await filesInFolder(db, studentId)), ...fromRows])].filter((p) => inFolder(studentId, p));
  await removeFiles(db, files);

  const del = await db.from("recordings").delete().eq("student_id", studentId);
  if (del.error) throw new Error(`recordings delete failed: ${del.error.message}`);
  const reset = await db.from("students").update({ current_fix: null, times_landed: 0 }).eq("id", studentId);
  if (reset.error) throw new Error(`progress reset failed: ${reset.error.message}`);
  return { status: 200, body: { deleted: rows.data?.length ?? 0, files: files.length } };
}
