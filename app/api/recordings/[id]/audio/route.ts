import { createAdminClient } from "@/lib/supabase/admin";
import { audioUrl } from "@/lib/recordings/library";
import { reply, requireStudent, serverError } from "@/lib/recordings/route-helpers";

// Step 17: play one of your own recordings. The bucket is private; this hands back a signed URL
// that lives 10 minutes, made on demand, only for the owner (anyone else gets a plain 404).
export async function GET(_request: Request, ctx: RouteContext<"/api/recordings/[id]/audio">) {
  const auth = await requireStudent();
  if (auth.response) return auth.response;
  const { studentId } = auth;
  const { id } = await ctx.params;
  try {
    return reply(await audioUrl(createAdminClient(), studentId, id));
  } catch (e) {
    return serverError("opening a recording to play it", e, { studentId, recordingId: id });
  }
}
