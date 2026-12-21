import { createAdminClient } from "@/lib/supabase/admin";
import { markHelpful, supabaseChatStore } from "@/lib/chat/service";
import { reply, requireStudent, serverError } from "@/lib/recordings/route-helpers";

// Step 15: the Helpful toggle. Only on the student's own message; another student's looks missing.
export async function POST(request: Request, ctx: RouteContext<"/api/chat/[id]/helpful">) {
  const auth = await requireStudent();
  if (auth.response) return auth.response;
  const { studentId } = auth;
  const { id } = await ctx.params;
  try {
    const body = await request.json().catch(() => ({}));
    return reply(await markHelpful(supabaseChatStore(createAdminClient()), studentId, id, body));
  } catch (e) {
    return serverError("saving a Helpful mark", e, { studentId });
  }
}
