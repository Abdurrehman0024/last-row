// Steps 10–13 live checks: record → upload → process, against the real Supabase project,
// ElevenLabs and OpenAI. Run: npx tsx --env-file=.env.local scripts/check-recordings.ts
//   --base=http://localhost:3000   use an already running dev server instead of starting one
//
// Real HTTP to a local `next dev` with each test student's own session cookie for the main path
// (samples 1–4, another student's id, the daily limit). Failure injection (wrong ElevenLabs key)
// and the race/stale-claim cases call the same processRecording() the route handler wraps,
// with a cached transcript, so each sample is transcribed by ElevenLabs only once.
// Creates its own users/rows/files and deletes them again, even on failure. Never prints keys.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Transcript } from "../lib/engine/types";
import { BUCKET, DAILY_LIMIT } from "../lib/recordings/rules";
import { createRecording, homeSummary, processRecording } from "../lib/recordings/service";
import { homeFixLine } from "../lib/home";
import { ensureStudent, type StudentsDb } from "../lib/students";

const URL_ = need("NEXT_PUBLIC_SUPABASE_URL");
const PUBLISHABLE = need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const SECRET = need("SUPABASE_SECRET_KEY");
need("ELEVENLABS_API_KEY");
need("OPENAI_API_KEY");
const baseArg = process.argv.find((a) => a.startsWith("--base="));
const PORT = 3100;
const BASE = baseArg ? baseArg.slice("--base=".length) : `http://localhost:${PORT}`;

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
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

// ---------- test students ----------
type TestUser = { id: string; cookie: string; client: SupabaseClient };
const created: string[] = [];

