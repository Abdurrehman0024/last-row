import { describe, expect, test } from "vitest";
import topics from "../content/topics.json";
import {
  audioPath,
  canClaim,
  extensionFor,
  localDay,
  retakeMessage,
  safeTimeZone,
  startOfLocalDay,
  topicFor,
} from "../lib/recordings/rules";

describe("mime type → file extension", () => {
  test("Chrome/Android webm (with codecs)", () => {
    expect(extensionFor("audio/webm;codecs=opus")).toBe("webm");
    expect(extensionFor("audio/webm")).toBe("webm");
  });
  test("Safari/iPhone mp4 audio", () => {
    expect(extensionFor("audio/mp4")).toBe("m4a");
    expect(extensionFor("audio/mp4; codecs=mp4a.40.2")).toBe("m4a");
    expect(extensionFor("audio/x-m4a")).toBe("m4a");
  });
  test("anything else is refused", () => {
    expect(extensionFor("")).toBeNull();
    expect(extensionFor("audio/ogg")).toBeNull();
    expect(extensionFor("text/html")).toBeNull();
  });
  test("storage path is <student>/<recording>.<ext>", () => {
    expect(audioPath("s1", "r1", "webm")).toBe("s1/r1.webm");
  });
});

describe("claim rules (mirror of claim_recording in SQL)", () => {
  const now = new Date("2026-12-20T10:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  test("created and failed can be claimed", () => {
    expect(canClaim({ status: "created", processing_started_at: null }, now)).toBe(true);
    expect(canClaim({ status: "failed", processing_started_at: ago(10) }, now)).toBe(true);
  });
  test("processing: refused when fresh, taken over after 3 minutes", () => {
    expect(canClaim({ status: "processing", processing_started_at: ago(1) }, now)).toBe(false);
    expect(canClaim({ status: "processing", processing_started_at: ago(3) }, now)).toBe(false);
    expect(canClaim({ status: "processing", processing_started_at: ago(4) }, now)).toBe(true);
  });
  test("finished recordings are never claimed again", () => {
    expect(canClaim({ status: "done", processing_started_at: ago(60) }, now)).toBe(false);
    expect(canClaim({ status: "needs_retake", processing_started_at: ago(60) }, now)).toBe(false);
  });
});

describe("retake reasons in plain words", () => {
  test.each(["too_short", "not_english", "too_little_speech", "unclear_audio"])("%s has its own sentence", (r) => {
    const msg = retakeMessage(r);
    expect(msg).not.toContain("_");
    expect(msg).not.toBe(retakeMessage("something_new"));
  });
  test("unknown or missing reason still reads fine", () => {
    expect(retakeMessage(null)).toMatch(/record it again/);
    expect(retakeMessage("something_new")).toMatch(/record it again/);
  });
});

describe("daily limit day boundary in the student's time zone", () => {
  test("Karachi (UTC+5): local midnight is 19:00 UTC the day before", () => {
    // 2026-12-20 00:30 in Karachi = 2026-12-19 19:30 UTC
    const now = new Date("2026-12-19T19:30:00Z");
    expect(localDay(now, "Asia/Karachi")).toBe("2026-12-20");
    expect(startOfLocalDay(now, "Asia/Karachi").toISOString()).toBe("2026-12-19T19:00:00.000Z");
  });
  test("one minute before local midnight still counts as the previous day", () => {
    const now = new Date("2026-12-19T18:59:00Z"); // 23:59 in Karachi
    expect(localDay(now, "Asia/Karachi")).toBe("2026-12-19");
    expect(startOfLocalDay(now, "Asia/Karachi").toISOString()).toBe("2026-12-18T19:00:00.000Z");
  });
  test("a recording at 23:59 UTC is 'tomorrow' in Karachi but 'today' in London", () => {
    const now = new Date("2026-12-20T23:59:00Z");
    expect(localDay(now, "Asia/Karachi")).toBe("2026-12-21");
    expect(localDay(now, "Europe/London")).toBe("2026-12-20");
  });
  test("zones behind UTC and DST days", () => {
    expect(startOfLocalDay(new Date("2026-12-20T03:00:00Z"), "America/New_York").toISOString()).toBe(
      "2026-12-19T05:00:00.000Z",
    );
    // US DST starts 2026-03-08 at 02:00; that day's midnight is still EST (UTC-5).
    expect(startOfLocalDay(new Date("2026-03-08T20:00:00Z"), "America/New_York").toISOString()).toBe(
      "2026-03-08T05:00:00.000Z",
    );
    // Day after: EDT (UTC-4).
    expect(startOfLocalDay(new Date("2026-03-09T20:00:00Z"), "America/New_York").toISOString()).toBe(
      "2026-03-09T04:00:00.000Z",
    );
  });
  test("missing or invalid zone falls back to Asia/Karachi", () => {
    expect(safeTimeZone(null)).toBe("Asia/Karachi");
    expect(safeTimeZone("Not/AZone")).toBe("Asia/Karachi");
    expect(safeTimeZone("Europe/London")).toBe("Europe/London");
  });
});

describe("today's topic", () => {
  test("comes from the lecture-approved list and is the same all local day", () => {
    const morning = topicFor(new Date("2026-12-20T00:30:00+05:00"), "Asia/Karachi");
    const night = topicFor(new Date("2026-12-20T23:30:00+05:00"), "Asia/Karachi");
    expect(topics.approvedInLecture).toContain(morning);
    expect(night).toBe(morning);
  });
  test("rotates day to day", () => {
    const a = topicFor(new Date("2026-12-20T12:00:00+05:00"), "Asia/Karachi");
    const b = topicFor(new Date("2026-12-21T12:00:00+05:00"), "Asia/Karachi");
    expect(b).not.toBe(a);
  });
});
