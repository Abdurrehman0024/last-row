import { createReadStream, existsSync, readFileSync, writeFileSync, type ReadStream } from "node:fs";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import type { Transcript } from "./types";

// Used by the app: give it the audio downloaded from storage.
export async function transcribe(file: ReadStream | Blob): Promise<Transcript> {
  // Reads ELEVENLABS_API_KEY. The SDK's own default waits 240 s per try, longer than the process
  // route may run (120 s). 45 s with one retry (the SDK retries 408, 429 and 5xx with backoff)
  // keeps a slow or busy Scribe inside the time budget in service.ts, so the student gets a
  // clear "try again" instead of a page that waits forever. A 3 minute talk transcribes in seconds.
  const client = new ElevenLabsClient({ timeoutInSeconds: 45, maxRetries: 1 });
  const res = await client.speechToText.convert({
    file,
    modelId: "scribe_v2",
    timestampsGranularity: "word",
  });
  if (!("words" in res)) throw new Error("Unexpected Scribe response");

  const spoken = res.words.filter((w) => w.type === "word");
  return {
    text: res.text,
    language: res.languageCode,
    clarity: spoken.reduce((sum, w) => sum + Math.exp(w.logprob), 0) / Math.max(spoken.length, 1),
    words: spoken.map((w) => ({ text: w.text, start: w.start ?? 0, end: w.end ?? 0 })),
  };
}

// Used by scripts and tests: saves the result, so each sample is paid for once.
export async function transcribeSample(path: string): Promise<Transcript> {
  const cache = `${path}.json`;
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  const transcript = await transcribe(createReadStream(path));
  writeFileSync(cache, JSON.stringify(transcript, null, 2));
  return transcript;
}
