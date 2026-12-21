import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureStudentRow } from "@/lib/supabase/admin";

// Completes an emailed link (today: the password reset link, next=/reset-password). Supports both shapes Supabase can send:
//  - ?code=...                 (PKCE, the default email template)
//  - ?token_hash=...&type=...  (if the email template is changed to link here directly)
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeNext(searchParams.get("next"));

  const supabase = await createClient();
  let failed = "missing login code";
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    failed = error ? error.message : "";
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    failed = error ? error.message : "";
  }

  if (!failed) {
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      try {
        await ensureStudentRow(data.user.id);
      } catch (e) {
        // /home retries this, so a hiccup here doesn't block the login.
        console.error("ensureStudentRow failed after login", e);
      }
      return NextResponse.redirect(new URL(next, origin));
    }
    failed = "no user after login";
  }

  const url = new URL("/login", origin);
  url.searchParams.set("error", failed);
  return NextResponse.redirect(url);
}

// Only allow same-site relative paths, never "//evil.com" or absolute URLs.
function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/home";
  return next;
}
