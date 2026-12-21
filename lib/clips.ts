// "Hear Waqas do it": the lecture clip for the fix a student just got. The clips are cut from the
// lecture video, verified, and kept in the private Supabase bucket "clips" (scripts/make-clips.ts,
// scripts/setup-clips-bucket.ts); content/clips.json lists them with their lecture times.
// Code picks the clip by the fix: no model is involved. Pure: safe for the server and tests.
import manifest from "../content/clips.json";
import type { FixKey } from "./assistant/teach";

export const CLIPS_BUCKET = "clips";

type ManifestClip = { id: string; fix: string; file: string; lectureTime: string; duration: number; title: string; primary: boolean };

/** What the feedback screen needs to show one clip (no file path, no transcript text). */
export type ClipInfo = { id: string; title: string; lectureTime: string; seconds: number };

const CLIPS = manifest as ManifestClip[];

/** The main clip for a fix, or null. Vocal variety is hidden (lib/engine/decide.ts), so its clip never shows. */
export function clipFor(fix: FixKey): ClipInfo | null {
  const c = CLIPS.find((x) => x.fix === fix && x.primary);
  return c ? { id: c.id, title: c.title, lectureTime: c.lectureTime, seconds: Math.round(c.duration) } : null;
}

export const clipsByFix = (): Record<FixKey, ClipInfo | null> => ({
  structure: clipFor("structure"),
  pauses: clipFor("pauses"),
  none: clipFor("none"),
});

/** The file in the bucket for a clip id. Only clips the feedback screen can show are served. */
export function clipFile(id: string): string | null {
  const shown = new Set((["structure", "pauses", "none"] as FixKey[]).map((f) => clipFor(f)?.id));
  const c = CLIPS.find((x) => x.id === id);
  return c && shown.has(c.id) ? c.file : null;
}
