import { createAdminClient } from "@/lib/supabase/admin";
import { processRecording } from "@/lib/recordings/service";
import { reply, requireStudent, serverError } from "@/lib/recordings/route-helpers";

// Transcription plus two language-model calls take well under a minute; allow two.
export const maxDuration = 120;

// Step 11: claim the recording, transcribe it, run the same coach() the terminal uses, save.
export async function POST(_request: Request, ctx: RouteContext<"/api/recordings/[id]/process">) {
  const auth = await requireStudent();
  if (auth.response) return auth.response;
  const { studentId } = auth;
  const { id } = await ctx.params;
  try {
    return reply(await processRecording({ db: createAdminClient() }, studentId, id));
  } catch (e) {
    return serverError("starting feedback for a recording", e, { studentId, recordingId: id });
  }
}
