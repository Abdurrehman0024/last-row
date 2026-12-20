import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Brand, Screen } from "@/components/screen";
import { RecordLink } from "@/components/record-button";
import { WeekDots } from "@/components/week-dots";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { homeSummary } from "@/lib/recordings/service";
import { DAILY_LIMIT_MESSAGE } from "@/lib/recordings/rules";
import { homeFixLine } from "@/lib/home";
import { signOut } from "./actions";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <Screen>
          <Brand />
          <p className="sr-only" role="status">
            Loading today
          </p>
        </Screen>
      }
    >
      <Today />
    </Suspense>
  );
}

async function Today() {
  // Per-request: the auth check reads the clock, which can't happen while prerendering.
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) redirect("/login");

  // Idempotent; covers the case where the callback's insert failed.
  await ensureStudentRow(user.id);
  const home = await homeSummary(createAdminClient(), user.id);
  if (!home.consented) redirect("/welcome");
  const fix = homeFixLine(home.currentFix, home.hasFeedback);

  return (
    <Screen>
      <header className="flex items-center justify-between gap-4">
        <Brand />
        <WeekDots done={home.practised} />
      </header>

      <section className="flex flex-col gap-2.5">
        <p className="eyebrow text-subtle">Today&apos;s topic</p>
        <h1 className="text-[30px] leading-[1.18] font-semibold">{home.topic}</h1>
        <p className="text-[15px] text-muted">Speak for 1 to 3 minutes.</p>
      </section>

      <div className="flex flex-1 flex-col items-center justify-center py-2">
        {home.left > 0 ? (
          <RecordLink href="/record" label="Tap to record" caption="Tap to record" />
        ) : (
          <p role="status" className="max-w-[300px] text-center text-[15px] leading-relaxed text-muted">
            {DAILY_LIMIT_MESSAGE}
          </p>
        )}
      </div>

      {fix ? (
        <section aria-labelledby="fix-heading" className="flex flex-col gap-2 rounded-card border border-amber bg-surface px-[18px] pt-[18px] pb-5">
          <h2 id="fix-heading" className="eyebrow font-semibold tracking-[0.12em] text-amber">
            Your one fix
          </h2>
          <p className="text-[17px] leading-[1.45]">{fix}</p>
        </section>
      ) : (
        <p className="rounded-card border border-line px-[18px] py-4 text-[15px] leading-relaxed text-muted">
          After your first talk, your one fix shows up here.
        </p>
      )}

      <nav aria-label="Main" className="flex gap-2.5">
        <Link
          href="/home"
          aria-current="page"
          className="flex h-11 flex-1 items-center justify-center rounded-full bg-surface-2 text-[15px] font-medium text-text"
        >
          Practise
        </Link>
        <Link
          href="/ask"
          className="flex h-11 flex-1 items-center justify-center rounded-full border border-line px-3 text-center text-[15px] leading-tight font-medium text-text hover:bg-surface active:bg-surface-2"
        >
          Ask about the lecture
        </Link>
      </nav>

      <form action={signOut} className="-mt-2 flex justify-center">
        <Button variant="ghost" size="sm" type="submit">
          Sign out
        </Button>
      </form>
    </Screen>
  );
}
