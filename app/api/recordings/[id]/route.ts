import { createAdminClient } from "@/lib/supabase/admin";
import { deleteRecording } from "@/lib/recordings/library";
import { currentStudentId, notLoggedIn, reply, serverError } from "@/lib/recordings/route-helpers";

// Step 17: delete one of your own recordings (its audio file and its row).
export async function DELETE(_request: Request, ctx: RouteContext<"/api/recordings/[id]">) {
  const studentId = await currentStudentId();
  if (!studentId) return notLoggedIn();
  const { id } = await ctx.params;
  try {
    return reply(await deleteRecording(createAdminClient(), studentId, id));
  } catch (e) {
    return serverError("delete recording", e);
  }
}
