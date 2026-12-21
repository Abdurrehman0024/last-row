"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, ensureStudentRow } from "@/lib/supabase/admin";
import { AUTH_MESSAGES, authProblem, parseAuthForm, type AuthErrors } from "@/lib/auth";
import { report } from "@/lib/log";

export type AuthState = { errors?: AuthErrors; message?: string; email?: string; sent?: boolean };

// Only "we couldn't reach Supabase" is worth a log line; wrong passwords are normal.
// Never the email or the provider's message (lib/log.ts rules).
async function logTrouble(step: string, error: unknown) {
  const e = error as { name?: string; code?: string; status?: number };
  await report({
    level: "warn",
    area: "page",
    service: "database",
    message: `Account ${step} failed: Supabase auth didn't answer. The student was asked to try again.`,
    details: { step, name: e?.name, code: e?.code, status: e?.status },
  });
}

async function fail(error: unknown, step: string, email?: string): Promise<AuthState> {
  const problem = authProblem(error);
  if (problem === "trouble") await logTrouble(step, error);
  return { message: AUTH_MESSAGES[problem], email };
}

export async function logIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = parseAuthForm("login", { email: form.get("email"), password: form.get("password") });
  const typed = String(form.get("email") ?? "");
  if (!parsed.ok) return { errors: parsed.errors, email: typed };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: parsed.email, password: parsed.password });
  if (error || !data.user) return fail(error, "log in", typed);
  try {
    await ensureStudentRow(data.user.id);
  } catch (e) {
    // /home and /welcome retry this, so a hiccup here doesn't block the login.
    console.error("ensureStudentRow failed after login", e);
  }
  redirect("/home");
}

// No email confirmation (owner's choice, 2026-12-22): the account is created already confirmed
// with the secret key, then the student is signed in at once and lands on Welcome.
export async function signUp(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = parseAuthForm("signup", {
    email: form.get("email"),
    password: form.get("password"),
    confirm: form.get("confirm"),
  });
  const typed = String(form.get("email") ?? "");
  if (!parsed.ok) return { errors: parsed.errors, email: typed };

  const admin = createAdminClient();
  const created = await admin.auth.admin.createUser({
    email: parsed.email,
    password: parsed.password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) return fail(created.error, "sign up", typed);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: parsed.email, password: parsed.password });
  if (error) {
    await logTrouble("sign in after sign up", error);
    return { message: "Your account is ready, but we couldn't log you in just now. Please log in.", email: typed };
  }
  try {
    await ensureStudentRow(created.data.user.id);
  } catch (e) {
    console.error("ensureStudentRow failed after sign up", e);
  }
  redirect("/welcome");
}

async function siteOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function sendReset(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = parseAuthForm("forgot", { email: form.get("email") });
  const typed = String(form.get("email") ?? "");
  if (!parsed.ok) return { errors: parsed.errors, email: typed };

  // The server client keeps the PKCE code verifier in this browser's cookies, so the link must
  // be opened in the same browser; /auth/confirm exchanges it and opens /reset-password.
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.email, {
    redirectTo: `${await siteOrigin()}/auth/confirm?next=/reset-password`,
  });
  // Unknown emails get the same answer, so the form doesn't reveal who has an account.
  if (error && authProblem(error) !== "wrong") return fail(error, "password reset email", typed);
  return { sent: true, email: parsed.email };
}

export async function setNewPassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = parseAuthForm("reset", { password: form.get("password"), confirm: form.get("confirm") });
  if (!parsed.ok) return { errors: parsed.errors };

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { message: "That reset link has expired. Ask for a new one from the log in screen." };
  const { error } = await supabase.auth.updateUser({ password: parsed.password });
  if (error) return fail(error, "password change");
  redirect("/home");
}
