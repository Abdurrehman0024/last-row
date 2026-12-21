"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ensureStudentRow } from "@/lib/supabase/admin";
import { parseWelcome, type WelcomeErrors } from "@/lib/welcome";
import { failureMessage, isAuthTrouble } from "@/lib/failures";

export type WelcomeState = { errors?: WelcomeErrors; message?: string; job?: string; days?: number[] };

// Step 13: save job, practice days, time zone and consent on the student's own row, as the
// student (session client). Column grants let a student change only these settings.
export async function saveWelcome(_prev: WelcomeState, form: FormData): Promise<WelcomeState> {
  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.getUser();
  const user = data.user;
  // Supabase unreachable is not "signed out": keep what they typed and ask them to try again.
  if (!user && authError && isAuthTrouble(authError))
    return { message: failureMessage("down", "general"), job: String(form.get("job") ?? ""), days: form.getAll("days").map(Number) };
  if (!user) redirect("/login");

  const parsed = parseWelcome({
    job: form.get("job"),
    days: form.getAll("days"),
    timeZone: form.get("timeZone"),
    consent: form.get("consent"),
  });
  const echo = { job: String(form.get("job") ?? ""), days: form.getAll("days").map(Number) };
  if (!parsed.ok) return { errors: parsed.errors, ...echo };

  await ensureStudentRow(user.id);
  const { error } = await supabase
    .from("students")
    .update({ ...parsed.values, consented_at: new Date().toISOString() })
    .eq("id", user.id)
    .select("id")
    .single();
  if (error) {
    console.error("[welcome] save failed:", error.code);
    return { message: "We couldn't save that. Check your connection and try again.", ...echo };
  }
  redirect("/home");
}
