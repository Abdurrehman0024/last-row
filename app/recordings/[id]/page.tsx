import { Suspense } from "react";
import { Screen } from "@/components/screen";
import { RecordingStatus } from "./status";

export default function RecordingPage({ params }: PageProps<"/recordings/[id]">) {
  return (
    <Suspense
      fallback={
        <Screen>
          <p className="sr-only" role="status">
            Loading your recording
          </p>
        </Screen>
      }
    >
      <Status params={params} />
    </Suspense>
  );
}

// Params are runtime data under Cache Components, so they are read inside <Suspense>.
async function Status({ params }: Pick<PageProps<"/recordings/[id]">, "params">) {
  const { id } = await params;
  return <RecordingStatus id={id} />;
}
