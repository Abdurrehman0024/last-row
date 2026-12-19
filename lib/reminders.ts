export type ReminderInput = {
  remindersOn: boolean;
  practiceDays: number[]; // 0 = Sunday
  timeZone: string;
  lastPractisedAt: Date | null; // last recording of 45+ seconds
  joinedAt: Date;
  lastRemindedOn: string | null; // YYYY-MM-DD in the student's time zone
  comebackSentAt: Date | null;
};

const localDay = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export function reminderFor(s: ReminderInput, now: Date): "practice" | "comeback" | null {
  const today = localDay(now, s.timeZone);
  if (!s.remindersOn || s.lastRemindedOn === today) return null;

  const lastActive = s.lastPractisedAt ?? s.joinedAt;
  const idleDays = (now.getTime() - lastActive.getTime()) / 86_400_000;
  if (idleDays >= 14) {
    const alreadySent = s.comebackSentAt !== null && s.comebackSentAt > lastActive;
    return alreadySent ? null : "comeback";
  }

  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const doneToday = s.lastPractisedAt !== null && localDay(s.lastPractisedAt, s.timeZone) === today;
  return s.practiceDays.includes(weekday) && !doneToday ? "practice" : null;
}
