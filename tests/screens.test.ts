// Steps 12–13: pure logic behind the screens.
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test } from "vitest";
import topics from "../content/topics.json";
import {
  ALL_TOPICS,
  PRACTICE_SECONDS,
  countsAsPractice,
  pickTopic,
  practiceDaysThisWeek,
  startOfLocalWeek,
} from "../lib/recordings/rules";
import { createRecording, homeSummary } from "../lib/recordings/service";
import { loadCards } from "../lib/assistant/cards";
import { quotesFor } from "../lib/assistant/teach";
import { noDashes, quoteParts, tidyDots } from "../lib/ui/plain-text";
import { parseWelcome } from "../lib/welcome";

describe("no long dashes in model text, at display time", () => {
  test("a spaced em dash becomes a comma", () =>
    expect(noDashes("You opened a loop — that helped them follow.")).toBe("You opened a loop, that helped them follow."));
  test("an unspaced em dash and an en dash too", () => {
    expect(noDashes("one point—then pause")).toBe("one point, then pause");
    expect(noDashes("one point – then pause")).toBe("one point, then pause");
  });
  test("a dash before a new sentence becomes a full stop", () =>
    expect(noDashes("You said it well — Next time, pause.")).toBe("You said it well. Next time, pause."));
  test("\"I\" after a dash stays in the sentence", () =>
    expect(noDashes("Good pause — I could tell it was planned.")).toBe("Good pause, I could tell it was planned."));
  test("number ranges read as words", () => expect(noDashes("Speak for 1–3 minutes.")).toBe("Speak for 1 to 3 minutes."));
  test("no stray commas at the ends or before punctuation", () => {
    expect(noDashes("— Start here —")).toBe("Start here");
    expect(noDashes("Pause —.")).toBe("Pause.");
  });
  test("text without dashes is unchanged, hyphens included", () => {
    const s = 'You said "Here are the two reasons", which helped. A well-timed pause.';
    expect(noDashes(s)).toBe(s);
  });
});

describe("the student's quoted words are found for display", () => {
  test("straight and curly quotes", () => {
    expect(quoteParts('You said "Here are two reasons", nice.')).toEqual([
      { text: "You said ", quoted: false },
      { text: "Here are two reasons", quoted: true },
      { text: ", nice.", quoted: false },
    ]);
    expect(quoteParts("You said “number one” clearly.").filter((p) => p.quoted)).toEqual([{ text: "number one", quoted: true }]);
  });
  test("no quotes, one plain part", () => expect(quoteParts("Plain.")).toEqual([{ text: "Plain.", quoted: false }]));
});

