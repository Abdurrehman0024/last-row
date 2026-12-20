// Creates the private `recordings` storage bucket if missing, and verifies it is private.
// Idempotent. Run: npx tsx --env-file=.env.local scripts/setup-storage.ts
import { createClient } from "@supabase/supabase-js";

const BUCKET = "recordings";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: existing, error: getError } = await admin.storage.getBucket(BUCKET);
  if (existing) {
    if (existing.public) {
      // Never leave recordings readable without a signed URL.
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
}

main().catch((e) => {
  console.error("setup-storage FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
