import { createAdminClient } from "@/lib/supabase/admin";
import { CLIPS_BUCKET, clipFile } from "@/lib/clips";
import { reply, requireStudent, serverError } from "@/lib/recordings/route-helpers";

// "Hear Waqas do it": a signed URL for one lecture clip, made on demand, living 10 minutes.
// Logged-in students only, and only the clips the feedback screen shows (content/clips.json).
// The bucket is private, so the lecture audio is never reachable without this.
export async function GET(_request: Request, ctx: RouteContext<"/api/clips/[id]/audio">) {
  const auth = await requireStudent();
  if (auth.response) return auth.response;
  const { studentId } = auth;
  const { id } = await ctx.params;
  const file = clipFile(id);
  if (!file) return reply({ status: 404, body: { error: "not_found" } });
  try {
    const { data, error } = await createAdminClient().storage.from(CLIPS_BUCKET).createSignedUrl(file, 600);
    if (error || !data) throw error ?? new Error("signed clip url failed");
    return reply({ status: 200, body: { url: data.signedUrl } });
  } catch (e) {
    return serverError("opening a lecture clip", e, { studentId });
  }
}
