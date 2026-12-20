import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureStudentRow } from "@/lib/supabase/admin";
import { signOut } from "./actions";

export default function HomePage() {
  return (
    <main>
      <h1>Last Row</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

async function Account() {
  // Per-request: the auth check reads the clock, which can't happen while prerendering.
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) redirect("/login");

  // Idempotent; covers the case where the callback's insert failed.
  await ensureStudentRow(user.id);

  return (
    <>
      <p>Logged in as {user.email}</p>
      <p>
        <Link href="/record">Record today&apos;s talk</Link>
      </p>
      <form action={signOut}>
        <button type="submit">Sign out</button>
      </form>
    </>
  );
}
