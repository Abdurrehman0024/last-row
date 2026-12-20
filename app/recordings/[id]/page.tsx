import { Suspense } from "react";
import { Screen } from "@/components/screen";
import { loadCards } from "@/lib/assistant/cards";
import { teachings } from "@/lib/assistant/teach";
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
  // "What Waqas teaches": his lines for each fix, read from the lecture cards on the server.
  return <RecordingStatus id={id} teach={teachings(loadCards())} />;
}
