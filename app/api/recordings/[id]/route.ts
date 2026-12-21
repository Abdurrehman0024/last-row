import { createAdminClient } from "@/lib/supabase/admin";
import { deleteRecording } from "@/lib/recordings/library";
import { reply, requireStudent, serverError } from "@/lib/recordings/route-helpers";

// Step 17: delete one of your own recordings (its audio file and its row).
export async function DELETE(_request: Request, ctx: RouteContext<"/api/recordings/[id]">) {
  const auth = await requireStudent();
  if (auth.response) return auth.response;
  const { studentId } = auth;
  const { id } = await ctx.params;
  try {
    return reply(await deleteRecording(createAdminClient(), studentId, id));
  } catch (e) {
    return serverError("deleting a recording", e, { studentId, recordingId: id });
  }
}
