import { expect, test } from "vitest";
import { ensureStudent, type StudentsDb } from "../lib/students";

function fakeDb(existing: string[], fail?: "lookup" | "insert") {
  const rows = new Set(existing);
  const inserts: string[] = [];
  const db: StudentsDb = {
    from: () => ({
      select: () => ({
        eq: (_c, id) => ({
          maybeSingle: async () =>
            fail === "lookup"
              ? { data: null, error: { message: "boom" } }
              : { data: rows.has(id) ? { id } : null, error: null },
        }),
      }),
      upsert: async (row) => {
        if (fail === "insert") return { error: { message: "nope" } };
        inserts.push(row.id);
        rows.add(row.id);
        return { error: null };
      },
    }),
  };
  return { db, inserts };
}

test("creates the row on first login only", async () => {
  const { db, inserts } = fakeDb([]);
  expect(await ensureStudent(db, "u1")).toBe(true);
  expect(await ensureStudent(db, "u1")).toBe(false);
  expect(inserts).toEqual(["u1"]);
});

test("existing student is left alone", async () => {
  const { db, inserts } = fakeDb(["u2"]);
  expect(await ensureStudent(db, "u2")).toBe(false);
  expect(inserts).toEqual([]);
});

test("errors surface instead of being swallowed", async () => {
  await expect(ensureStudent(fakeDb([], "lookup").db, "u3")).rejects.toThrow(/lookup failed/);
  await expect(ensureStudent(fakeDb([], "insert").db, "u3")).rejects.toThrow(/insert failed/);
  await expect(ensureStudent(fakeDb([]).db, "")).rejects.toThrow(/missing user id/);
});
