import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { WAIT, WaitScreen } from "@/components/waiting";
import { createClient } from "@/lib/supabase/server";
import { isAuthTrouble } from "@/lib/failures";
import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { conversation, supabaseChatStore } from "@/lib/chat/service";
import { Chat } from "./chat";

export default function AskPage() {
  return (
    <Suspense
      fallback={<WaitScreen {...WAIT.questions} />}
    >
      <Ask />
    </Suspense>
  );
}

async function Ask() {
  // Per-request: the auth check and "today" read the clock, which can't happen while prerendering.
  await connection();
  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.getUser();
  // Supabase unreachable is not "signed out": show "This page didn't load" (Try again), not the login screen.
  if (authError && isAuthTrouble(authError)) throw authError;
  const user = data.user;
  if (!user) redirect("/login");

  await ensureStudentRow(user.id);
  const chat = await conversation(supabaseChatStore(createAdminClient()), user.id);
  if (!chat.consented) redirect("/welcome");

  return <Chat initial={chat.messages} initialLeft={chat.left} />;
}
