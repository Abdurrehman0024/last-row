// Pure helper so it can be tested with a fake client. The real caller is
// ensureStudentRow() in lib/supabase/admin.ts, which passes the secret-key client.

type Result = { data: unknown; error: { message: string } | null };

export interface StudentsDb {
  from(table: "students"): {
    select(columns: string): {
      eq(column: "id", value: string): { maybeSingle(): PromiseLike<Result> };
    };
    upsert(
      row: { id: string },
      options: { onConflict: "id"; ignoreDuplicates: true },
    ): PromiseLike<{ error: { message: string } | null }>;
  };
}

/** Insert a students row with default settings if the student has none. Returns true if it created one. */
export async function ensureStudent(db: StudentsDb, userId: string): Promise<boolean> {
  if (!userId) throw new Error("ensureStudent: missing user id");
  const found = await db.from("students").select("id").eq("id", userId).maybeSingle();
  if (found.error) throw new Error(`ensureStudent: lookup failed: ${found.error.message}`);
  if (found.data) return false;
  // "on conflict do nothing" keeps two logins racing each other harmless.
  const { error } = await db
    .from("students")
    .upsert({ id: userId }, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new Error(`ensureStudent: insert failed: ${error.message}`);
  return true;
}
