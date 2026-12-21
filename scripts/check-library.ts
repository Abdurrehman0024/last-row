// Step 17 live checks: "Your recordings" (list, first vs latest, playback, deletion) against the
// real Supabase project and a running dev server, over real HTTP with each test student's cookie.
// Run: npx tsx --env-file=.env.local scripts/check-library.ts [--base=http://localhost:3000]
// No speech or language model calls: recordings are uploaded for real, then marked done
// directly in the database (feedback is not what is being checked here).
// Creates its own users, rows and files and deletes them again, even on failure. Never prints keys.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { BUCKET } from "../lib/recordings/rules";
import { ensureStudent, type StudentsDb } from "../lib/students";

const URL_ = need("NEXT_PUBLIC_SUPABASE_URL");
const PUBLISHABLE = need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const SECRET = need("SUPABASE_SECRET_KEY");
const baseArg = process.argv.find((a) => a.startsWith("--base="));
const BASE = baseArg ? baseArg.slice("--base=".length) : "http://localhost:3000";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (run with --env-file=.env.local)`);
  return v;
}

const clientOpts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(URL_, SECRET, clientOpts);

const results: { name: string; pass: boolean }[] = [];
function report(name: string, pass: boolean, detail: string) {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}: ${detail}`);
}
const info = (msg: string) => console.log(`      · ${msg}`);

type TestUser = { id: string; cookie: string; client: SupabaseClient };
const created: string[] = [];

