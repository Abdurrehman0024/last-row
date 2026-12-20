// What Home shows under "Your one fix". The lines are the engine's own lecture-grounded fix
// texts (lib/engine/write.ts fallback(), each cited to a lecture timestamp there), so Home
// never invents coaching. The fix changes only when students.current_fix changes, which the
// engine does after the fix lands in two recordings (lib/engine/decide.ts nextFix).
import { fallback } from "./engine/write";
import type { Check } from "./engine/types";

/** "On the next topic, after you say ..." reads as "After you say ..." on the screen for that topic. */
export function forThisTopic(fix: string): string {
  const rest = fix.replace(/^on the next topic,?\s*/i, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * The fix line for Home, or null before the first feedback (there is no fix yet).
 * current_fix null after feedback means everything landed: the harder goal from the lecture.
 */
export function homeFixLine(currentFix: Check | null, hasFeedback: boolean): string | null {
  if (!hasFeedback) return null;
  const line = fallback(currentFix).fix;
  return line ? forThisTopic(line) : forThisTopic(fallback(null).fix);
}
