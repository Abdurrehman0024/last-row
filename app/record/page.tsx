import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Screen } from "@/components/screen";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { today } from "@/lib/recordings/service";
import { Recorder } from "./recorder";

export default function RecordPage() {
  return (
    <Suspense
      fallback={
        <Screen>
          <p className="sr-only" role="status">
            Loading
          </p>
        </Screen>
      }
    >
      <Today />
    </Suspense>
  );
}

async function Today() {
  // Per-request: the auth check and today's date read the clock, which can't happen while prerendering.
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  await ensureStudentRow(data.user.id);
  // Shown up front so nobody records a talk only to be refused; POST /api/recordings re-checks.
  const { topic, left, consented } = await today(createAdminClient(), data.user.id);
  if (!consented) redirect("/welcome");
  return <Recorder topic={topic} left={left} />;
}
