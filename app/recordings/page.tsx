import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Screen } from "@/components/screen";
import { PageHeader } from "@/components/page-header";
import { PlayRecording } from "@/components/play-recording";
import { DeleteRecordings } from "@/components/delete-recordings";
import { createClient } from "@/lib/supabase/server";
import { isAuthTrouble } from "@/lib/failures";
import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { firstVsLatest, formatWhen, listRecordings, statusLabel, type LibraryRow } from "@/lib/recordings/library";
import { forThisTopic } from "@/lib/home";
import { noDashes } from "@/lib/ui/plain-text";

export default function RecordingsPage() {
  return (
    <Suspense
      fallback={
        <Screen>
          <p className="sr-only" role="status">
            Loading your recordings
          </p>
        </Screen>
      }
    >
      <Recordings />
    </Suspense>
  );
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const duration = (r: LibraryRow) => (Number(r.seconds ?? 0) > 0 ? fmt(Number(r.seconds)) : null);
const fixLine = (r: LibraryRow) => (r.status === "done" && r.feedback?.fix ? noDashes(forThisTopic(r.feedback.fix)) : null);

async function Recordings() {
  // Per-request: the auth check reads the clock, which can't happen while prerendering.
  await connection();
  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.getUser();
  // Supabase unreachable is not "signed out": show "This page didn't load" (Try again), not the login screen.
  if (authError && isAuthTrouble(authError)) throw authError;
  const user = data.user;
  if (!user) redirect("/login");

  await ensureStudentRow(user.id);
  const db = createAdminClient();
  const [{ data: student }, rows] = await Promise.all([
    db.from("students").select("consented_at, time_zone").eq("id", user.id).maybeSingle(),
    listRecordings(db, user.id),
  ]);
  if (!student?.consented_at) redirect("/welcome");
  const tz = student.time_zone as string | null;
  const pair = firstVsLatest(rows);

  return (
    <Screen className="gap-6">
      <PageHeader title="Your recordings" />

      {pair && (
        <section aria-labelledby="first-vs-latest" className="flex flex-col gap-4 rounded-card border border-line bg-surface px-[18px] pt-4 pb-5">
          <h2 id="first-vs-latest" className="eyebrow font-semibold text-subtle">
            First vs latest
          </h2>
          {(
            [
              ["First", pair.first],
              ["Latest", pair.latest],
            ] as const
          ).map(([label, r]) => (
            <div key={label} className="flex flex-col gap-2">
              <p className="text-[15px] leading-snug">
                <span className="font-semibold">{label}</span>
                <span className="text-muted"> · {formatWhen(r.created_at, tz)}</span>
              </p>
              {fixLine(r) && <p className="text-sm leading-relaxed text-muted">Fix: {fixLine(r)}</p>}
              <PlayRecording id={r.id} label={`Play your ${label.toLowerCase()} recording`} />
            </div>
          ))}
        </section>
      )}

      {rows.length === 0 ? (
        <p className="py-8 text-center text-[15px] text-muted">No recordings yet.</p>
      ) : (
        <ul aria-label="All recordings, newest first" className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/recordings/${r.id}`}
                className="flex flex-col gap-1 rounded-card border border-line px-4 py-3.5 hover:bg-surface active:bg-surface-2"
              >
                <span className="flex justify-between gap-3 text-sm text-subtle">
                  <span>{formatWhen(r.created_at, tz)}</span>
                  {duration(r) && <span className="tabular-nums">{duration(r)}</span>}
                </span>
                <span className="text-[17px] leading-snug font-semibold">{r.topic}</span>
                <span className="text-sm text-muted">{statusLabel(r.status)}</span>
                {fixLine(r) && <span className="line-clamp-2 text-sm leading-relaxed text-muted">Fix: {fixLine(r)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && <DeleteRecordings className="mt-auto pt-4" />}
    </Screen>
  );
}
