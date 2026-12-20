import { Suspense } from "react";
import Link from "next/link";
import { RecordingStatus } from "./status";

export default function RecordingPage({ params }: PageProps<"/recordings/[id]">) {
  return (
    <main>
      <h1>Your recording</h1>
      <p>
        <Link href="/home">Back home</Link>
      </p>
      <Suspense fallback={<p>Loading…</p>}>
        <Status params={params} />
      </Suspense>
    </main>
  );
}

// Params are runtime data under Cache Components, so they are read inside <Suspense>.
async function Status({ params }: Pick<PageProps<"/recordings/[id]">, "params">) {
  const { id } = await params;
  return <RecordingStatus id={id} />;
}
