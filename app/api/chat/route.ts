import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { askJson } from "@/lib/llm";
import { chatTurn, supabaseChatStore } from "@/lib/chat/service";
import { currentStudentId, notLoggedIn, reply, serverError } from "@/lib/recordings/route-helpers";

// One answer is one or two language-model calls (a retry when a check fails).
export const maxDuration = 60;

// Step 15: login, consent, the daily limit, then the lecture-only assistant. Saved with the
// secret-key client because students can only read chat_messages.
export async function POST(request: Request) {
  const studentId = await currentStudentId();
  if (!studentId) return notLoggedIn();
  try {
    const body = await request.json().catch(() => ({}));
    await ensureStudentRow(studentId);
    return reply(await chatTurn({ store: supabaseChatStore(createAdminClient()), askJson }, studentId, body));
  } catch (e) {
    return serverError("chat", e);
  }
}