async function makeUser(label: string, consented = true): Promise<TestUser> {
  const email = `lastrow-test-${label}+${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test: true } });
  if (error || !data.user) throw new Error(`create test user ${label}: ${error?.message}`);
  created.push(data.user.id);

  // Sign in through @supabase/ssr so we get exactly the cookies a browser would hold.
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
  const cookie = jar.map((c) => `${c.name}=${c.value}`).join("; ");

  const client = createClient(URL_, PUBLISHABLE, clientOpts);
  const s2 = await client.auth.signInWithPassword({ email, password });
  if (s2.error) throw new Error(`sign in (browser client) ${label}: ${s2.error.message}`);
  await ensureStudent(admin as unknown as StudentsDb, data.user.id);
  // Step 13: recording needs consent. Most test students have agreed (as on the Welcome page).
  if (consented) await admin.from("students").update({ consented_at: new Date().toISOString() }).eq("id", data.user.id);
  return { id: data.user.id, cookie, client };
}

async function http(user: TestUser | null, path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json", ...(user ? { cookie: user.cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, string>;
  return { status: res.status, data };
}

const sampleAudio = (n: number) => new Blob([readFileSync(`samples/${n}.m4a`)], { type: "audio/mp4" });
const cachedTranscript = (n: number): Transcript => JSON.parse(readFileSync(`samples/${n}.m4a.json`, "utf8"));
const sampleSeconds = (n: number) => {
  const w = cachedTranscript(n).words;
  return w.length ? w.at(-1)!.end - w[0].start : 0;
};

async function row(id: string) {
  const { data } = await admin
    .from("recordings")
    .select("status, fix, error, feedback, checks, seconds, processing_started_at")
    .eq("id", id)
    .single();
  return data!;
}
async function progress(studentId: string) {
  const { data } = await admin.from("students").select("current_fix, times_landed").eq("id", studentId).single();
  return data as { current_fix: string | null; times_landed: number };
}

/** Create the row and upload the audio the way the phone does (signed URL, student's own client). */
async function createAndUpload(user: TestUser, audio: Blob, viaHttp: boolean) {
  const res = viaHttp
    ? await http(user, "/api/recordings", { mimeType: "audio/mp4" })
    : await createRecording(admin, user.id, "audio/mp4").then((r) => ({ status: r.status, data: r.body as Record<string, string> }));
  if (res.status !== 201) throw new Error(`create recording → ${res.status} ${JSON.stringify(res.data)}`);
  const up = await user.client.storage.from(BUCKET).uploadToSignedUrl(res.data.path, res.data.token, audio, { contentType: "audio/mp4" });
  if (up.error) throw new Error(`signed upload failed: ${up.error.message}`);
  return res.data.id;
}

// ---------- checks ----------
const EXPECTED: Record<number, string | null> = { 1: null, 2: "pauses", 3: "structure", 4: null };
const timings: { sample: number; audio: number; ms: number }[] = [];

async function checkSamples() {
  for (const n of [1, 2, 3, 4]) {
    const name = `1.${n} sample ${n}: create → signed upload → process (real transcribe) → fix ${EXPECTED[n] ?? "none"}`;
    try {
      const s = await makeUser(`s${n}`);
      const id = await createAndUpload(s, sampleAudio(n), true);
      const objectPath = `${s.id}/${id}.m4a`;
      const stored = await admin.storage.from(BUCKET).exists(objectPath);
      const t0 = Date.now();
      const res = await http(s, `/api/recordings/${id}/process`);
      const ms = Date.now() - t0;
      timings.push({ sample: n, audio: sampleSeconds(n), ms });
      const r = await row(id);
      const p = await progress(s.id);
      // What the student's browser can read (RLS): feedback yes.
      const own = await s.client.from("recordings").select("status, feedback").eq("id", id).maybeSingle();
      info(`stored at recordings/<student>/<id>.m4a: ${stored.data}; process → HTTP ${res.status} in ${secs(ms)} (audio ${sampleSeconds(n).toFixed(0)} s)`);
      info(`row: status=${r.status} fix=${r.fix ?? "none"} seconds=${r.seconds}; student: current_fix=${p.current_fix ?? "none"} times_landed=${p.times_landed}; checks=${JSON.stringify(r.checks)}`);
      if (r.feedback) info(`feedback.fix: "${String((r.feedback as { fix: string }).fix).slice(0, 160)}"`);
      const pass = res.status === 200 && r.status === "done" && (r.fix ?? null) === EXPECTED[n]
        && (p.current_fix ?? null) === EXPECTED[n] && own.data?.status === "done" && Boolean(own.data?.feedback);
      report(name, pass, `status=${r.status}, fix=${r.fix ?? "none"} (terminal: ${EXPECTED[n] ?? "none"})`);
    } catch (e) {
      report(name, false, `error: ${e instanceof Error ? e.message : e}`);
    }
  }
}

async function checkTwice() {
  const name = "2. process tapped twice at once → progress moves once";
  const u = await makeUser("twice");
  await admin.from("students").update({ current_fix: "pauses", times_landed: 0 }).eq("id", u.id);
  const id = await createAndUpload(u, sampleAudio(4), false);
  let calls = 0;
  const transcribe = async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 1500)); // keep the first call busy while the second arrives
    return cachedTranscript(4);
  };
  const [a, b] = await Promise.all([
    processRecording({ db: admin, transcribe }, u.id, id),
    processRecording({ db: admin, transcribe }, u.id, id),
  ]);
  const p = await progress(u.id);
  const r = await row(id);
  info(`call A → ${a.status} ${JSON.stringify(a.body)}; call B → ${b.status} ${JSON.stringify(b.body)}`);
  info(`engine ran ${calls}x; row status=${r.status} checks=${JSON.stringify(r.checks)}; student: pauses/0 → ${p.current_fix}/${p.times_landed}`);
  const statuses = [a.status, b.status].sort();
  const oneNotClaimed = [a, b].filter((x) => x.body.error === "not_claimed").length === 1;
  // pauses landed once → times_landed 1 (twice would have moved on to the next fix).
  const landed = (r.checks as Record<string, string> | null)?.pauses === "landed";
  const expected = landed ? { f: "pauses", t: 1 } : { f: "pauses", t: 0 };
  const pass = calls === 1 && statuses[0] === 200 && statuses[1] === 409 && oneNotClaimed && r.status === "done"
    && p.current_fix === expected.f && p.times_landed === expected.t;
  report(name, pass, `engine runs=${calls}, one "already processing"=${oneNotClaimed}, progress ${p.current_fix}/${p.times_landed} (expected ${expected.f}/${expected.t})`);
}

async function checkFailedThenRetry() {
  const name = "3. wrong ElevenLabs key → failed; retry works once fixed";
  const u = await makeUser("fail");
  const id = await createAndUpload(u, sampleAudio(2), false);
  const before = await progress(u.id);
  const logs: string[] = [];
  const badKey = async (): Promise<Transcript> => {
    throw Object.assign(new Error("Status code: 401 Body: invalid_api_key"), { name: "ElevenLabsError", statusCode: 401 });
  };
  const first = await processRecording({ db: admin, transcribe: badKey, log: (l) => logs.push(l) }, u.id, id);
  const r1 = await row(id);
  const mid = await progress(u.id);
  info(`with bad key → ${first.status} ${JSON.stringify(first.body)}; row status=${r1.status} error=${r1.error}`);
  info(`server log line: ${logs.join(" | ")}`);
  // "Key fixed": the student taps Try again, which calls the same process route again.
  const second = await processRecording({ db: admin, transcribe: async () => cachedTranscript(2) }, u.id, id);
  const r2 = await row(id);
  const after = await progress(u.id);
  info(`retry → ${second.status} ${JSON.stringify(second.body)}; row status=${r2.status} fix=${r2.fix}; progress ${before.current_fix}/${before.times_landed} → ${mid.current_fix}/${mid.times_landed} → ${after.current_fix}/${after.times_landed}`);
  const logSafe = logs.length === 1 && !logs[0].includes(process.env.ELEVENLABS_API_KEY!) && !/invalid_api_key/.test(logs[0]);
  // "<step>:<kind>" (lib/failures.ts): a rejected key is something only the owner can fix.
  const pass = first.status === 500 && r1.status === "failed" && r1.error === "transcribe_failed:setup"
    && mid.current_fix === before.current_fix && mid.times_landed === before.times_landed
    && second.status === 200 && r2.status === "done" && r2.fix === "pauses" && logSafe;
  report(name, pass, `failed with code ${r1.error}, progress untouched while failed, retry → ${r2.status}, log has no speech/keys=${logSafe}`);
}

async function checkOtherStudentAndStale() {
  const owner = await makeUser("owner");
  const intruder = await makeUser("intruder");
  const id = await createAndUpload(owner, sampleAudio(3), false);

  {
    const name = "5. another student's recording id → refused, nothing changes";
    const proc = await http(intruder, `/api/recordings/${id}/process`);
    const renew = await http(intruder, `/api/recordings/${id}/upload-url`);
    const anon = await http(null, `/api/recordings/${id}/process`);
    const direct = await intruder.client.rpc("claim_recording", { p_id: id, p_student: owner.id });
    const r = await row(id);
    info(`intruder process → ${proc.status} ${JSON.stringify(proc.data)}; upload-url → ${renew.status}; logged out → ${anon.status} (proxy redirect to /login)`);
    info(`intruder calling claim_recording directly from the browser → ${direct.error ? `refused (${direct.error.code})` : "ALLOWED"}`);
    info(`owner's row afterwards: status=${r.status}`);
    report(name, proc.status === 404 && renew.status === 404 && anon.status !== 200 && Boolean(direct.error) && r.status === "created",
      `process=${proc.status}, upload-url=${renew.status}, rpc from browser refused=${Boolean(direct.error)}, row still created=${r.status === "created"}`);
  }

  {
    const name = "4. server stopped halfway: claim taken over after 3 min, refused at 1 min";
    const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    await admin.from("recordings").update({ status: "processing", processing_started_at: ago(1) }).eq("id", id);
    let calls = 0;
    const transcribe = async () => (calls++, cachedTranscript(3));
    const fresh = await processRecording({ db: admin, transcribe }, owner.id, id);
    const r1 = await row(id);
    await admin.from("recordings").update({ processing_started_at: ago(4) }).eq("id", id);
    const stale = await processRecording({ db: admin, transcribe }, owner.id, id);
    const r2 = await row(id);
    const p = await progress(owner.id);
    info(`processing since 1 min → ${fresh.status} ${JSON.stringify(fresh.body)}, row status=${r1.status}`);
    info(`processing since 4 min → ${stale.status} ${JSON.stringify(stale.body)}, row status=${r2.status} fix=${r2.fix}; student current_fix=${p.current_fix}`);
    report(name, fresh.status === 409 && r1.status === "processing" && stale.status === 200 && r2.status === "done" && calls === 1,
      `1 min → refused (${fresh.status}), 4 min → ${r2.status}, engine runs=${calls}`);
  }
}

