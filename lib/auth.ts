// Email + password accounts: form checks and calm wording for Supabase auth errors.
// Pure (no Supabase import) so it is tested offline in tests/auth.test.ts.

export const PASSWORD_MIN = 8;
// bcrypt (Supabase's hash) ignores everything after 72 bytes.
export const PASSWORD_MAX = 72;
export const EMAIL_MAX = 254;

export type AuthMode = "login" | "signup" | "forgot" | "reset";
export type AuthField = "email" | "password" | "confirm";
export type AuthErrors = Partial<Record<AuthField, string>>;

type Parsed =
  | { ok: true; email: string; password: string }
  | { ok: false; errors: AuthErrors };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Check the form for one mode. Only the fields the mode shows are checked. */
export function parseAuthForm(
  mode: AuthMode,
  input: { email?: unknown; password?: unknown; confirm?: unknown },
): Parsed {
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const confirm = typeof input.confirm === "string" ? input.confirm : "";
  const errors: AuthErrors = {};

  if (mode !== "reset") {
    if (!email) errors.email = "Enter your email.";
    else if (email.length > EMAIL_MAX || !EMAIL_RE.test(email)) errors.email = "That doesn't look like an email address.";
  }

  if (mode === "login") {
    if (!password) errors.password = "Enter your password.";
  } else if (mode === "signup" || mode === "reset") {
    if (password.length < PASSWORD_MIN) errors.password = `Use at least ${PASSWORD_MIN} characters.`;
    else if (new TextEncoder().encode(password).length > PASSWORD_MAX) errors.password = `Use at most ${PASSWORD_MAX} characters.`;
    else if (confirm !== password) errors.confirm = "The two passwords don't match.";
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, email, password };
}

/** What a Supabase auth error means for the student. Never the provider's own text. */
export type AuthProblem = "wrong" | "exists" | "weak" | "limit" | "same" | "trouble";

export function authProblem(error: unknown): AuthProblem {
  const e = (error ?? {}) as { code?: unknown; name?: unknown; status?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  if (code === "invalid_credentials" || code === "user_not_found") return "wrong";
  if (code === "email_exists" || code === "user_already_exists") return "exists";
  if (code === "weak_password" || e.name === "AuthWeakPasswordError") return "weak";
  if (code === "same_password") return "same";
  if (code.startsWith("over_") || e.status === 429) return "limit";
  return "trouble";
}

export const AUTH_MESSAGES: Record<AuthProblem, string> = {
  wrong: "That email and password don't match. Try again, or reset your password.",
  exists: "An account already uses this email. Log in instead.",
  weak: "Choose a stronger password: longer, and not a common one.",
  limit: "Too many tries for now. Wait a few minutes and try again.",
  same: "That's your current password. Choose a new one.",
  trouble: "We couldn't reach Last Row just now. Check your connection and try again.",
};
