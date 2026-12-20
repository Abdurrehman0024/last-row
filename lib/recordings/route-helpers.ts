import "server-only";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { Reply } from "./service";

/** The logged-in student's id from the session cookie, or null. */
export async function currentStudentId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export const notLoggedIn = () =>
  NextResponse.json({ error: "not_logged_in", message: "Please log in again." }, { status: 401 });

export const reply = (r: Reply) =>
  NextResponse.json(r.body, { status: r.status, headers: { "Cache-Control": "private, no-store" } });

export function serverError(where: string, e: unknown) {
  // The message is ours (lookup/insert failed: <supabase message>), never speech or keys.
  console.error(`[${where}]`, e instanceof Error ? e.message : "unknown error");
  return NextResponse.json({ error: "server_error", message: "Something went wrong on our side. Please try again." }, { status: 500 });
}
