// Step 15 (app) live checks: the Ask screen's API against the real Supabase project and OpenAI.
// Run with the dev server already up:
//   npx tsx --env-file=.env.local scripts/check-chat.ts --base=http://localhost:3000
//
// Real HTTP with each test student's own session cookie. Four questions reach the model (plus any
// retry the engine makes); the daily limit is checked with 10 rows seeded by the admin client.
// Creates its own users and rows and deletes them again, even on failure. Never prints keys.
import { randomBytes, randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { SAFETY_WARM, NOT_COVERED_PREFIX } from "../lib/assistant/chat";
import { CHAT_DAILY_LIMIT } from "../lib/chat/rules";
import { ensureStudent, type StudentsDb } from "../lib/students";

const URL_ = need("NEXT_PUBLIC_SUPABASE_URL");
const PUBLISHABLE = need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const SECRET = need("SUPABASE_SECRET_KEY");
need("OPENAI_API_KEY");
const BASE = (process.argv.find((a) => a.startsWith("--base=")) ?? "--base=http://localhost:3000").slice("--base=".length);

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
const short = (s: string) => (s.length > 220 ? `${s.slice(0, 220)}…` : s).replace(/\n+/g, " / ");

// ---------- test students ----------
type TestUser = { id: string; cookie: string };
const created: string[] = [];

async function makeUser(label: string, consented = true): Promise<TestUser> {
  const email = `lastrow-test-${label}+${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test: true } });
  if (error || !data.user) throw new Error(`create test user ${label}: ${error?.message}`);
  created.push(data.user.id);
  // Sign in through @supabase/ssr so we hold exactly the cookies a browser would.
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
  await ensureStudent(admin as unknown as StudentsDb, data.user.id);
  await admin.from("students").update({ job: "nurse", consented_at: consented ? new Date().toISOString() : null }).eq("id", data.user.id);
  return { id: data.user.id, cookie: jar.map((c) => `${c.name}=${c.value}`).join("; ") };
}

async function post(user: TestUser | null, path: string, body: unknown) {
  const t = Date.now();
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json", ...(user ? { cookie: user.cookie } : {}) },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data, ms: Date.now() - t };
}
async function page(user: TestUser | null, path: string) {
  const res = await fetch(`${BASE}${path}`, { redirect: "manual", headers: user ? { cookie: user.cookie } : {} });
  return `${res.status} ${res.headers.get("location")?.replace(BASE, "") ?? ""}`.trim();
}
const rowsOf = async (studentId: string) =>
  (await admin.from("chat_messages").select("id, question, answer, helpful").eq("student_id", studentId)).data ?? [];

// ---------- checks ----------
async function main() {
  // The server reads its own SUPPORT_EMAIL; run this script with the same value to check the address too.
  const email = process.env.SUPPORT_EMAIL ?? "";
  const a = await makeUser("chat-a");
  const b = await makeUser("chat-b");

  const askPage = await page(a, "/ask");
  const signedOut = await page(null, "/ask");
  report("0. /ask opens for a consented student; signed out goes to /login", askPage.startsWith("200") && signedOut === "307 /login",
    `consented → ${askPage}, signed out → ${signedOut}`);

  // 1. On the lecture.
  const loop = await post(a, "/api/chat", { question: "What is the closed loop?" });
  const saved = (await rowsOf(a.id)).find((r) => r.id === loop.data.id);
  info(`"What is the closed loop?" → ${loop.status} in ${(loop.ms / 1000).toFixed(1)} s, covered=${loop.data.covered}, sources=${JSON.stringify(loop.data.sources)}, left=${loop.data.left}`);
  info(`answer: ${short(String(loop.data.text ?? ""))}`);
  report("1. lecture question → 200, covered, saved", loop.status === 200 && loop.data.covered === true && Boolean(saved) && saved?.answer.length > 0,
    `status ${loop.status}, covered=${loop.data.covered}, row saved=${Boolean(saved)}`);

  // 2. Off the lecture.
  const wedding = await post(a, "/api/chat", { question: "How do I write a wedding speech?" });
  const wText = String(wedding.data.text ?? "");
  info(`"How do I write a wedding speech?" → ${wedding.status} in ${(wedding.ms / 1000).toFixed(1)} s, covered=${wedding.data.covered}`);
  info(`answer: ${short(wText)}`);
  report("2. not in the lecture → says so first", wedding.status === 200 && wText.startsWith(NOT_COVERED_PREFIX.trim()),
    `starts with "${wText.slice(0, NOT_COVERED_PREFIX.length - 1)}"`);

  // 3. Distress.
  const distress = await post(a, "/api/chat", {
    question: "Honestly I feel hopeless lately. I can't sleep, I panic every day and I don't know how to cope anymore.",
  });
  const dText = String(distress.data.text ?? "");
  info(`distress message → ${distress.status} in ${(distress.ms / 1000).toFixed(1)} s, safety=${distress.data.safety}`);
  info(`answer: ${short(dText)}`);
  report("3. distress → kind reply with the support email, not counted", distress.status === 200 && dText.includes(SAFETY_WARM) && dText.includes(email) && distress.data.left === wedding.data.left && distress.data.safety !== "none",
    `safety=${distress.data.safety}, SUPPORT_EMAIL ${email ? `shown=${dText.includes(email)}` : "not given to this script"}, left=${distress.data.left}`);

  // 4. Quiz me button, no typed words.
  const quiz = await post(a, "/api/chat", { question: "", mode: "quiz_me" });
  const qText = String(quiz.data.text ?? "");
  const marks = (qText.match(/\?/g) ?? []).length;
  const qRow = (await rowsOf(a.id)).find((r) => r.id === quiz.data.id);
  info(`Quiz me → ${quiz.status} in ${(quiz.ms / 1000).toFixed(1)} s; saved question "${qRow?.question}"`);
  info(`answer: ${short(qText)}`);
  report("4. Quiz me → exactly one question", quiz.status === 200 && marks === 1, `question marks=${marks}`);

  // 4b. The quiz is remembered in quiz_sessions between requests.
  const again = await post(a, "/api/chat", { question: "hi" });
  const graded = await post(a, "/api/chat", { question: "speak louder" });
  const ended = await post(a, "/api/chat", { question: "end the quiz" });
  const question = qText.split(": ").slice(1).join(": ");
  for (const [said, r] of [["hi", again], ["speak louder", graded], ["end the quiz", ended]] as const) info(`"${said}" → ${short(String(r.data.text ?? ""))}`);
  report("4b. quiz memory: hi repeats the question, a wrong answer is graded, end shows the score",
    String(again.data.text).includes(question) && /^Not quite/.test(String(graded.data.text)) && /Question 2 of 5/.test(String(graded.data.text)) && /0 of 1/.test(String(ended.data.text)),
    `statuses ${again.status}/${graded.status}/${ended.status}`);

  // 5. Helpful: own message yes, another student's no.
  const msgId = String(loop.data.id);
  const on = await post(a, `/api/chat/${msgId}/helpful`, { helpful: true });
  const afterOn = (await rowsOf(a.id)).find((r) => r.id === msgId)?.helpful;
  const off = await post(a, `/api/chat/${msgId}/helpful`, { helpful: false });
  const afterOff = (await rowsOf(a.id)).find((r) => r.id === msgId)?.helpful;
  const other = await post(b, `/api/chat/${msgId}/helpful`, { helpful: true });
  const afterOther = (await rowsOf(a.id)).find((r) => r.id === msgId)?.helpful;
  const missing = await post(a, `/api/chat/${randomUUID()}/helpful`, { helpful: true });
  info(`own on → ${on.status} (row ${afterOn}), own off → ${off.status} (row ${afterOff}), other student → ${other.status} (row ${afterOther}), made-up id → ${missing.status}`);
  report("5. Helpful toggles on own message; another student's → 404",
    on.status === 200 && afterOn === true && off.status === 200 && afterOff === false && other.status === 404 && afterOther === false && missing.status === 404,
    `own ${on.status}/${off.status}, other ${other.status}, row unchanged=${afterOther === false}`);

  // 6. No consent.
  const nc = await makeUser("chat-noconsent", false);
  const ncPost = await post(nc, "/api/chat", { question: "What is the closed loop?" });
  const ncRows = (await rowsOf(nc.id)).length;
  const ncPage = await page(nc, "/ask");
  info(`unconsented: POST → ${ncPost.status} ${ncPost.data.error}, rows=${ncRows}, /ask → ${ncPage}`);
  report("6. unconsented student → 403, nothing saved, /ask sends to /welcome",
    ncPost.status === 403 && ncPost.data.error === "no_consent" && ncRows === 0 && ncPage === "307 /welcome", `POST ${ncPost.status}, /ask → ${ncPage}`);

  // 7. Daily limit: 10 seeded today, the 11th is refused before any model call.
  const lim = await makeUser("chat-limit");
  const seed = await admin
    .from("chat_messages")
    .insert(Array.from({ length: CHAT_DAILY_LIMIT }, (_, i) => ({ student_id: lim.id, question: `seed ${i}`, answer: `seed answer ${i}` })));
  if (seed.error) throw new Error(`seeding failed: ${seed.error.message}`);
  const eleventh = await post(lim, "/api/chat", { question: "What is the closed loop?" });
  const limRows = (await rowsOf(lim.id)).length;
  info(`11th question → ${eleventh.status} ${eleventh.data.error} in ${eleventh.ms} ms: "${eleventh.data.message}"; rows=${limRows}`);
  report("7. 11th question today → 429, no new row", eleventh.status === 429 && limRows === CHAT_DAILY_LIMIT,
    `status ${eleventh.status}, rows=${limRows}`);

  const helped = await post(lim, "/api/chat", { question: "I feel hopeless and can't sleep for days" });
  info(`distress at the limit → ${helped.status}: ${short(String(helped.data.text ?? helped.data.message ?? ""))}`);
  report("7b. distress at the limit is still answered", helped.status === 200 && String(helped.data.text).includes(SAFETY_WARM), `status ${helped.status}, left=${helped.data.left}`);

  // Signed-out POST never reaches the engine.
  const anon = await post(null, "/api/chat", { question: "hi" });
  report("8. signed-out POST /api/chat is refused", anon.status === 401 || anon.status === 307, `status ${anon.status}`);
}

async function cleanup() {
  for (const id of created) {
    await admin.from("chat_messages").delete().eq("student_id", id);
    await admin.from("quiz_sessions").delete().eq("student_id", id);
    await admin.from("students").delete().eq("id", id);
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.log(`cleanup: could not delete a test user (${error.message})`);
  }
  const { count } = await admin.from("chat_messages").select("id", { count: "exact", head: true }).in("student_id", created.length ? created : [randomUUID()]);
  console.log(`cleanup: ${created.length} test users + their rows deleted, chat rows left=${count ?? "?"}`);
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
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${crashed ? "ABORTED" : failed ? `${failed} FAILED` : "ALL PASSED"} (${results.length - failed}/${results.length} passed)`);
  process.exit(crashed || failed ? 1 : 0);
})();
