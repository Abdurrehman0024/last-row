import "server-only";

import { createClient } from "@supabase/supabase-js";
import { ensureStudent, type StudentsDb } from "../students";

// Secret-key client: bypasses Row Level Security. Server only — importing this from
// client code fails the build because of the "server-only" import above.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase URL or secret key missing");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Create the student's row on first login, from the server. Safe to call on every login. */
export function ensureStudentRow(userId: string) {
  // The full generic client type is too deep for TS to match structurally; it does satisfy StudentsDb.
  return ensureStudent(createAdminClient() as unknown as StudentsDb, userId);
}
