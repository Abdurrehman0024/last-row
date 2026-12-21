import "server-only";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { describeFailure, failureMessage, isAuthTrouble, type MessageContext } from "@/lib/failures";
import { report, type Area } from "@/lib/log";
import type { Reply } from "./service";

/** The logged-in student's id from the session cookie, or null (signed out, or Supabase unreachable). */
export async function currentStudentId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/**
 * The logged-in student, or the response to send instead. Signed out → 401 "Please log in again".
 * Supabase unreachable → 503 with a calm "try again" (and a log line): a network blip must never
 * look like being signed out.
 */
export async function requireStudent(
  context: MessageContext = "general",
): Promise<{ studentId: string; response?: never } | { studentId?: never; response: NextResponse }> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return { studentId: data.user.id };
  if (error && isAuthTrouble(error)) return { response: await serverError("checking who is logged in", error, { context }) };
  return { response: notLoggedIn() };
}

export const notLoggedIn = () =>
  NextResponse.json({ error: "not_logged_in", message: "Please log in again." }, { status: 401 });

export const reply = (r: Reply) =>
  NextResponse.json(r.body, { status: r.status, headers: { "Cache-Control": "private, no-store" } });

const AREA: Record<MessageContext, Area> = { upload: "upload", chat: "chat", general: "page" };

/**
 * A request failed with an error we didn't expect. Logs what failed and why in plain words, and
 * answers with a calm message that fits what the student was doing (`context`). Busy, down and
 * slow services answer 503 with Retry-After, so the screen can offer "try again in a minute".
 * `doing` names the request for the log, as an -ing phrase: "creating a recording".
 */
export async function serverError(
  doing: string,
  e: unknown,
  opts: { context?: MessageContext; studentId?: string | null; recordingId?: string | null } = {},
) {
  const context = opts.context ?? "general";
  const failure = describeFailure(e);
  const message = failureMessage(failure.kind, context);
  await report({
    level: "error",
    area: AREA[context],
    message: `${doing[0].toUpperCase()}${doing.slice(1)} failed. ${failure.why} The student saw "${message}"`,
    kind: failure.kind,
    service: failure.service,
    studentId: opts.studentId,
    recordingId: opts.recordingId,
    details: { request: doing, ...failure.tech },
  });
  return NextResponse.json(
    { error: "server_error", kind: failure.kind, retryable: failure.retryable, message },
    {
      status: failure.retryable ? 503 : 500,
      headers: { "Cache-Control": "private, no-store", ...(failure.retryable ? { "Retry-After": "30" } : {}) },
    },
  );
}