async function checkNoAudioAndLimit() {
  const u = await makeUser("limit");
  {
    const name = "7a. process before the upload finished → refused, row untouched";
    const c = await http(u, "/api/recordings", { mimeType: "audio/webm;codecs=opus" });
    const p = await http(u, `/api/recordings/${c.data.id}/process`);
    const r = await row(c.data.id);
    info(`create (webm) → ${c.status}, path ends .webm=${String(c.data.path).endsWith(".webm")}; process without audio → ${p.status} ${JSON.stringify(p.data)}; status=${r.status}`);
    report(name, c.status === 201 && String(c.data.path).endsWith(".webm") && p.status === 409 && p.data.error === "no_audio" && r.status === "created",
      `process → ${p.status} ${p.data.error}`);
  }
  {
    const name = `7. ${DAILY_LIMIT + 1}th recording of the day → refused with a friendly message`;
    const codes: number[] = [];
    for (let i = 0; i < DAILY_LIMIT - 1; i++) codes.push((await http(u, "/api/recordings", { mimeType: "audio/mp4" })).status);
    const fourth = await http(u, "/api/recordings", { mimeType: "audio/mp4" });
    const bad = await http(u, "/api/recordings", { mimeType: "text/html" });
    const { count } = await admin.from("recordings").select("id", { count: "exact", head: true }).eq("student_id", u.id);
    info(`recordings 2–3 → ${codes.join(", ")}; 4th → ${fourth.status} "${fourth.data.message}"; rows for student=${count}`);
    info(`unsupported mimeType → ${bad.status} ${bad.data.error}`);
    report(name, codes.every((c) => c === 201) && fourth.status === 429 && fourth.data.error === "daily_limit" && count === DAILY_LIMIT,
      `4th → ${fourth.status}, rows=${count}`);
  }
}

