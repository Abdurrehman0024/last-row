// Read the app's event log (lib/log.ts, table app_events): what failed, why, and what the student saw.
// Run: npx tsx --env-file=.env.local scripts/logs.ts [--hours=24] [--level=error|warn] [--area=recording] [--limit=50] [--tests]
// Newest first. Events from the check scripts' test users (details.test, see lib/log.ts) are hidden
// unless --tests is given; then they are marked TEST. Prints ids, never speech or keys (the table holds none).
import { createClient } from "@supabase/supabase-js";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const hours = Number(arg("hours") ?? 24);
const limit = Number(arg("limit") ?? 50);
const level = arg("level");
const area = arg("area");
const showTests = process.argv.includes("--tests");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is not set (run with --env-file=.env.local)");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function main() {
  let q = db
    .from("app_events")
    .select("created_at, level, area, message, kind, service, student_id, recording_id, details")
    .gte("created_at", new Date(Date.now() - hours * 3_600_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(limit);
  if (level) q = q.eq("level", level);
  if (area) q = q.eq("area", area);

  const { data: all, error } = await q;
  if (error) {
    console.error(`Couldn't read app_events: ${error.message}. Has supabase/migrations/003_app_events.sql been run?`);
    return void (process.exitCode = 1);
  }
  const isTest = (e: { details: unknown }) => (e.details as { test?: unknown } | null)?.test === true;
  const data = showTests ? all : all.filter((e) => !isTest(e));
  const hidden = all.length - data.length;
  const hiddenNote = hidden ? `${hidden} event(s) from the check scripts hidden (add --tests to see them).` : "";
  if (!data.length) {
    console.log(`Nothing logged in the last ${hours} h${level ? ` at level ${level}` : ""}${area ? ` in ${area}` : ""}.`);
    if (hiddenNote) console.log(hiddenNote);
    return;
  }

  const counts = new Map<string, number>();
  for (const e of data) counts.set(`${e.level} ${e.area}${e.kind ? ` (${e.kind})` : ""}`, (counts.get(`${e.level} ${e.area}${e.kind ? ` (${e.kind})` : ""}`) ?? 0) + 1);
  console.log(`${data.length} event(s) in the last ${hours} h: ${[...counts].map(([k, n]) => `${n} ${k}`).join(", ")}`);
  console.log(hiddenNote ? `${hiddenNote}\n` : "");

  for (const e of data) {
    const when = new Date(e.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium" });
    const ids = [e.recording_id && `recording ${e.recording_id}`, e.student_id && `student ${e.student_id}`].filter(Boolean).join(", ");
    console.log(`${when}  ${isTest(e) ? "TEST " : ""}${String(e.level).toUpperCase()}  ${e.area}${e.kind ? ` / ${e.kind}` : ""}${e.service ? ` / ${e.service}` : ""}`);
    console.log(`  ${e.message}`);
    if (ids) console.log(`  ${ids}`);
    console.log();
  }
}

main();
