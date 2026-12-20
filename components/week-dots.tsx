import { WEEKLY_GOAL } from "@/lib/recordings/rules";
import { cn } from "@/lib/utils";

/** "2/3 this week" as three dots. Filled vs outlined, plus the number, so colour isn't the only cue. */
export function WeekDots({ done }: { done: number }) {
  const shown = Math.min(done, WEEKLY_GOAL);
  return (
    <p className="flex items-center gap-2.5 text-sm font-medium">
      <span className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: WEEKLY_GOAL }, (_, i) => (
          <span key={i} className={cn("size-2.5 rounded-full", i < shown ? "bg-text" : "border-[1.5px] border-control")} />
        ))}
      </span>
      <span className="sr-only">Practice this week: </span>
      <span className="tabular-nums">
        {shown}/{WEEKLY_GOAL} this week
      </span>
    </p>
  );
}