async function checkConsent() {
  const name = "8. no recording before consent: server refuses, pages send the student to /welcome (and /record to /home after)";
  const u = await makeUser("noconsent", false);
  const post = await http(u, "/api/recordings", { mimeType: "audio/mp4" });
  const { count } = await admin.from("recordings").select("id", { count: "exact", head: true }).eq("student_id", u.id);
  const page = async (user: TestUser, path: string) => {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual", headers: { cookie: user.cookie } });
    return `${res.status} ${res.headers.get("location")?.replace(BASE, "") ?? ""}`.trim();
  };
  const home = await page(u, "/home");
  const record = await page(u, "/record");
  const welcome = await page(u, "/welcome");
  // The student ticks the box (the Welcome action writes the same columns as the student).
  const save = await u.client
    .from("students")
    .update({ job: "tester", practice_days: [1, 3, 5], time_zone: "Europe/London", consented_at: new Date().toISOString() })
    .eq("id", u.id)
    .select("id");
  const homeAfter = await page(u, "/home");
  const welcomeAfter = await page(u, "/welcome");
  // Recording lives on Home now: old /record links land there (one tap on Home starts recording).
  const recordAfter = await page(u, "/record");
  const postAfter = await http(u, "/api/recordings", { mimeType: "audio/mp4" });
  info(`before consent: POST /api/recordings → ${post.status} ${post.data.error}; rows=${count}; /home → ${home}; /record → ${record}; /welcome → ${welcome}`);
  info(`student saves Welcome as themselves → ${save.error ? `error ${save.error.message}` : "ok"}; /home → ${homeAfter}; /welcome → ${welcomeAfter}; /record → ${recordAfter}; POST → ${postAfter.status}`);
  report(
    name,
    post.status === 403 && post.data.error === "no_consent" && count === 0 && home === "307 /welcome" && record === "307 /welcome"
      && welcome.startsWith("200") && !save.error && homeAfter.startsWith("200") && welcomeAfter === "307 /home" && recordAfter === "307 /home" && postAfter.status === 201,
    `POST before consent → ${post.status}, rows=${count}, after consent → ${postAfter.status}`,
  );
}

async function checkFixOnHome() {
  const name = "9. Home's one fix: stays after landing once, changes after landing twice (sample 4, all landed)";
  const u = await makeUser("fixhome");
  const line = async () => homeFixLine((await progress(u.id)).current_fix as never, (await homeSummary(admin, u.id)).hasFeedback);
  // Start one landing in: pauses landed once already.
  await admin.from("students").update({ current_fix: "pauses", times_landed: 1 }).eq("id", u.id);
  const id = await createAndUpload(u, sampleAudio(4), false);
  const res = await processRecording({ db: admin, transcribe: async () => cachedTranscript(4) }, u.id, id);
  const r = await row(id);
  const p = await progress(u.id);
  const after = await line();
  const pausesLanded = (r.checks as Record<string, string> | null)?.pauses === "landed";
  const summary = await homeSummary(admin, u.id);
  info(`pauses/1 → process sample 4 → ${res.status}; checks=${JSON.stringify(r.checks)}; student → ${p.current_fix ?? "none"}/${p.times_landed}`);
  info(`Home now shows: "${after}"; topic moved on to "${summary.topic}"; sample 4 is ${Number(r.seconds).toFixed(0)} s, practice days this week=${summary.practised}`);
  const moved = pausesLanded ? p.current_fix !== "pauses" && p.times_landed === 0 : p.current_fix === "pauses" && p.times_landed === 1;
  const lineOk = after === homeFixLine((p.current_fix as never) ?? null, true) && (pausesLanded ? !/brief pause before moving/.test(after ?? "") : true);
  report(name, res.status === 200 && moved && lineOk && summary.practised === (Number(r.seconds) >= 45 ? 1 : 0),
    pausesLanded ? `landed a 2nd time → fix moved to ${p.current_fix ?? "none (harder goal)"}` : "pauses not landed this time → fix stayed (the model judged differently)");
}