async function makeUser(label: string, consented = true): Promise<TestUser> {
  const email = `lastrow-test-${label}+${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test: true } });
  if (error || !data.user) throw new Error(`create test user ${label}: ${error?.message}`);
  created.push(data.user.id);
  let jar: { name: string; value: string }[] = [];
  const ssr = createServerClient(URL_, PUBLISHABLE, {
    cookies: {
      getAll: () => jar,
      setAll: (list) => {
        for (const c of list) {
          jar = jar.filter((j) => j.name !== c.name);
          if (c.value) jar.push({ name: c.name, value: c.value });
        }
      },
    },
  });
  const signIn = await ssr.auth.signInWithPassword({ email, password });
  if (signIn.error) throw new Error(`sign in test user ${label}: ${signIn.error.message}`);
  const client = createClient(URL_, PUBLISHABLE, clientOpts);
  const s2 = await client.auth.signInWithPassword({ email, password });
  if (s2.error) throw new Error(`sign in (browser client) ${label}: ${s2.error.message}`);
  await ensureStudent(admin as unknown as StudentsDb, data.user.id);
  if (consented) await admin.from("students").update({ consented_at: new Date().toISOString() }).eq("id", data.user.id);
  return { id: data.user.id, cookie: jar.map((c) => `${c.name}=${c.value}`).join("; "), client };
}

async function call(user: TestUser | null, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers: { "Content-Type": "application/json", ...(user ? { cookie: user.cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: Record<string, string> = {};
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data, text, location: res.headers.get("location")?.replace(BASE, "") ?? "" };
}

const audio = (n: number) => new Blob([readFileSync(`samples/${n}.m4a`)], { type: "audio/mp4" });

/** Create and upload the way the phone does, then mark it done as if the coach had answered. */
async function recording(user: TestUser, n: number, done: boolean, fix: string | null = null) {
  const res = await call(user, "POST", "/api/recordings", { mimeType: "audio/mp4" });
  if (res.status !== 201) throw new Error(`create recording → ${res.status} ${res.text.slice(0, 200)}`);
  const up = await user.client.storage.from(BUCKET).uploadToSignedUrl(res.data.path, res.data.token, audio(n), { contentType: "audio/mp4" });
  if (up.error) throw new Error(`signed upload failed: ${up.error.message}`);
  if (done)
    await admin
      .from("recordings")
      .update({ status: "done", seconds: 60, fix, feedback: { win: "w", gap: "g", fix: `On the next topic, test fix ${n}.`, quotes: [] } })
      .eq("id", res.data.id);
  return res.data.id as string;
}

const files = async (studentId: string) => ((await admin.storage.from(BUCKET).list(studentId)).data ?? []).map((f) => f.name);
const rows = async (studentId: string) => ((await admin.from("recordings").select("id").eq("student_id", studentId)).data ?? []).map((r) => r.id as string);

async function checks() {
  const a = await makeUser("libA");
  const b = await makeUser("libB");
  await admin.from("students").update({ current_fix: "pauses", times_landed: 1 }).eq("id", a.id);
  const a1 = await recording(a, 1, true, "structure");
  const b1 = await recording(b, 2, true, "pauses");
  info(`A has 1 done recording, B has 1`);

  {
    const name = "1. /recordings lists only the student's own recordings (one done: no first vs latest yet)";
    const page = await call(a, "GET", "/recordings");
    const own = page.text.includes(`/recordings/${a1}`);
    const other = page.text.includes(b1);
    const fvl = page.text.includes("First vs latest");
    info(`GET /recordings as A → ${page.status}; links A's recording=${own}; mentions B's id=${other}; "First vs latest" shown=${fvl}`);
    report(name, page.status === 200 && own && !other && !fvl, `own=${own}, B's=${other}, first vs latest=${fvl}`);
  }

  const a2 = await recording(a, 3, true, "pauses");
  const a3 = await recording(a, 4, false); // uploaded, not processed yet

  {
    const name = "2. first vs latest appears after the second finished recording";
    const page = await call(a, "GET", "/recordings");
    const fvl = page.text.includes("First vs latest");
    const both = page.text.includes("Play your first recording") && page.text.includes("Play your latest recording");
    const all = [a1, a2, a3].every((id) => page.text.includes(`/recordings/${id}`));
    info(`GET /recordings → ${page.status}; "First vs latest"=${fvl}; two play buttons=${both}; all 3 rows listed=${all}`);
    report(name, page.status === 200 && fvl && both && all, `shown=${fvl}, play buttons=${both}`);
  }

  {
    const name = "3. playback: own recording gets a working signed URL; B's and logged out do not";
    const own = await call(a, "GET", `/api/recordings/${a1}/audio`);
    const fileRes = own.data.url ? await fetch(own.data.url) : null;
    const bytes = fileRes ? (await fileRes.arrayBuffer()).byteLength : 0;
    const others = await call(a, "GET", `/api/recordings/${b1}/audio`);
    const anon = await call(null, "GET", `/api/recordings/${a1}/audio`);
    const expiresIn = Number(own.data.expiresIn);
    info(`A → own audio: ${own.status}, expiresIn=${expiresIn}s; GET signed URL → HTTP ${fileRes?.status} (${bytes} bytes, ${fileRes?.headers.get("content-type")})`);
    info(`A → B's audio: ${others.status} ${others.text.slice(0, 60)}; logged out → ${anon.status} ${anon.location}`);
    report(
      name,
      own.status === 200 && fileRes?.status === 200 && bytes > 1000 && expiresIn === 600 && others.status === 404 && anon.status !== 200,
      `own=${own.status} → file ${fileRes?.status}, B's=${others.status}, logged out=${anon.status}`,
    );
  }

  {
    const name = "4. delete one: its storage object and its row are gone; B can't delete A's";
    const intruder = await call(b, "DELETE", `/api/recordings/${a2}`);
    const stillThere = (await rows(a.id)).includes(a2) && (await files(a.id)).some((f) => f.startsWith(a2));
    const del = await call(a, "DELETE", `/api/recordings/${a1}`);
    const fileGone = !(await files(a.id)).some((f) => f.startsWith(a1));
    const rowGone = !(await rows(a.id)).includes(a1);
    const progress = (await admin.from("students").select("current_fix, times_landed").eq("id", a.id).single()).data;
    info(`B → DELETE A's recording: ${intruder.status}; A's recording still there=${stillThere}`);
    info(`A → DELETE own: ${del.status}; file gone (admin list)=${fileGone}; row gone=${rowGone}; progress kept=${progress?.current_fix}/${progress?.times_landed}`);
    report(name, intruder.status === 404 && stillThere && del.status === 200 && fileGone && rowGone && progress?.current_fix === "pauses",
      `B's try=${intruder.status}, delete=${del.status}, file gone=${fileGone}, row gone=${rowGone}`);
  }

  {
    const name = "5. delete all: every A object and row gone, the fix starts fresh, B untouched";
    const bFilesBefore = await files(b.id);
    const del = await call(a, "DELETE", "/api/recordings");
    const aFiles = await files(a.id);
    const aRows = await rows(a.id);
    const progress = (await admin.from("students").select("current_fix, times_landed").eq("id", a.id).single()).data;
    const bFiles = await files(b.id);
    const bRows = await rows(b.id);
    const page = await call(a, "GET", "/recordings");
    const empty = page.text.includes("No recordings yet.");
    info(`A → DELETE all: ${del.status} ${del.text}; A files left=${aFiles.length}, rows left=${aRows.length}; progress=${progress?.current_fix ?? "none"}/${progress?.times_landed}`);
    info(`B files ${bFilesBefore.length} → ${bFiles.length}, B rows=${bRows.length}; /recordings for A shows the empty state=${empty}`);
    report(
      name,
      del.status === 200 && aFiles.length === 0 && aRows.length === 0 && progress?.current_fix === null && progress?.times_landed === 0
        && bFiles.length === bFilesBefore.length && bFiles.length === 1 && bRows.length === 1 && empty,
      `A files=${aFiles.length}, A rows=${aRows.length}, B files=${bFiles.length}, B rows=${bRows.length}`,
    );
  }

  {
    const name = "6. /recordings is consent-gated like /home";
    const c = await makeUser("libNoConsent", false);
    const page = await call(c, "GET", "/recordings");
    info(`not consented → GET /recordings → ${page.status} ${page.location}`);
    report(name, page.status === 307 && page.location === "/welcome", `${page.status} ${page.location}`);
  }
}

async function cleanup() {
  for (const id of created) {
    const names = await files(id);
    if (names.length) await admin.storage.from(BUCKET).remove(names.map((n) => `${id}/${n}`));
    await admin.from("recordings").delete().eq("student_id", id);
    await admin.from("students").delete().eq("id", id);
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.log(`cleanup: could not delete a test user (${error.message})`);
  }
  const left = (await Promise.all(created.map(files))).reduce((n, l) => n + l.length, 0);
  console.log(`cleanup: ${created.length} test users + their rows deleted, storage files left=${left}`);
}

async function main() {
  const up = await fetch(`${BASE}/login`, { redirect: "manual" }).catch(() => null);
  if (up?.status !== 200) throw new Error(`no dev server at ${BASE} (start it, or pass --base=)`);
  try {
    await checks();
  } catch (e) {
    report("run", false, `error: ${e instanceof Error ? e.message : e}`);
  } finally {
    await cleanup();
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main();
