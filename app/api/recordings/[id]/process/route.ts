import { createAdminClient } from "@/lib/supabase/admin";
import { processRecording } from "@/lib/recordings/service";
import { currentStudentId, notLoggedIn, reply, serverError } from "@/lib/recordings/route-helpers";

// Transcription plus two language-model calls take well under a minute; allow two.
export const maxDuration = 120;

// Step 11: claim the recording, transcribe it, run the same coach() the terminal uses, save.
export async function POST(_request: Request, ctx: RouteContext<"/api/recordings/[id]/process">) {
  const studentId = await currentStudentId();
  if (!studentId) return notLoggedIn();
  const { id } = await ctx.params;
  try {
    return reply(await processRecording({ db: createAdminClient() }, studentId, id));
  } catch (e) {
    return serverError("process recording", e);
  }
}