// ---------- dev server ----------
let dev: ChildProcess | null = null;
async function startDev() {
  if (baseArg) return;
  console.log(`starting next dev on port ${PORT}…`);
  dev = spawn(`npx next dev -p ${PORT}`, { shell: true, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  dev.stdout?.on("data", (d) => (out += d));
  dev.stderr?.on("data", (d) => (out += d));
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/login`, { redirect: "manual" });
      if (r.status === 200) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
    if (i === 119) throw new Error(`dev server did not start:\n${out.slice(-1500)}`);
  }
  // Compile the API routes once, so timing measures processing, not first-request compilation.
  const warm = await fetch(`${BASE}/api/recordings/${randomUUID()}/process`, { method: "POST", redirect: "manual" });
  await fetch(`${BASE}/api/recordings`, { method: "POST", redirect: "manual" });
  console.log(`dev server up (warm-up → HTTP ${warm.status})`);
  // Server-side log lines from the app (e.g. "[process] … failed: transcribe_failed") would appear in `out`.
}
function stopDev() {
  if (!dev?.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(dev.pid), "/T", "/F"], { stdio: "ignore" });
  else dev.kill("SIGTERM");
  console.log("dev server stopped");
}

async function cleanup() {
  for (const id of created) {
    const { data: files } = await admin.storage.from(BUCKET).list(id);
    if (files?.length) await admin.storage.from(BUCKET).remove(files.map((f) => `${id}/${f.name}`));
    await admin.from("recordings").delete().eq("student_id", id);
    await admin.from("students").delete().eq("id", id);
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.log(`cleanup: could not delete a test user (${error.message})`);
  }
  const left = await Promise.all(created.map((id) => admin.storage.from(BUCKET).list(id)));
  const files = left.reduce((n, l) => n + (l.data?.length ?? 0), 0);
  console.log(`cleanup: ${created.length} test users + their rows deleted, storage files left=${files}`);
}

async function main() {
  // Migration probe: on a made-up id the function must answer "no row", not "does not exist".
  const probe = await admin.rpc("claim_recording", { p_id: randomUUID(), p_student: randomUUID() });
  const probe2 = await admin.rpc("finish_recording", {
    p_id: randomUUID(), p_student: randomUUID(), p_claimed_at: new Date().toISOString(), p_seconds: 0,
    p_transcript: {}, p_checks: {}, p_feedback: {}, p_expected_fix: null, p_expected_landed: 0, p_next_fix: null, p_next_landed: 0,
  });
  if (probe.error || probe2.error) {
    console.log(`MIGRATION NOT APPLIED: claim_recording → ${probe.error?.code ?? "ok"}, finish_recording → ${probe2.error?.code ?? "ok"}`);
    console.log("Run supabase/migrations/002_process_recording.sql in the Supabase SQL editor, then run this again.");
    process.exit(2);
  }
  info(`migration present: claim_recording(unknown id) → ${JSON.stringify(probe.data)}, finish_recording(unknown id) → ${JSON.stringify(probe2.data)}`);

  await startDev();
  await checkSamples();
  await checkTwice();
  await checkFailedThenRetry();
  await checkOtherStudentAndStale();
  await checkNoAudioAndLimit();
  await checkConsent();
  await checkFixOnHome();

  const longest = timings.sort((a, b) => b.audio - a.audio)[0];
  if (longest) {
    const name = "6. longest sample processed in under 60 s";
    info(`timings (HTTP process call, local dev): ${timings.map((t) => `#${t.sample} ${t.audio.toFixed(0)} s audio → ${secs(t.ms)}`).join("; ")}`);
    report(name, longest.ms < 60_000, `sample ${longest.sample} (${longest.audio.toFixed(0)} s of audio, not 2 minutes) → ${secs(longest.ms)}`);
  }
  console.log("\nNOT RUN  phone checks (iPhone Safari, Android Chrome, airplane-mode retry, lock mid-recording, refuse mic/camera): need the HTTPS preview");
}

(async () => {
  let crashed = false;
  try {
    await main();
  } catch (e) {
    crashed = true;
    console.error("ERROR:", e instanceof Error ? e.message : e);
  } finally {
    await cleanup().catch((e) => console.error("cleanup failed:", e instanceof Error ? e.message : e));
    stopDev();
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${crashed ? "ABORTED" : failed ? `${failed} FAILED` : "ALL PASSED"} (${results.length - failed}/${results.length} passed)`);
  process.exit(crashed || failed ? 1 : 0);
})();
