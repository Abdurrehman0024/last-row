import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Brand, Screen } from "@/components/screen";
import { Dots } from "@/components/waiting";
import { createClient } from "@/lib/supabase/server";
import { isAuthTrouble } from "@/lib/failures";
import { ensureStudentRow } from "@/lib/supabase/admin";
import { WelcomeForm } from "./welcome-form";

export default function WelcomePage() {
  return (
    <Screen className="gap-7">
      <header className="flex flex-col gap-2.5">
        <Brand />
        <h1 className="text-[34px] leading-[1.12] font-semibold">Speak so the last row hears you.</h1>
        <p className="text-base leading-normal text-muted">One topic, one recording, one fix. Thirty days.</p>
      </header>
      <Suspense
        fallback={
          <p role="status" className="flex items-center gap-2.5 text-muted">
            <Dots size="sm" />
            Getting your setup ready
          </p>
        }
      >
        <Setup />
      </Suspense>
    </Screen>
  );
}

async function Setup() {
  await connection();
  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.getUser();
  // Supabase unreachable is not "signed out": show "This page didn't load" (Try again), not the login screen.
  if (authError && isAuthTrouble(authError)) throw authError;
  if (!data.user) redirect("/login");
  await ensureStudentRow(data.user.id);
  const { data: student } = await supabase
    .from("students")
    .select("job, practice_days, consented_at")
    .eq("id", data.user.id)
    .maybeSingle();
  if (student?.consented_at) redirect("/home");
  // No days are picked for the student: they choose all three themselves. (The table's default
  // {1,3,5} is only a fallback for rows created before Welcome existed.)
  return <WelcomeForm job={student?.job ?? ""} days={[]} />;
}
