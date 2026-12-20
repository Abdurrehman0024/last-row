// Pure validation for the Welcome form (Step 13), shared by the page and its server action.
import { safeTimeZone } from "./recordings/rules";

export const PRACTICE_DAY_COUNT = 3;
export const JOB_MAX = 80;

/** Monday first, as people plan a week. Values match students.practice_days (0 = Sunday). */
export const WEEK = [
  { value: 1, short: "Mo", name: "Monday" },
  { value: 2, short: "Tu", name: "Tuesday" },
  { value: 3, short: "We", name: "Wednesday" },
  { value: 4, short: "Th", name: "Thursday" },
  { value: 5, short: "Fr", name: "Friday" },
  { value: 6, short: "Sa", name: "Saturday" },
  { value: 0, short: "Su", name: "Sunday" },
] as const;

export type WelcomeInput = { job: unknown; days: unknown[]; timeZone: unknown; consent: unknown };
export type WelcomeErrors = Partial<Record<"job" | "days" | "consent", string>>;
export type WelcomeValues = { job: string; practice_days: number[]; time_zone: string };

export function parseWelcome(input: WelcomeInput): { ok: true; values: WelcomeValues } | { ok: false; errors: WelcomeErrors } {
  const errors: WelcomeErrors = {};
  const job = typeof input.job === "string" ? input.job.trim().replace(/\s+/g, " ") : "";
  if (!job) errors.job = "Tell us what you do, in a few words.";
  else if (job.length > JOB_MAX) errors.job = `Keep it under ${JOB_MAX} characters.`;

  const days = [...new Set(input.days.map((d) => Number(d)))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (days.length !== PRACTICE_DAY_COUNT || days.length !== input.days.length)
    errors.days = `Pick exactly ${PRACTICE_DAY_COUNT} days.`;

  if (input.consent !== "on" && input.consent !== true)
    errors.consent = "Last Row needs to store your recordings to coach you. Tick the box to continue.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    values: {
      job,
      practice_days: days.sort((a, b) => a - b),
      time_zone: safeTimeZone(typeof input.timeZone === "string" ? input.timeZone : null),
    },
  };
}
