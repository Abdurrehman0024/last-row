import { createAdminClient } from "@/lib/supabase/admin";
import { renewUploadUrl } from "@/lib/recordings/service";
import { reply, requireStudent, serverError } from "@/lib/recordings/route-helpers";

// A fresh signed upload URL for retrying an upload of a recording that was already created.
export async function POST(_request: Request, ctx: RouteContext<"/api/recordings/[id]/upload-url">) {
  const auth = await requireStudent("upload");
  if (auth.response) return auth.response;
  const { studentId } = auth;
  const { id } = await ctx.params;
  try {
    return reply(await renewUploadUrl(createAdminClient(), studentId, id));
  } catch (e) {
    return serverError("renewing the upload link for a recording", e, { context: "upload", studentId, recordingId: id });
  }
}
