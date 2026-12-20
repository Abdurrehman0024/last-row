import { createAdminClient } from "@/lib/supabase/admin";
import { markHelpful, supabaseChatStore } from "@/lib/chat/service";
import { currentStudentId, notLoggedIn, reply, serverError } from "@/lib/recordings/route-helpers";

// Step 15: the Helpful toggle. Only on the student's own message; another student's looks missing.
export async function POST(request: Request, ctx: RouteContext<"/api/chat/[id]/helpful">) {
  const studentId = await currentStudentId();
  if (!studentId) return notLoggedIn();
  const { id } = await ctx.params;
  try {
    const body = await request.json().catch(() => ({}));
    return reply(await markHelpful(supabaseChatStore(createAdminClient()), studentId, id, body));
  } catch (e) {
    return serverError("chat helpful", e);
  }
}
