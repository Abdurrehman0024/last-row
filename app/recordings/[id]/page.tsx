import { Suspense } from "react";
import { WAIT, WaitScreen } from "@/components/waiting";
import { loadCards } from "@/lib/assistant/cards";
import { teachings } from "@/lib/assistant/teach";
import { RecordingStatus } from "./status";

export default function RecordingPage({ params }: PageProps<"/recordings/[id]">) {
  return (
    <Suspense fallback={<WaitScreen {...WAIT.opening} />}>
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
