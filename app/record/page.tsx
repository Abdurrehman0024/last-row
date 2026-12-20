import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { today } from "@/lib/recordings/service";
import { Recorder } from "./recorder";

export default function RecordPage() {
  return (
    <main>
      <h1>Record</h1>
      <p>
        <Link href="/home">Back home</Link>
      </p>
      <Suspense fallback={<p>Loading…</p>}>
        <Today />
      </Suspense>
    </main>
  );
}

async function Today() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  await ensureStudentRow(data.user.id);
  // Shown up front so nobody records a talk only to be refused; POST /api/recordings re-checks.
  const { topic, left } = await today(createAdminClient(), data.user.id);
  return <Recorder topic={topic} left={left} />;
}
