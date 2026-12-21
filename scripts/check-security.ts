// Step 9 security checks, run against the real Supabase project with two throwaway test students.
// Run: npx tsx --env-file=.env.local scripts/check-security.ts [--no-build]
//
// "From the browser" is simulated with the PUBLISHABLE key plus the student's own session,
// which is exactly what a browser has. Test users sign in with a password only because we
// can't click a magic link from a script; real students use magic links.
// Creates its own users/rows/files and deletes them again, even on failure. Never prints keys.
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ensureStudent, type StudentsDb } from "../lib/students";

const URL_ = need("NEXT_PUBLIC_SUPABASE_URL");
const PUBLISHABLE = need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const SECRET = need("SUPABASE_SECRET_KEY");
const BUCKET = "recordings";
const noBuild = process.argv.includes("--no-build");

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
  console.log(`${pass ? "PASS" : "FAIL"}  ${name} — ${detail}`);
}
const info = (msg: string) => console.log(`      · ${msg}`);

type TestUser = { id: string; email: string; client: SupabaseClient };
const created: string[] = [];
const uploaded: string[] = [];

async function makeUser(label: string): Promise<TestUser> {
  const email = `lastrow-test-${label}+${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test: true } });
  if (error || !data.user) throw new Error(`create test user ${label}: ${error?.message}`);
  created.push(data.user.id);
  const client = createClient(URL_, PUBLISHABLE, clientOpts);
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw new Error(`sign in test user ${label}: ${signInError.message}`);
  return { id: data.user.id, email, client };
}

async function check1(a: TestUser, b: TestUser) {
  const name = "1. A sees none of B's rows";
  const s = await a.client.from("students").select("id");
  const r = await a.client.from("recordings").select("id, student_id");
  const c = await a.client.from("chat_messages").select("id, student_id");
  const err = s.error ?? r.error ?? c.error;
  if (err) return report(name, false, `select errored: ${err.message}`);
  const ownOnly = s.data!.length === 1 && s.data![0].id === a.id;
  const leaks = [...(s.data ?? []), ...(r.data ?? []), ...(c.data ?? [])].filter(
    (row) => ("student_id" in row ? row.student_id : row.id) === b.id,
  ).length;
  // Sanity: B can see B's own rows, so the zero above is RLS, not a broken table.
  const bRec = await b.client.from("recordings").select("id");
  const bChat = await b.client.from("chat_messages").select("id");
  info(`A sees students=${s.data!.length} (own=${ownOnly}), recordings=${r.data!.length}, chat_messages=${c.data!.length}`);
  info(`B sees own recordings=${bRec.data?.length ?? "err"}, own chat_messages=${bChat.data?.length ?? "err"}`);
  report(name, ownOnly && leaks === 0 && r.data!.length === 0 && c.data!.length === 0 && bRec.data?.length === 1 && bChat.data?.length === 1,
    `own students row only=${ownOnly}, rows of B visible to A=${leaks}`);
}

async function check2(a: TestUser) {
  const name = "2. A cannot change times_landed from the browser";
  const attempt = await a.client.from("students").update({ times_landed: 99 }).eq("id", a.id).select("id");
  const refused = Boolean(attempt.error) || (attempt.data?.length ?? 0) === 0;
  const after = await admin.from("students").select("times_landed").eq("id", a.id).single();
  const unchanged = after.data?.times_landed === 0;
  info(`update times_landed → ${attempt.error ? `error ${attempt.error.code}: ${attempt.error.message}` : `${attempt.data?.length} rows`}`);
  info(`times_landed per admin afterwards = ${after.data?.times_landed}`);
  // Column-level grant: an allowed setting must still work.
  const job = `test-job-${randomBytes(3).toString("hex")}`;
  const allowed = await a.client.from("students").update({ job }).eq("id", a.id).select("job");
  const jobOk = !allowed.error && allowed.data?.length === 1 && allowed.data[0].job === job;
  info(`update job (allowed setting) → ${allowed.error ? `error: ${allowed.error.message}` : `ok, ${allowed.data?.length} row`}`);
  report(name, refused && unchanged && jobOk, `refused=${refused}, unchanged=${unchanged}, allowed setting still editable=${jobOk}`);
}

async function check3(a: TestUser) {
  const name = "3. A cannot insert into recordings from the browser";
  const attempt = await a.client.from("recordings").insert({ student_id: a.id, topic: "sneaky" }).select("id");
  const after = await admin.from("recordings").select("id").eq("student_id", a.id);
  info(`insert → ${attempt.error ? `error ${attempt.error.code}: ${attempt.error.message}` : `${attempt.data?.length} rows`}`);
  report(name, Boolean(attempt.error) && after.data?.length === 0, `refused=${Boolean(attempt.error)}, rows for A per admin=${after.data?.length}`);
}

async function check4(a: TestUser, b: TestUser) {
  const name = "4. Storage files are not reachable without the right session";
  const path = `${b.id}/test.txt`;
  const pub = await fetch(`${URL_}/storage/v1/object/public/${BUCKET}/${path}`);
  const anon = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${path}`);
  const anonKeyOnly = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${path}`, { headers: { apikey: PUBLISHABLE } });
  const dl = await a.client.storage.from(BUCKET).download(path);
  const signed = await a.client.storage.from(BUCKET).createSignedUrl(path, 60);
  const listB = await a.client.storage.from(BUCKET).list(b.id);
  const listRoot = await a.client.storage.from(BUCKET).list();
  const bOwn = await b.client.storage.from(BUCKET).download(path); // also refused: no client policies at all
  info(`public URL, no auth → HTTP ${pub.status}`);
  info(`object URL, no auth → HTTP ${anon.status}; with publishable key only → HTTP ${anonKeyOnly.status}`);
  info(`A download B's file → ${dl.error ? "refused" : "ALLOWED"}; A signed URL for it → ${signed.error ? "refused" : "ALLOWED"}`);
  info(`A list B's folder → ${listB.error ? "error" : `${listB.data.length} items`}; A list bucket root → ${listRoot.error ? "error" : `${listRoot.data.length} items`}`);
  info(`B download own file from the browser → ${bOwn.error ? "refused (server hands out signed URLs later)" : "allowed"}`);
  const pass = !pub.ok && !anon.ok && !anonKeyOnly.ok && Boolean(dl.error) && Boolean(signed.error)
    && (listB.error !== null || listB.data.length === 0) && (listRoot.error !== null || listRoot.data.length === 0);
  report(name, pass, `public=${pub.status}, anon=${anon.status}, A-download=${dl.error ? "refused" : "allowed"}`);
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function check5() {
  const name = "5. Secret key is not in the browser code";
  const publicVarsClean = Object.entries(process.env)
    .filter(([k]) => k.startsWith("NEXT_PUBLIC_"))
    .every(([, v]) => v !== SECRET && !v?.startsWith("sb_secret_"));
  info(`NEXT_PUBLIC_* variables free of the secret key: ${publicVarsClean}`);
  if (noBuild) return report(name, false, "skipped (--no-build); run without it");

  console.log("      · running `next build` (production)…");
  const build = spawnSync("npx next build", { shell: true, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  if (build.status !== 0) {
    console.log(build.stdout?.slice(-2000), build.stderr?.slice(-2000));
    return report(name, false, `next build failed (exit ${build.status})`);
  }
  // Everything a browser can download: client JS/CSS chunks plus prerendered HTML/RSC payloads.
  const files = [
    ...walk(".next/static"),
    ...walk(".next/server/app").filter((f) => /\.(html|rsc|body|txt)$/.test(f)),
  ];
  let exact = 0, keyShaped = 0, bareLiteral = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    if (text.includes(SECRET)) exact++;
    if (/sb_secret_[A-Za-z0-9_-]{16,}/.test(text)) keyShaped++;
    if (text.includes("sb_secret_")) bareLiteral++;
  }
  info(`searched ${files.length} files under .next/static and prerendered pages`);
  info(`exact secret key value: ${exact ? `FOUND in ${exact} file(s)` : "not found"}`);
  info(`anything shaped like a secret key (sb_secret_ + 16+ chars): ${keyShaped ? `FOUND in ${keyShaped} file(s)` : "not found"}`);
  info(`bare "sb_secret_" text: ${bareLiteral} file(s)${bareLiteral ? " (supabase-js's own key-format check, `key.startsWith(\"sb_secret_\")`, not a key)" : ""}`);
  report(name, publicVarsClean && exact === 0 && keyShaped === 0, `exact=${exact ? "found" : "not found"}, key-shaped=${keyShaped ? "found" : "not found"}`);
}

async function main() {
  const probe = await fetch(`${URL_}/rest/v1/students?select=id&limit=1`, { headers: { apikey: SECRET } });
  if (probe.status !== 200) throw new Error(`schema not applied (students table probe → HTTP ${probe.status})`);

  const a = await makeUser("a");
  const b = await makeUser("b");
  console.log("test users created and signed in with the publishable key");

  // Seed from the server side (secret key), the way the app will.
  const db = admin as unknown as StudentsDb;
  const firstA = await ensureStudent(db, a.id);
  const againA = await ensureStudent(db, a.id);
  await ensureStudent(db, b.id);
  info(`ensureStudent live: first call created=${firstA}, second call created=${againA}`);
  const rec = await admin.from("recordings").insert({ id: randomUUID(), student_id: b.id, topic: "B's private talk" });
  const chat = await admin.from("chat_messages").insert({ student_id: b.id, question: "B's question", answer: "B's answer" });
  const up = await admin.storage.from(BUCKET).upload(`${b.id}/test.txt`, new Blob(["B's private recording"], { type: "text/plain" }), { upsert: true });
  if (rec.error || chat.error || up.error) throw new Error(`seeding failed: ${(rec.error ?? chat.error ?? up.error)!.message}`);
  uploaded.push(`${b.id}/test.txt`);
  console.log("seeded: students A+B, recording B, chat message B, storage recordings/<B>/test.txt\n");

  await check1(a, b);
  await check2(a);
  await check3(a);
  await check4(a, b);
}

async function cleanup() {
  if (uploaded.length) {
    const { error } = await admin.storage.from(BUCKET).remove(uploaded);
    console.log(`cleanup: storage objects removed=${!error}${error ? ` (${error.message})` : ""}`);
  }
  for (const id of created) {
    await admin.from("chat_messages").delete().eq("student_id", id);
    await admin.from("recordings").delete().eq("student_id", id);
    await admin.from("students").delete().eq("id", id);
    const { error } = await admin.auth.admin.deleteUser(id);
    console.log(`cleanup: test user + rows deleted=${!error}${error ? ` (${error.message})` : ""}`);
  }
}

(async () => {
  let crashed = false;
  try {
    await main();
  } catch (e) {
    crashed = true;
    console.error("ERROR:", e instanceof Error ? e.message : e);
  } finally {
    await cleanup();
  }
  check5(); // independent of the database, so it always runs
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${crashed ? "ABORTED" : failed ? `${failed} FAILED` : "ALL 5 PASSED"} (${results.length - failed}/5 passed)`);
  process.exit(crashed || failed || results.length < 5 ? 1 : 0);
})();
