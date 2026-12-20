// Creates the private `clips` storage bucket if missing (public=false, no policies), verifies it is
// private, and uploads every clip listed in content/clips.json from private/lecture/clips/ (upsert).
// Idempotent. Make the clips first with scripts/make-clips.ts --verify.
// Run: npx tsx --env-file=.env.local scripts/setup-clips-bucket.ts [--no-upload] [--clips-dir <dir>]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const BUCKET = "clips";
const MANIFEST = "content/clips.json";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: existing, error: getError } = await admin.storage.getBucket(BUCKET);
  if (existing) {
    if (existing.public) {
      // The lecture audio must never be readable without a signed URL.
      const { error } = await admin.storage.updateBucket(BUCKET, { public: false });
      if (error) throw new Error(`bucket is PUBLIC and could not be made private: ${error.message}`);
      console.log(`bucket "${BUCKET}" was public; changed to private`);
    } else {
      console.log(`bucket "${BUCKET}" already exists and is private`);
    }
  } else {
    if (getError && !/not found/i.test(getError.message)) {
      throw new Error(`could not check bucket: ${getError.message}`);
    }
    const { error } = await admin.storage.createBucket(BUCKET, { public: false });
    if (error) throw new Error(`could not create bucket: ${error.message}`);
    console.log(`bucket "${BUCKET}" created (private)`);
  }

  const { data: check, error: checkError } = await admin.storage.getBucket(BUCKET);
  if (checkError || !check) throw new Error(`bucket check failed: ${checkError?.message}`);
  if (check.public) throw new Error(`bucket "${BUCKET}" is public`);
  console.log(`verified: id=${check.id} public=${check.public}`);

  if (process.argv.includes("--no-upload")) return;

  const dir = arg("--clips-dir") ?? "private/lecture/clips";
  const clips: { id: string; file: string }[] = JSON.parse(readFileSync(MANIFEST, "utf8"));
  for (const clip of clips) {
    const path = join(dir, clip.file);
    if (!existsSync(path)) throw new Error(`missing ${path}; run scripts/make-clips.ts first`);
    const { error } = await admin.storage
      .from(BUCKET)
      .upload(clip.file, readFileSync(path), { contentType: "audio/mp4", upsert: true });
    if (error) throw new Error(`upload ${clip.file} failed: ${error.message}`);
    console.log(`uploaded ${BUCKET}/${clip.file}`);
  }

  const { data: listed, error: listError } = await admin.storage.from(BUCKET).list();
  if (listError) throw new Error(`list failed: ${listError.message}`);
  const names = new Set(listed.map((f) => f.name));
  const missing = clips.filter((c) => !names.has(c.file)).map((c) => c.file);
  if (missing.length) throw new Error(`not in bucket after upload: ${missing.join(", ")}`);

  // Anonymous access must fail: fetch the public URL without a token.
  const publicUrl = admin.storage.from(BUCKET).getPublicUrl(clips[0].file).data.publicUrl;
  const anon = await fetch(publicUrl);
  if (anon.ok) throw new Error(`clip is readable without auth: ${publicUrl}`);
  console.log(`verified: ${clips.length} clips in "${BUCKET}", anonymous read refused (${anon.status})`);
}

main().catch((e) => {
  console.error("setup-clips-bucket FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
