import { NextResponse } from "next/server";
import { ClientReport, describeClientReport } from "@/lib/client-report";
import { report, type Area } from "@/lib/log";
import { currentStudentId } from "@/lib/recordings/route-helpers";

const AREA: Record<ClientReport["kind"], Area> = {
  upload_failed: "upload",
  page_error: "page",
  chat_unreachable: "chat",
  feedback_unreachable: "recording",
};

// Problems only the phone can see, into the same event log as server failures (lib/log.ts).
// Logged-in students only, and only the fixed shapes in lib/client-report.ts, so nobody can
// write free text into the log. The answer is always 204: the phone never waits on it.
export async function POST(request: Request) {
  const studentId = await currentStudentId();
  if (!studentId) return new NextResponse(null, { status: 204 });
  const parsed = ClientReport.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 204 });
  const r = parsed.data;
  await report({
    level: "warn",
    area: AREA[r.kind],
    message: describeClientReport(r),
    kind: r.offline ? "down" : undefined,
    studentId,
    recordingId: "recordingId" in r ? r.recordingId : null,
    details: { source: "phone", report: r.kind, ...("step" in r ? { step: r.step } : {}), ...("status" in r ? { status: r.status } : {}), ...("digest" in r ? { digest: r.digest } : {}) },
  });
  return new NextResponse(null, { status: 204 });
}
