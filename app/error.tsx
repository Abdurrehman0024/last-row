"use client"; // Error boundaries must be Client Components

import { PageError } from "@/components/page-error";

// Any page that throws while loading (for example the database is down) lands here instead of
// Next's default error screen. The server side of the crash is logged by instrumentation.ts.
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <PageError error={error} retry={retry} />;
}
