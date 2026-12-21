// Problems only the phone can see (no connection, a direct upload to storage failing, a page
// crashing), reported to POST /api/log so they land in the same event log as server failures.
// Pure: the shape, the check, and the plain-words sentence. Never the take, the question or text.
import { z } from "zod";

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i);
const short = (n: number) => z.string().trim().max(n);

export const ClientReport = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("upload_failed"),
    /** create: asking the server for an upload link; renew: a new link for a retry; storage: sending the audio. */
    step: z.enum(["create", "renew", "storage"]),
    offline: z.boolean(),
    status: z.number().int().min(0).max(999).optional(),
    recordingId: uuid.optional(),
    seconds: z.number().min(0).max(3600).optional(),
  }),
  z.object({
    kind: z.literal("page_error"),
    path: short(120),
    digest: short(64).optional(),
    offline: z.boolean(),
  }),
  z.object({ kind: z.literal("chat_unreachable"), offline: z.boolean() }),
  z.object({ kind: z.literal("feedback_unreachable"), recordingId: uuid, offline: z.boolean() }),
]);
export type ClientReport = z.infer<typeof ClientReport>;

const UPLOAD_STEP = {
  create: "asking the server for an upload link",
  renew: "asking for a fresh upload link",
  storage: "sending the audio to storage",
} as const;

/** The event log sentence for a report from the phone. */
export function describeClientReport(r: ClientReport): string {
  const offline = r.offline ? " The phone was offline at the time." : "";
  switch (r.kind) {
    case "upload_failed": {
      const http = r.status ? ` (HTTP ${r.status})` : "";
      const len = r.seconds ? ` A ${Math.round(r.seconds)} s take` : " A take";
      return `${len} failed to upload while ${UPLOAD_STEP[r.step]}${http}.${offline} The take is kept on the phone and the student was offered "Try the upload again".`.trim();
    }
    case "page_error": {
      const digest = r.digest ? ` The server log line with digest ${r.digest} has the cause.` : "";
      return `The page ${r.path} crashed on the phone and showed "This page didn't load" with a Try again button.${offline}${digest}`;
    }
    case "chat_unreachable":
      return `Ask couldn't reach the server for an answer.${offline} The question was kept, and the student was offered "Ask again".`;
    case "feedback_unreachable":
      return `The feedback screen lost its connection while asking for feedback.${offline} The server may still be working; the screen keeps checking and offers Try again.`;
  }
}

/** Send a report from the browser. Fire and forget: reporting must never get in the student's way. */
export function sendClientReport(r: ClientReport): void {
  try {
    void fetch("/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(r),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // No fetch, or the page is closing: nothing to do.
  }
}

/** Whether the browser says it has no connection (true only when it is sure). */
export const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
