import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { WAIT, WaitScreen } from "@/components/waiting";
import { Button } from "@/components/ui/button";
import { MainNav } from "@/components/main-nav";
import { createClient } from "@/lib/supabase/server";
import { isAuthTrouble } from "@/lib/failures";
import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { homeSummary } from "@/lib/recordings/service";
import { loadCards } from "@/lib/assistant/cards";
import { fixKey, quotesFor } from "@/lib/assistant/teach";
import { noDashes } from "@/lib/ui/plain-text";
import { Said } from "@/components/said";
import { signOut } from "./actions";
import { HomeRecorder } from "./recorder";

export default function HomePage() {
  return (
    <Suspense
      fallback={<WaitScreen {...WAIT.today} />}
    >
      <Today />
    </Suspense>
  );
}

async function Today() {
  // Per-request: the auth check reads the clock, which can't happen while prerendering.
  await connection();
  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.getUser();
  // Supabase unreachable is not "signed out": show "This page didn't load" (Try again), not the login screen.
  if (authError && isAuthTrouble(authError)) throw authError;
  const user = data.user;
  if (!user) redirect("/login");

  // Idempotent; covers the case where the callback's insert failed.
  await ensureStudentRow(user.id);
  const home = await homeSummary(createAdminClient(), user.id);
  if (!home.consented) redirect("/welcome");
  // The fix is the latest feedback's own words. Waqas's line for the same fix comes from the lecture cards.
  const fix = home.latestFix;
  const waqas = fix ? quotesFor(loadCards(), fixKey(fix.check))[0] : undefined;

  // The recorder lives on Home itself: one tap on the amber button starts recording in place.
  return (
    <HomeRecorder topic={home.topic} left={home.left} practised={home.practised}>
      {fix ? (
        <section aria-labelledby="fix-heading" className="flex flex-col gap-2 rounded-card border border-amber bg-surface px-[18px] pt-[18px] pb-5">
          <h2 id="fix-heading" className="eyebrow font-semibold tracking-[0.12em] text-amber">
            Your one fix
          </h2>
          <p className="text-[17px] leading-[1.45]">
            <Said text={fix.text} />
          </p>
          {waqas && (
            <p className="text-sm leading-normal text-muted">
              How Waqas says it: &ldquo;{noDashes(waqas.quote)}&rdquo;
            </p>
          )}
        </section>
      ) : (
        <p className="rounded-card border border-line px-[18px] py-4 text-[15px] leading-relaxed text-muted">
          Record your first talk to get your one fix.
        </p>
      )}

      <MainNav current="/home" />

      <form action={signOut} className="-mt-2 flex justify-center">
        <Button variant="ghost" size="sm" type="submit">
          Sign out
        </Button>
      </form>
    </HomeRecorder>
  );
}
