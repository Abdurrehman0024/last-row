import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Next 16: request interception lives in proxy.ts (formerly middleware.ts).
// Refreshes the Supabase session cookie on every page request and sends
// signed-out visitors to /login. Pages and actions still check the user themselves.
const PUBLIC_PATHS = ["/login", "/auth"];
const CONSENT_GATED = ["/home", "/record", "/ask", "/welcome", "/recordings"];
// Gated with everything under them too (a recording's own page).
const CONSENT_GATED_TREES = ["/recordings"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  // Must run before anything else so a refreshed token gets written back.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  const redirectTo = (to: string) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    const res = NextResponse.redirect(url);
    // Keep any refreshed auth cookies.
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  };

  if (!signedIn && !isPublic) return redirectTo("/login");
  if (signedIn && path === "/login") return redirectTo("/home");

  // Step 13: consent first. A new student goes to /welcome; a consented one never sees it again.
  // The pages check this too, and POST /api/recordings and /api/chat refuse without consent.
  const gated = CONSENT_GATED.includes(path) || CONSENT_GATED_TREES.some((p) => path.startsWith(`${p}/`));
  if (signedIn && gated) {
    const { data: student } = await supabase
      .from("students")
      .select("consented_at")
      .eq("id", data!.claims.sub)
      .maybeSingle();
    const consented = Boolean(student?.consented_at);
    if (!consented && path !== "/welcome") return redirectTo("/welcome");
    if (consented && path === "/welcome") return redirectTo("/home");
  }
  // Recording moved onto Home (one tap starts it there); old /record links land on Home.
  if (signedIn && path === "/record") return redirectTo("/home");
  return response;
}

export const config = {
  matcher: [
    // Everything except Next internals and static files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
