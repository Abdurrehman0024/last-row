import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { createRecording } from "@/lib/recordings/service";
import { deleteAllRecordings } from "@/lib/recordings/library";
import { reply, requireStudent, serverError } from "@/lib/recordings/route-helpers";

// Step 10: check login and the daily limit, create the row, return a signed upload URL.
// The phone then uploads straight to storage; the audio never passes through this server.
export async function POST(request: Request) {
  const auth = await requireStudent("upload");
  if (auth.response) return auth.response;
  const { studentId } = auth;
  try {
    const body = (await request.json().catch(() => ({}))) as { mimeType?: unknown };
    await ensureStudentRow(studentId);
    return reply(await createRecording(createAdminClient(), studentId, body.mimeType));
  } catch (e) {
    return serverError("creating a recording", e, { context: "upload", studentId });
  }
}

// Step 17: "Delete my recordings". Every audio file in your own folder and every recordings
// row, and the one fix starts fresh. Only ever the logged-in student's own.
export async function DELETE() {
  const auth = await requireStudent();
  if (auth.response) return auth.response;
  const { studentId } = auth;
  try {
    return reply(await deleteAllRecordings(createAdminClient(), studentId));
  } catch (e) {
    return serverError("deleting all recordings", e, { studentId });
  }
}
