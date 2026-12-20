// The one-tap recorder on Home: pure logic behind the button and its messages.
import { describe, expect, test } from "vitest";
import { afterStop, buttonFor, fmt, isLive, micMessage, type Stage } from "../lib/recordings/recorder-ui";
import { MIN_SECONDS } from "../lib/recordings/rules";

const take = { key: "local-1", recordingId: null, blob: new Blob(), mimeType: "audio/mp4", seconds: 30, savedAt: 0 };

describe("the one amber button morphs in place", () => {
  test("idle is a record button; recording is the stop button", () => {
    expect(buttonFor({ name: "idle" })).toEqual({ kind: "record", label: "Start recording", caption: "Tap to record", busy: false });
    expect(buttonFor({ name: "recording" })).toMatchObject({ kind: "stop", label: "Stop recording", busy: false });
  });
  test("there is no separate \"Tap to start\" step", () => {
    const all: Stage[] = [{ name: "idle" }, { name: "starting" }, { name: "recording" }, { name: "saving" }, { name: "too_short" }, { name: "mic_error", message: "" }];
    for (const s of all) expect(buttonFor(s)?.caption).not.toMatch(/tap to start/i);
  });
  test("asking for permission and saving keep the button but make it busy (focus stays on it)", () => {
    expect(buttonFor({ name: "starting" })).toMatchObject({ kind: "record", busy: true });
    expect(buttonFor({ name: "saving" })).toMatchObject({ kind: "stop", caption: "Saving your recording", busy: true });
  });
  test("after a refusal or a short take the same button tries again", () => {
    expect(buttonFor({ name: "mic_error", message: "x" })).toMatchObject({ kind: "record", label: "Try again", busy: false });
    expect(buttonFor({ name: "too_short" })).toMatchObject({ kind: "record", label: "Record again" });
  });
  test("no button while a decision is needed or the day is used up", () => {
    expect(buttonFor({ name: "interrupted", take, why: "" })).toBeNull();
    expect(buttonFor({ name: "upload_failed", take, message: "" })).toBeNull();
    expect(buttonFor({ name: "limit", message: "" })).toBeNull();
  });
  test("the lights go down only while recording or saving", () => {
    expect(isLive({ name: "recording" })).toBe(true);
    expect(isLive({ name: "saving" })).toBe(true);
    expect(isLive({ name: "idle" })).toBe(false);
    expect(isLive({ name: "starting" })).toBe(false);
    expect(isLive({ name: "mic_error", message: "" })).toBe(false);
  });
});

describe("after the recorder stops", () => {
  test("under 20 seconds is caught on the device", () => {
    expect(afterStop("button", MIN_SECONDS - 1, 100, MIN_SECONDS)).toEqual({ next: "too_short", why: `That was under ${MIN_SECONDS} seconds, too short to coach.` });
    expect(afterStop("hidden", 5, 100, MIN_SECONDS)).toMatchObject({ next: "too_short", why: expect.stringMatching(/^The recording stopped early\./) });
    expect(afterStop("button", 60, 0, MIN_SECONDS).next).toBe("too_short");
  });
  test("an interruption keeps the take and says why", () => {
    expect(afterStop("hidden", 42, 100, MIN_SECONDS)).toEqual({
      next: "interrupted",
      why: "The recording stopped because you left the page or locked the phone. We kept the 0:42 you recorded.",
    });
    expect(afterStop("mic_lost", 90, 100, MIN_SECONDS)).toMatchObject({ next: "interrupted", why: expect.stringContaining("microphone was taken away") });
  });
  test("a full take by the button or the 3 minute stop uploads", () => {
    expect(afterStop("button", 60, 100, MIN_SECONDS)).toEqual({ next: "upload" });
    expect(afterStop("time", 180, 100, MIN_SECONDS)).toEqual({ next: "upload" });
  });
});

describe("recorder words", () => {
  test("timer format", () => {
    expect(fmt(0)).toBe("0:00");
    expect(fmt(42.9)).toBe("0:42");
    expect(fmt(180)).toBe("3:00");
  });
  test("a blocked microphone gets iPhone and Android steps", () => {
    const m = micMessage({ name: "NotAllowedError" }, { mediaDevices: true, mediaRecorder: true });
    expect(m).toMatch(/iPhone \(Safari\)/);
    expect(m).toMatch(/Android \(Chrome\)/);
    expect(m).toMatch(/Try again/);
  });
  test("no long dashes anywhere in the recorder's words", () => {
    const words = [
      micMessage({ name: "NotAllowedError" }, { mediaDevices: true, mediaRecorder: true }),
      micMessage({}, { mediaDevices: false, mediaRecorder: true }),
      micMessage({}, { mediaDevices: true, mediaRecorder: false }),
      micMessage({ name: "NotReadableError" }, { mediaDevices: true, mediaRecorder: true }),
      afterStop("hidden", 42, 1, MIN_SECONDS),
      afterStop("mic_lost", 4, 1, MIN_SECONDS),
      ...(["idle", "starting", "recording", "saving", "too_short"] as const).map((name) => buttonFor({ name } as Stage)),
    ];
    expect(JSON.stringify(words)).not.toMatch(/[–—]/);
  });
});
