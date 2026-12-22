import type { Instrumentation } from "next";

// Once per server start: replies to a student in distress should carry the support address.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SUPPORT_EMAIL?.includes("@")) return;
  console.error("[setup] SUPPORT_EMAIL is not set, so replies to students in distress go out without a contact address.");
}

// Next calls this for every server error nobody caught: a page or a server action that crashed
// (API routes catch their own and log through serverError). One plain-words event per crash.
// The phone shows app/error.tsx and reports the same digest, so the two lines can be matched.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ describeFailure }, { report }] = await Promise.all([import("./lib/failures"), import("./lib/log")]);
  const failure = describeFailure(err);
  const digest =
    typeof err === "object" && err !== null && "digest" in err && typeof err.digest === "string" ? err.digest : undefined;
  // Never the query string: it can hold a login token (/auth/confirm?token_hash=...).
  const path = request.path.split("?")[0];
  const what = { render: "page", route: "API route", action: "form action", proxy: "request check (proxy.ts)" }[context.routeType] ?? "request";
  await report({
    level: "error",
    area: "page",
    message: `The ${what} ${path} crashed on the server. ${failure.why}${digest ? ` Digest ${digest}.` : ""} The student saw "This page didn't load" with a Try again button.`,
    kind: failure.kind,
    service: failure.service,
    details: { route: context.routePath, route_type: context.routeType, digest, ...failure.tech },
  });
};