describe("broken dots become a proper ellipsis", () => {
  test.each([
    ["Number one .. Number two ..", "Number one… Number two…"],
    ["Number one . Number two . and then end it.", "Number one… Number two… and then end it."],
    ["Number one ... Number two ... and then end it.", "Number one… Number two… and then end it."],
    ["Number one...Number two", "Number one… Number two"],
    ["not certainty. ... Authority", "not certainty… Authority"],
  ])("%s", (bad, good) => {
    expect(tidyDots(bad)).toBe(good);
    expect(noDashes(bad)).toBe(good);
  });
  test("normal text is unchanged", () => {
    for (const s of ["One point. Then the next.", "It took 1.5 hours.", "First.\n\nSecond."]) expect(tidyDots(s)).toBe(s);
  });
  test("the lecture content has none", () => {
    for (const f of ["cards.md", "rules.md", "clips.json", "topics.json"]) expect(readFileSync(`content/${f}`, "utf8"), f).not.toMatch(/\.\.|\w \.(\s|")/);
  });
});

describe("Home's one fix is the latest feedback's own words", () => {
  const db = (latest: unknown) => {
    const query = (columns: string) => {
      const q = {
        eq: () => q, gte: () => q, order: () => q, limit: () => q,
        maybeSingle: async () => ({ data: columns === "feedback, fix" ? latest : { time_zone: null, consented_at: "x" }, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok),
      };
      return q;
    };
    return { from: () => ({ select: query }) } as unknown as SupabaseClient;
  };
  test("no recording yet: no fix", async () => expect((await homeSummary(db(null), "s1")).latestFix).toBeNull());
  test("word for word, with the check that picks Waqas's line", async () => {
    const fix = "On the next topic, say how many points you have.";
    expect((await homeSummary(db({ feedback: { win: "w", gap: "g", fix }, fix: "structure" }), "s1")).latestFix).toEqual({ text: fix, check: "structure" });
  });
  test("How Waqas says it comes from the cards", () =>
    expect(quotesFor(loadCards(), "structure")[0].quote).toBe("I have two opinions on this thing. Let me go step by step. Number one… Number two… and then end it."));
});

describe("Welcome form", () => {
  const ok = { job: "  nurse  ", days: ["1", "3", "5"], timeZone: "Europe/London", consent: "on" };
  test("valid input is cleaned", () =>
    expect(parseWelcome(ok)).toEqual({ ok: true, values: { job: "nurse", practice_days: [1, 3, 5], time_zone: "Europe/London" } }));
  test("exactly three days", () => {
    for (const days of [[], ["1", "3"], ["1", "3", "5", "6"], ["1", "1", "3"], ["1", "3", "9"]]) {
      const r = parseWelcome({ ...ok, days });
      expect(r.ok, JSON.stringify(days)).toBe(false);
    }
  });
  test("consent is required", () => {
    const r = parseWelcome({ ...ok, consent: null });
    expect(r.ok === false && r.errors.consent).toBeTruthy();
  });
  test("job is required and short", () => {
    expect(parseWelcome({ ...ok, job: "   " }).ok).toBe(false);
    expect(parseWelcome({ ...ok, job: "x".repeat(81) }).ok).toBe(false);
  });
  test("a bad time zone falls back to the default", () => {
    const r = parseWelcome({ ...ok, timeZone: "Mars/Olympus" });
    expect(r.ok && r.values.time_zone).toBe("Asia/Karachi");
  });
});

describe("topic rotation: no repeat until all are seen", () => {
  test("uses every approved and draft topic, approved first", () => {
    expect(ALL_TOPICS.length).toBe(topics.approvedInLecture.length + topics.draftsForWaqas.length);
    expect(pickTopic([])).toBe(topics.approvedInLecture[0]);
  });
  test("walks through all topics once before any repeats", () => {
    const seen: string[] = [];
    for (let i = 0; i < ALL_TOPICS.length; i++) seen.push(pickTopic(seen));
    expect(new Set(seen).size).toBe(ALL_TOPICS.length);
    // Round two starts again from the top.
    expect(pickTopic(seen)).toBe(ALL_TOPICS[0]);
  });
  test("a topic seen out of order is skipped, and unknown topics are ignored", () => {
    expect(pickTopic([ALL_TOPICS[0], ALL_TOPICS[2], "An old retired topic"])).toBe(ALL_TOPICS[1]);
  });
});

describe("weekly progress", () => {
  const tz = "Asia/Karachi";
  const now = new Date("2026-12-23T12:00:00+05:00"); // Wednesday
  const rec = (created_at: string, seconds: number, status = "done") => ({ status, seconds, created_at });

  test("45 seconds or more with feedback counts; a 30-second talk gets feedback but doesn't count", () => {
    expect(countsAsPractice(rec("x", PRACTICE_SECONDS))).toBe(true);
    expect(countsAsPractice(rec("x", 30))).toBe(false);
    expect(countsAsPractice(rec("x", 120, "needs_retake"))).toBe(false);
    expect(countsAsPractice({ status: "done", seconds: "61.2" })).toBe(true); // numeric from Postgres
    expect(practiceDaysThisWeek([rec("2026-12-22T10:00:00+05:00", 30)], now, tz)).toBe(0);
    expect(practiceDaysThisWeek([rec("2026-12-22T10:00:00+05:00", 61)], now, tz)).toBe(1);
  });
  test("counts days, not recordings", () => {
    const r = [rec("2026-12-21T09:00:00+05:00", 60), rec("2026-12-21T20:00:00+05:00", 60), rec("2026-12-23T08:00:00+05:00", 90)];
    expect(practiceDaysThisWeek(r, now, tz)).toBe(2);
  });
  test("the week starts Monday 00:00 in the student's own time zone", () => {
    expect(startOfLocalWeek(now, tz).toISOString()).toBe("2026-12-20T19:00:00.000Z"); // Mon 00:00 in Karachi
    // Sunday 23:30 Karachi time is last week, even though it is still Sunday evening in UTC terms too.
    expect(practiceDaysThisWeek([rec("2026-12-20T23:30:00+05:00", 60)], now, tz)).toBe(0);
    expect(practiceDaysThisWeek([rec("2026-12-21T00:10:00+05:00", 60)], now, tz)).toBe(1);
  });
  test("resets on the right day for a student in another time zone", () => {
    // 2026-12-21 03:00 UTC is already Monday in Karachi (08:00) but still Sunday in Los Angeles (19:00).
    const instant = new Date("2026-12-21T03:00:00Z");
    const sundayTalk = [rec("2026-12-20T20:00:00Z", 60)]; // Sun in LA (12:00), Mon 01:00 in Karachi
    expect(practiceDaysThisWeek(sundayTalk, instant, "America/Los_Angeles")).toBe(1); // LA week still running
    expect(practiceDaysThisWeek(sundayTalk, instant, "Asia/Karachi")).toBe(1); // Karachi: it was Monday
    const lastWeekForKarachi = [rec("2026-12-20T18:00:00Z", 60)]; // Sun 23:00 Karachi, Sun 10:00 LA
    expect(practiceDaysThisWeek(lastWeekForKarachi, instant, "Asia/Karachi")).toBe(0); // new week began
    expect(practiceDaysThisWeek(lastWeekForKarachi, instant, "America/Los_Angeles")).toBe(1); // not yet for LA
    expect(startOfLocalWeek(instant, "America/Los_Angeles").toISOString()).toBe("2026-12-14T08:00:00.000Z");
    // Auckland in summer (UTC+13): Monday begins on Sunday 11:00 UTC.
    expect(startOfLocalWeek(new Date("2026-12-20T11:30:00Z"), "Pacific/Auckland").toISOString()).toBe("2026-12-20T11:00:00.000Z");
  });
  test("a week across a daylight-saving change still starts at local midnight", () => {
    // London moves to summer time on Sunday 2027-03-28; the next week starts Mon 00:00 BST = Sun 23:00 UTC.
    expect(startOfLocalWeek(new Date("2027-03-30T12:00:00Z"), "Europe/London").toISOString()).toBe("2027-03-28T23:00:00.000Z");
  });
});

describe("colour contrast of every text pair the screens use (WCAG AA)", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const token = (name: string) => {
    const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
    if (!m) throw new Error(`token ${name} missing`);
    return m[1];
  };
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(token(a)), lum(token(b))].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  // [foreground, background, minimum]. 4.5 for text, 3 for control edges and the progress dots.
  const PAIRS: [string, string, number][] = [
    ["text", "bg", 4.5], ["muted", "bg", 4.5], ["subtle", "bg", 4.5],
    ["text", "surface", 4.5], ["muted", "surface", 4.5], ["subtle", "surface", 4.5],
    ["text", "surface-2", 4.5], ["muted", "surface-2", 4.5],
    ["text", "bg-dim", 4.5], ["muted", "bg-dim", 4.5], ["dim-muted", "bg-dim", 4.5], ["dim-subtle", "bg-dim", 4.5],
    ["dim-muted", "surface", 4.5],
    ["bg", "text", 4.5], // primary button label
    ["surface", "lit-text", 4.5], // primary button on the feedback screen
    ["on-amber", "amber", 4.5], // "Your one fix" text on amber
    ["amber", "surface", 4.5], ["amber", "bg", 4.5], // amber eyebrow on Home's fix card
    ["lit-text", "lit", 4.5], ["lit-muted", "lit", 4.5], ["lit-text", "lit-surface", 4.5], ["lit-muted", "lit-surface", 4.5],
    ["control", "bg", 3], ["control", "surface", 3], // input and checkbox edges
    ["amber", "bg-dim", 3], ["amber", "lit", 3], // record and stop buttons against their screens
  ];
  test.each(PAIRS)("%s on %s ≥ %s:1", (fg, bg, min) => {
    const r = ratio(fg, bg);
    console.log(`contrast ${fg.padEnd(11)} on ${bg.padEnd(12)} ${token(fg)} / ${token(bg)} = ${r.toFixed(2)}:1 (min ${min})`);
    expect(r).toBeGreaterThanOrEqual(min);
  });
});

describe("nobody can record before giving consent (server side)", () => {
  // A fake database that answers the student lookup and records any write.
  const fakeDb = (consented_at: string | null) => {
    const writes: string[] = [];
    const db = {
      from: (table: string) => ({
        select: () => {
          const q = {
            eq: () => q,
            gte: () => Promise.resolve({ count: 0, error: null }),
            maybeSingle: async () => ({ data: { time_zone: "Asia/Karachi", current_fix: null, times_landed: 0, consented_at }, error: null }),
            then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
          };
          return q;
        },
        insert: () => (writes.push(`insert ${table}`), Promise.resolve({ error: null })),
        delete: () => ({ eq: () => (writes.push(`delete ${table}`), Promise.resolve({ error: null })) }),
      }),
      storage: { from: () => ({ createSignedUploadUrl: async () => (writes.push("signed url"), { data: { token: "t" }, error: null }) }) },
    };
    return { db: db as unknown as SupabaseClient, writes };
  };

  test("POST /api/recordings logic refuses without consent and writes nothing", async () => {
    const { db, writes } = fakeDb(null);
    const r = await createRecording(db, "student-1", "audio/mp4");
    expect(r.status).toBe(403);
    expect(r.body.error).toBe("no_consent");
    expect(writes).toEqual([]);
  });
  test("with consent it creates the row and a signed upload URL", async () => {
    const { db, writes } = fakeDb("2026-12-20T10:00:00Z");
    const r = await createRecording(db, "student-1", "audio/mp4");
    expect(r.status).toBe(201);
    expect(r.body.topic).toBe(ALL_TOPICS[0]);
    expect(writes).toEqual(["insert recordings", "signed url"]);
  });
});
