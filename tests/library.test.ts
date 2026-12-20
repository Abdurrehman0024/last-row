// "Your recordings" (guide Step 17): playback ownership, deletion scope, first vs latest,
// and "What Waqas teaches" quote selection. The database and storage are an in-memory fake.
import { describe, expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AUDIO_URL_SECONDS,
  audioUrl,
  deleteAllRecordings,
  deleteRecording,
  firstVsLatest,
  formatWhen,
  listRecordings,
  statusLabel,
} from "../lib/recordings/library";
import { loadCards } from "../lib/assistant/cards";
import { fixKey, quotesFor, teachings } from "../lib/assistant/teach";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const rid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Row = Record<string, unknown>;

/** Just enough of supabase-js for lib/recordings/library.ts, with a log of every storage call. */
function fakeDb(init: { recordings: Row[]; students: Row[]; files: string[] }) {
  const tables: Record<string, Row[]> = { recordings: [...init.recordings], students: [...init.students] };
  const files = new Set(init.files);
  const log: { op: string; arg: unknown }[] = [];

  function query(table: string) {
    const filters: [string, unknown][] = [];
    let op: "select" | "delete" | "update" = "select";
    let patch: Row = {};
    let order: { col: string; asc: boolean } | null = null;
    const match = (r: Row) => filters.every(([k, v]) => r[k] === v);
    const run = () => {
      const hit = tables[table].filter(match);
      if (op === "delete") tables[table] = tables[table].filter((r) => !match(r));
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      if (order) {
        const { col, asc } = order;
        hit.sort((a, b) => String(a[col]).localeCompare(String(b[col])) * (asc ? 1 : -1));
      }
      return { data: hit.map((r) => ({ ...r })), error: null };
    };
    const q = {
      select: () => q,
      delete: () => ((op = "delete"), q),
      update: (p: Row) => ((op = "update"), (patch = p), q),
      eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      order: (col: string, o: { ascending: boolean }) => ((order = { col, asc: o.ascending }), q),
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  }

  const storage = {
    from: () => ({
      list: async (prefix: string, o: { limit: number; offset: number }) => {
        log.push({ op: "list", arg: prefix });
        const names = [...files].filter((f) => f.startsWith(`${prefix}/`)).map((f) => f.slice(prefix.length + 1));
        return { data: names.slice(o.offset, o.offset + o.limit).map((name) => ({ name, id: `id-${name}` })), error: null };
      },
      remove: async (paths: string[]) => {
        log.push({ op: "remove", arg: paths });
        paths.forEach((p) => files.delete(p));
        return { data: [], error: null };
      },
      createSignedUrl: async (path: string, secs: number) => {
        log.push({ op: "sign", arg: [path, secs] });
        return files.has(path)
          ? { data: { signedUrl: `https://storage.test/${path}?token=t` }, error: null }
          : { data: null, error: { message: "Object not found" } };
      },
    }),
  };

  const db = { from: query, storage } as unknown as SupabaseClient;
  return { db, tables, files, log };
}

function seed() {
  const rec = (n: number, student: string, status: string, day: string, fix: string | null = null) => ({
    id: rid(n),
    student_id: student,
    status,
    topic: `Topic ${n}`,
    seconds: 60,
    feedback: status === "done" ? { fix: `On the next topic, fix ${n}.` } : null,
    created_at: `2026-12-${day}T10:00:00.000Z`,
    audio_path: `${student}/${rid(n)}.webm`,
    fix,
  });
  const recordings = [
    rec(1, A, "done", "10", "structure"),
    rec(2, A, "needs_retake", "12"),
    rec(3, A, "done", "14", "pauses"),
    rec(4, A, "processing", "16"),
    rec(5, B, "done", "11"),
    rec(6, B, "done", "15"),
  ];
  return fakeDb({
    recordings,
    students: [
      { id: A, current_fix: "pauses", times_landed: 1 },
      { id: B, current_fix: "structure", times_landed: 1 },
    ],
    files: [...recordings.map((r) => r.audio_path), `${A}/stray-old-take.m4a`],
  });
}

describe("the list", () => {
  test("only the caller's recordings, newest first", async () => {
    const { db } = seed();
    const rows = await listRecordings(db, A);
    expect(rows.map((r) => r.id)).toEqual([rid(4), rid(3), rid(2), rid(1)]);
    expect(await listRecordings(db, "not-a-uuid")).toEqual([]);
  });
  test("short status words", () => {
    expect(statusLabel("done")).toBe("Feedback ready");
    expect(statusLabel("needs_retake")).toBe("Needs a retake");
    expect(statusLabel("processing")).toBe("Still listening");
    expect(statusLabel("created")).toBe("Still listening");
    expect(statusLabel("failed")).toBe("Failed");
  });
  test("dates are in the student's own time zone", () => {
    // 21:30 UTC is already the next day in Karachi (UTC+5).
    expect(formatWhen("2026-12-20T21:30:00Z", "Asia/Karachi")).toBe("Mon 21 Dec, 02:30");
    expect(formatWhen("2026-12-20T21:30:00Z", "Europe/London")).toBe("Sun 20 Dec, 21:30");
  });
});

describe("first vs latest", () => {
  const r = (id: string, status: string, created_at: string) => ({ id, status: status as "done", created_at });
  test("nothing until the second finished recording", () => {
    expect(firstVsLatest([])).toBeNull();
    expect(firstVsLatest([r("1", "done", "2026-12-01"), r("2", "needs_retake", "2026-12-02"), r("3", "failed", "2026-12-03")])).toBeNull();
  });
  test("the first ever finished one and the latest finished one, whatever order they arrive in", () => {
    const rows = [
      r("4", "processing", "2026-12-09"),
      r("3", "done", "2026-12-07"),
      r("2", "needs_retake", "2026-12-05"),
      r("5", "done", "2026-12-06"),
      r("1", "done", "2026-12-02"),
    ];
    const pair = firstVsLatest(rows)!;
    expect(pair.first.id).toBe("1");
    expect(pair.latest.id).toBe("3");
  });
});

describe("playback: a short-lived signed URL, owner only", () => {
  test("own recording: a 10 minute signed URL", async () => {
    const { db, log } = seed();
    const res = await audioUrl(db, A, rid(1));
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^https:\/\/storage\.test\//);
    expect(res.body).not.toHaveProperty("path");
    expect(log).toContainEqual({ op: "sign", arg: [`${A}/${rid(1)}.webm`, AUDIO_URL_SECONDS] });
    expect(AUDIO_URL_SECONDS).toBe(600);
  });
  test("someone else's recording looks missing, and nothing is signed", async () => {
    const { db, log } = seed();
    expect((await audioUrl(db, A, rid(5))).status).toBe(404);
    expect((await audioUrl(db, A, "../../etc")).status).toBe(404);
    expect(log.filter((l) => l.op === "sign")).toEqual([]);
  });
  test("a recording whose audio never arrived has nothing to play", async () => {
    const { db, files } = seed();
    files.delete(`${A}/${rid(4)}.webm`);
    expect((await audioUrl(db, A, rid(4))).status).toBe(404);
  });
});

describe("deleting", () => {
  test("one recording: its file and its row, nothing else, progress kept", async () => {
    const { db, tables, files } = seed();
    expect((await deleteRecording(db, A, rid(3))).status).toBe(200);
    expect(files.has(`${A}/${rid(3)}.webm`)).toBe(false);
    expect(tables.recordings.map((r) => r.id)).not.toContain(rid(3));
    expect(tables.recordings).toHaveLength(5);
    expect(files.size).toBe(6);
    expect(tables.students.find((s) => s.id === A)).toMatchObject({ current_fix: "pauses", times_landed: 1 });
  });
  test("someone else's recording can't be deleted", async () => {
    const { db, tables, files, log } = seed();
    expect((await deleteRecording(db, A, rid(5))).status).toBe(404);
    expect(tables.recordings).toHaveLength(6);
    expect(files.size).toBe(7);
    expect(log.filter((l) => l.op === "remove")).toEqual([]);
  });
  test("delete all: every file in the caller's folder and every row, the fix starts fresh; B untouched", async () => {
    const { db, tables, files, log } = seed();
    const res = await deleteAllRecordings(db, A);
    expect(res.status).toBe(200);
    expect([...files].filter((f) => f.startsWith(`${A}/`))).toEqual([]); // the stray take too
    expect(tables.recordings.every((r) => r.student_id === B)).toBe(true);
    expect(tables.recordings).toHaveLength(2);
    expect([...files].sort()).toEqual([`${B}/${rid(5)}.webm`, `${B}/${rid(6)}.webm`]);
    expect(tables.students.find((s) => s.id === A)).toMatchObject({ current_fix: null, times_landed: 0 });
    expect(tables.students.find((s) => s.id === B)).toMatchObject({ current_fix: "structure", times_landed: 1 });
    // Storage was only ever listed and touched inside A's folder.
    for (const l of log) {
      if (l.op === "list") expect(l.arg).toBe(A);
      if (l.op === "remove") for (const p of l.arg as string[]) expect(p.startsWith(`${A}/`)).toBe(true);
    }
  });
  test("delete all refuses a malformed id instead of listing the bucket root", async () => {
    const { db, files, log } = seed();
    expect((await deleteAllRecordings(db, "")).status).toBe(404);
    expect(log).toEqual([]);
    expect(files.size).toBe(7);
  });
});

describe("What Waqas teaches: his lines for the fix", () => {
  const cards = loadCards();
  test("every fix gets one or two of his lines, each with its lecture time", () => {
    for (const key of ["structure", "pauses", "none"] as const) {
      const q = quotesFor(cards, key);
      expect(q.length).toBeGreaterThanOrEqual(1);
      expect(q.length).toBeLessThanOrEqual(2);
      for (const x of q) expect(x.time).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    }
  });
  test("structure: the closed loop card (5)", () => {
    const card5 = cards.find((c) => c.n === 5)!.examples.map((e) => e.quote);
    const q = quotesFor(cards, "structure");
    expect(q.map((x) => x.time)).toEqual(["01:34:59", "01:38:11"]);
    for (const x of q) expect(card5).toContain(x.quote);
  });
  test("pauses: the pause card (10)", () => {
    const q = quotesFor(cards, "pauses");
    expect(q[0].quote).toBe("Pause is the ultimate champion tonal pattern.");
    expect(q.map((x) => x.time)).toEqual(["01:56:25", "01:59:53"]);
  });
  test("everything landed: the harder goal, pause midway (card 10)", () => {
    const q = quotesFor(cards, "none");
    expect(q[0].quote).toMatch(/^Just pause midway/);
    expect(q[0].time).toBe("01:56:25");
  });
  test("the recording's fix picks the set; null or the hidden check means everything landed", () => {
    expect(fixKey("structure")).toBe("structure");
    expect(fixKey("pauses")).toBe("pauses");
    expect(fixKey(null)).toBe("none");
    expect(fixKey("variety")).toBe("none");
    expect(Object.keys(teachings(cards)).sort()).toEqual(["none", "pauses", "structure"]);
  });
  test("a line missing from the cards is left out, never made up", () => {
    expect(quotesFor([], "structure")).toEqual([]);
  });
});
