import { expect, test } from "vitest";
import { reminderFor, type ReminderInput } from "../lib/reminders";

const now = new Date("2026-12-21T14:00:00Z"); // Monday, 7 pm in Lahore
const base: ReminderInput = {
  remindersOn: true, practiceDays: [1, 3, 5], timeZone: "Asia/Karachi",
  lastPractisedAt: new Date("2026-12-18T10:00:00Z"), joinedAt: new Date("2026-12-10T10:00:00Z"),
  lastRemindedOn: null, comebackSentAt: null,
};

test("missed practice day gets one email", () => {
  expect(reminderFor(base, now)).toBe("practice");
  expect(reminderFor({ ...base, lastRemindedOn: "2026-12-21" }, now)).toBeNull();
});
test("already practised today gets nothing", () =>
  expect(reminderFor({ ...base, lastPractisedAt: new Date("2026-12-21T05:00:00Z") }, now)).toBeNull());
test("not a practice day gets nothing", () =>
  expect(reminderFor({ ...base, practiceDays: [2] }, now)).toBeNull());
test("unsubscribed gets nothing", () =>
  expect(reminderFor({ ...base, remindersOn: false }, now)).toBeNull());
test("two idle weeks gets one come-back email, then silence", () => {
  const idle = { ...base, lastPractisedAt: new Date("2026-12-01T10:00:00Z") };
  expect(reminderFor(idle, now)).toBe("comeback");
  expect(reminderFor({ ...idle, comebackSentAt: new Date("2026-12-16T14:00:00Z") }, now)).toBeNull();
});
