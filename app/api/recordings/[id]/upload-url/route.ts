import { createAdminClient } from "@/lib/supabase/admin";
import { renewUploadUrl } from "@/lib/recordings/service";
import { currentStudentId, notLoggedIn, reply, serverError } from "@/lib/recordings/route-helpers";

// A fresh signed upload URL for retrying an upload of a recording that was already created.
export async function POST(_request: Request, ctx: RouteContext<"/api/recordings/[id]/upload-url">) {
  const studentId = await currentStudentId();
  if (!studentId) return notLoggedIn();
  const { id } = await ctx.params;
  try {
    return reply(await renewUploadUrl(createAdminClient(), studentId, id));
  } catch (e) {
    return serverError("renew upload url", e);
  }
}
