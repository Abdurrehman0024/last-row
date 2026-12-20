// Pure rules for recordings: no I/O, safe to import from the browser, the server and tests.
import topics from "../../content/topics.json";

export const DAILY_LIMIT = 3;
export const GUIDE_SECONDS = 180; // the suggested length (1 to 3 minutes); a guide, not a limit
export const MAX_SECONDS = 600; // silent safety ceiling so a forgotten recorder can't run forever
export const MIN_SECONDS = 20; // the engine asks for a retake below this (needsRetake "too_short")
export const STALE_MS = 3 * 60_000; // a "processing" claim older than this may be taken over
export const DEFAULT_TIME_ZONE = "Asia/Karachi";
export const BUCKET = "recordings";

export type RecordingStatus = "created" | "processing" | "done" | "needs_retake" | "failed";

/** File extension from the recorder's mimeType. Only the two formats lib/recorder.ts asks for. */
export function extensionFor(mimeType: string): "webm" | "m4a" | null {
  const base = mimeType.split(";")[0].trim().toLowerCase();
  if (base === "audio/webm" || base === "video/webm") return "webm";
  if (base === "audio/mp4" || base === "video/mp4" || base === "audio/x-m4a" || base === "audio/m4a") return "m4a";
  return null;
}

export const contentTypeFor = (ext: "webm" | "m4a") => (ext === "webm" ? "audio/webm" : "audio/mp4");

export const audioPath = (studentId: string, recordingId: string, ext: "webm" | "m4a") =>
  `${studentId}/${recordingId}.${ext}`;

/** A valid IANA zone, or the default. */
export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function localParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute"), s: get("second") };
}

// How far the zone's wall clock is ahead of UTC at this instant.
function offsetMs(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The student's calendar day, e.g. "2026-12-20". */
export function localDay(now: Date, timeZone: string): string {
  const p = localParts(now, safeTimeZone(timeZone));
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** The UTC instant of local midnight that starts the given calendar day ("2026-12-21") in the zone. */
export function startOfLocalDate(day: string, timeZone: string): Date {
  const tz = safeTimeZone(timeZone);
  const [y, m, d] = day.split("-").map(Number);
  const wallMidnight = Date.UTC(y, m - 1, d);
  // Two passes handle zones whose offset changes around midnight (DST).
  let guess = wallMidnight - offsetMs(new Date(wallMidnight), tz);
  guess = wallMidnight - offsetMs(new Date(guess), tz);
  return new Date(guess);
}

/** The UTC instant of local midnight that starts the student's current day. */
export function startOfLocalDay(now: Date, timeZone: string): Date {
  return startOfLocalDate(localDay(now, timeZone), timeZone);
}

// ---------- Step 13: practice and the week ----------

/** A recording of 45 seconds or more that got feedback counts as practice (guide Step 13). */
export const PRACTICE_SECONDS = 45;
export const WEEKLY_GOAL = 3; // three practice days a week

export function countsAsPractice(r: { status: string; seconds: number | string | null }): boolean {
  return r.status === "done" && Number(r.seconds ?? 0) >= PRACTICE_SECONDS;
}

/** Monday 00:00 of the student's current week, in their own time zone, as a UTC instant. */
export function startOfLocalWeek(now: Date, timeZone: string): Date {
  const today = localDay(now, timeZone);
  const [y, m, d] = today.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const back = (weekday + 6) % 7; // days since Monday
  const monday = new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
  return startOfLocalDate(monday, timeZone);
}

/** Practice days so far this week: distinct local days with a recording that counts. */
export function practiceDaysThisWeek(
  recordings: { status: string; seconds: number | string | null; created_at: string }[],
  now: Date,
  timeZone: string,
): number {
  const from = startOfLocalWeek(now, timeZone).getTime();
  const days = new Set(
    recordings
      .filter((r) => countsAsPractice(r) && new Date(r.created_at).getTime() >= from && new Date(r.created_at) <= now)
      .map((r) => localDay(new Date(r.created_at), timeZone)),
  );
  return days.size;
}

// ---------- Step 13: topics ----------

/** Every topic, lecture-approved first, then the drafts waiting for Waqas (content/topics.json). */
export const ALL_TOPICS: readonly string[] = [...topics.approvedInLecture, ...topics.draftsForWaqas];

/**
 * The student's next topic: one they have seen the fewest times, in list order.
 * So no topic repeats until they have seen them all, and then the round starts again.
 * "Seen" means a recording on that topic got feedback; a retake keeps the same topic.
 */
export function pickTopic(seen: readonly string[], list: readonly string[] = ALL_TOPICS): string {
  const count = new Map<string, number>(list.map((t) => [t, 0]));
  for (const t of seen) if (count.has(t)) count.set(t, count.get(t)! + 1);
  const fewest = Math.min(...count.values());
  return list.find((t) => count.get(t) === fewest)!;
}

/** The same rule claim_recording() applies in SQL, for tests and for the student-facing retry button. */
export function canClaim(row: { status: RecordingStatus; processing_started_at: string | null }, now: Date): boolean {
  if (row.status === "created" || row.status === "failed") return true;
  if (row.status !== "processing") return false;
  if (!row.processing_started_at) return true;
  return now.getTime() - new Date(row.processing_started_at).getTime() > STALE_MS;
}

const RETAKE_MESSAGES: Record<string, string> = {
  too_short: "That recording was too short for us to coach. Talk for at least 20 seconds, ideally one to two minutes.",
  not_english: "We could only coach English for now. Please record your talk in English.",
  too_little_speech: "We heard long silences and only a few words. Try again and keep talking through the whole recording.",
  unclear_audio: "We couldn't hear you clearly. Find a quieter spot, hold the phone a little closer, and try again.",
};

export function retakeMessage(reason: string | null | undefined): string {
  return (reason && RETAKE_MESSAGES[reason]) || "We couldn't use that recording. Please record it again.";
}

export const DAILY_LIMIT_MESSAGE =
  "You've done 3 recordings today, which is the daily limit. Rest your voice and come back tomorrow.";

export const NO_CONSENT_MESSAGE =
  "Before your first recording, please agree to store your recordings on the welcome page.";
