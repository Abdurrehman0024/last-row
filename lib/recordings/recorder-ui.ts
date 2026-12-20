// Pure logic behind the one-tap recorder on Home (app/home/recorder.tsx): the stages, what the
// one amber button shows in each, and the plain-words messages. No React, no browser objects.
import type { Pending } from "./pending";

export type Stage =
  | { name: "idle" }
  | { name: "starting" } // the tap happened; the browser is asking for the microphone and camera
  | { name: "recording" }
  | { name: "saving" } // stopped; the take is going to the phone, then up to storage
  | { name: "interrupted"; take: Pending; why: string }
  | { name: "too_short"; why?: string }
  | { name: "upload_failed"; take: Pending; message: string }
  | { name: "limit"; message: string }
  | { name: "mic_error"; message: string };

export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Recording or saving: the house lights go down and the rest of Home steps back (faded, inert). */
export const isLive = (stage: Stage) => stage.name === "recording" || stage.name === "saving";

export type ButtonView = {
  kind: "record" | "stop";
  label: string; // accessible name
  caption: string; // visible line under the circle
  busy: boolean; // shown but not tappable (aria-disabled, so focus stays on it)
};

/**
 * What the one amber button shows, or null when it is hidden (a decision is needed first,
 * or the daily limit is reached). It is the SAME button element in every non-null case,
 * so it morphs in place and keeps focus.
 */
export function buttonFor(stage: Stage): ButtonView | null {
  switch (stage.name) {
    case "idle":
      return { kind: "record", label: "Start recording", caption: "Tap to record", busy: false };
    case "starting":
      return { kind: "record", label: "Start recording", caption: "Starting the microphone", busy: true };
    case "recording":
      return { kind: "stop", label: "Stop recording", caption: "Stops by itself at 3 minutes", busy: false };
    case "saving":
      return { kind: "stop", label: "Saving your recording", caption: "Saving your recording", busy: true };
    case "too_short":
      return { kind: "record", label: "Record again", caption: "Record again", busy: false };
    case "mic_error":
      return { kind: "record", label: "Try again", caption: "Try again", busy: false };
    default:
      return null;
  }
}

/** Why the microphone could not start, with the steps to fix it on the phone. */
export function micMessage(
  e: unknown,
  env: { mediaDevices: boolean; mediaRecorder: boolean } = {
    mediaDevices: typeof navigator !== "undefined" && Boolean(navigator.mediaDevices),
    mediaRecorder: typeof MediaRecorder !== "undefined",
  },
): string {
  const name = (e as { name?: string })?.name;
  if (!env.mediaDevices)
    return "This page can't reach your microphone. Open Last Row from its https:// link in Safari or Chrome.";
  if (!env.mediaRecorder)
    return "This browser can't record audio. Please update it, or use Safari on iPhone or Chrome on Android.";
  if (name === "NotAllowedError" || name === "SecurityError")
    return [
      "Last Row needs your microphone to hear your talk. It was blocked.",
      "iPhone (Safari): tap \"aA\" in the address bar → Website Settings → Microphone → Allow. Or Settings → Safari → Microphone → Allow.",
      "Android (Chrome): tap the icon left of the address → Permissions → Microphone → Allow.",
      "Then reload this page and tap Try again. The camera is optional.",
    ].join("\n");
  if (name === "NotFoundError") return "We couldn't find a microphone on this device.";
  if (name === "NotReadableError" || name === "AbortError")
    return "Your microphone is busy in another app (a call, or another recording). Close it and try again.";
  return "We couldn't start the microphone. Reload the page and try again.";
}

/** What happens to a take once the recorder has stopped. */
export function afterStop(
  why: "button" | "time" | "hidden" | "mic_lost",
  seconds: number,
  bytes: number,
  minSeconds: number,
): { next: "too_short"; why: string } | { next: "interrupted"; why: string } | { next: "upload" } {
  const early = why === "hidden" || why === "mic_lost";
  if (seconds < minSeconds || bytes === 0) {
    const reason = early ? "The recording stopped early. " : "";
    return { next: "too_short", why: `${reason}That was under ${minSeconds} seconds, too short to coach.` };
  }
  if (early) {
    const what = why === "hidden" ? "you left the page or locked the phone" : "the microphone was taken away";
    return { next: "interrupted", why: `The recording stopped because ${what}. We kept the ${fmt(seconds)} you recorded.` };
  }
  return { next: "upload" };
}

/**
 * What survives a return to Home. With cacheComponents, Next hides a left page in React's
 * <Activity> instead of unmounting it, so coming back (a link, "Back to today", the browser's
 * Back button) restores the recorder exactly as it was. Only real pending work survives:
 * a stop or upload still running (`busy`), or a take that is on the phone but not uploaded.
 * Everything else, including a save that already finished, starts again from a fresh recorder.
 */
export function stageOnReturn(stage: Stage, { busy }: { busy: boolean }): Stage {
  if (busy) return stage;
  if (stage.name === "interrupted" || stage.name === "upload_failed") return stage;
  return { name: "idle" };
}

/** The stage to draw: an idle recorder with nothing left today shows the daily limit instead. */
export function shownStage(stage: Stage, left: number): Stage {
  return stage.name === "idle" && left <= 0 ? { name: "limit", message: "" } : stage;
}
