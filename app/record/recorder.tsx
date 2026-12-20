"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, UserRound } from "lucide-react";
import { startRecording } from "@/lib/recorder";
import { createClient } from "@/lib/supabase/client";
import { BUCKET, DAILY_LIMIT_MESSAGE, MAX_SECONDS, MIN_SECONDS, contentTypeFor, extensionFor } from "@/lib/recordings/rules";
import { deletePending, listPending, rekeyPending, savePending, type Pending } from "@/lib/recordings/pending";
import { Screen } from "@/components/screen";
import { RecordButton } from "@/components/record-button";
import { Spotlight } from "@/components/spotlight";
import { Notice } from "@/components/notice";
import { Button } from "@/components/ui/button";

type Stage =
  | { name: "idle" }
  | { name: "starting" }
  | { name: "recording" }
  | { name: "interrupted"; take: Pending; why: string }
  | { name: "too_short"; why?: string }
  | { name: "uploading" }
  | { name: "upload_failed"; take: Pending; message: string }
  | { name: "limit"; message: string }
  | { name: "mic_error"; message: string };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

async function postJson(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // A lost session gets redirected to the login page (HTML), so don't trust res.json() blindly.
  const data = (await res.json().catch(() => ({ error: "not_logged_in" }))) as Record<string, string>;
  return { status: res.redirected ? 401 : res.status, data };
}

function micMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (typeof navigator !== "undefined" && !navigator.mediaDevices)
    return "This page can't reach your microphone. Open Last Row from its https:// link in Safari or Chrome.";
  if (typeof MediaRecorder === "undefined")
    return "This browser can't record audio. Please update it, or use Safari on iPhone or Chrome on Android.";
  if (name === "NotAllowedError" || name === "SecurityError")
    return [
      "Last Row needs your microphone to hear your talk. It was blocked.",
      "iPhone (Safari): tap \"aA\" in the address bar → Website Settings → Microphone → Allow. Or Settings → Safari → Microphone → Allow.",
      "Android (Chrome): tap the icon left of the address → Permissions → Microphone → Allow.",
      "Then reload this page and tap Start again. The camera is optional.",
    ].join("\n");
  if (name === "NotFoundError") return "We couldn't find a microphone on this device.";
  if (name === "NotReadableError" || name === "AbortError")
    return "Your microphone is busy in another app (a call, or another recording). Close it and try again.";
  return "We couldn't start the microphone. Reload the page and try again.";
}

export function Recorder({ topic, left }: { topic: string; left: number }) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>(left > 0 ? { name: "idle" } : { name: "limit", message: "" });
  const [elapsed, setElapsed] = useState(0);
  const [cameraOn, setCameraOn] = useState(true);
  const [waiting, setWaiting] = useState<Pending[]>([]);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const stopRef = useRef<(() => Promise<Blob>) | null>(null);
  const startedAt = useRef(0);

  useEffect(() => {
    listPending().then(setWaiting);
  }, []);

  // Upload a take: create the row (or renew the URL), upload straight to storage, then go to its page.
  const send = useCallback(
    async (take: Pending) => {
      setStage({ name: "uploading" });
      let id = take.recordingId;
      let path: string;
      let token: string;
      if (!id) {
        const created = await postJson("/api/recordings", { mimeType: take.mimeType }).catch(() => null);
        if (!created) return setStage({ name: "upload_failed", take, message: "No connection. Your recording is safe on this phone." });
        if (created.status === 429) return setStage({ name: "limit", message: created.data.message });
        if (created.status === 403 && created.data.error === "no_consent") return router.push("/welcome");
        if (created.status === 401) return setStage({ name: "upload_failed", take, message: "Please log in again, then come back here. Your recording is safe on this phone." });
        if (created.status !== 201) return setStage({ name: "upload_failed", take, message: created.data.message ?? "Upload failed. Your recording is safe on this phone." });
        id = created.data.id;
        path = created.data.path;
        token = created.data.token;
        take = await rekeyPending(take, id);
      } else {
        const renewed = await postJson(`/api/recordings/${id}/upload-url`).catch(() => null);
        if (!renewed) return setStage({ name: "upload_failed", take, message: "No connection. Your recording is safe on this phone." });
        if (renewed.status === 409) {
          // Already uploaded earlier (the confirmation just got lost).
          await deletePending(take.key);
          return router.push(`/recordings/${id}`);
        }
        if (renewed.status !== 200) return setStage({ name: "upload_failed", take, message: "Upload failed. Your recording is safe on this phone." });
        path = renewed.data.path;
        token = renewed.data.token;
      }

      const ext = extensionFor(take.mimeType) ?? "webm";
      const up = await createClient()
        .storage.from(BUCKET)
        .uploadToSignedUrl(path, token, take.blob, { contentType: contentTypeFor(ext) })
        .catch((e: unknown) => ({ error: e }));
      if (up.error) return setStage({ name: "upload_failed", take, message: "Upload failed. Your recording is safe on this phone." });

      await deletePending(take.key);
      router.push(`/recordings/${id}`); // that page starts the processing
    },
    [router],
  );

  const stop = useCallback(
    async (why: "button" | "time" | "hidden" | "mic_lost") => {
      const stopFn = stopRef.current;
      if (!stopFn) return;
      stopRef.current = null; // one stop only, whatever triggered it
      const blob = await stopFn();
      const seconds = (Date.now() - startedAt.current) / 1000;
      if (preview.current) preview.current.srcObject = null;
      setStream(null);
      if (seconds < MIN_SECONDS || blob.size === 0) {
        const reason = why === "hidden" || why === "mic_lost" ? "The recording stopped early. " : "";
        return setStage({ name: "too_short", why: `${reason}That was under ${MIN_SECONDS} seconds, too short to coach.` });
      }
      const take: Pending = {
        key: `local-${Date.now()}`,
        recordingId: null,
        blob,
        mimeType: blob.type,
        seconds: Math.min(seconds, MAX_SECONDS),
        savedAt: Date.now(),
      };
      await savePending(take); // on the device before anything touches the network
      if (why === "hidden" || why === "mic_lost") {
        const what = why === "hidden" ? "you left the page or locked the phone" : "the microphone was taken away";
        return setStage({ name: "interrupted", take, why: `The recording stopped because ${what}. We kept the ${fmt(seconds)} you recorded.` });
      }
      await send(take);
    },
    [send],
  );

  // Stop at 3 minutes, and stop cleanly (keeping the take) if the page is hidden or the mic ends.
  useEffect(() => {
    if (stage.name !== "recording") return;
    const tick = setInterval(() => {
      const s = (Date.now() - startedAt.current) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS) stop("time");
    }, 250);
    const onHidden = () => document.visibilityState === "hidden" && stop("hidden");
    document.addEventListener("visibilitychange", onHidden);
    const track = (preview.current?.srcObject as MediaStream | null)?.getAudioTracks()[0];
    const onEnded = () => stop("mic_lost");
    track?.addEventListener("ended", onEnded);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onHidden);
      track?.removeEventListener("ended", onEnded);
    };
  }, [stage.name, stop]);

  async function start() {
    if (!preview.current) return;
    setStage({ name: "starting" });
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") throw new Error("unsupported");
      stopRef.current = await startRecording(preview.current);
      const live = preview.current.srcObject as MediaStream;
      setCameraOn(live.getVideoTracks().length > 0);
      setStream(live); // the spotlight listens to this same stream
      startedAt.current = Date.now();
      setElapsed(0);
      setStage({ name: "recording" });
    } catch (e) {
      setStage({ name: "mic_error", message: micMessage(e) });
    }
  }

  async function discard(take: Pending) {
    await deletePending(take.key);
    setWaiting((w) => w.filter((p) => p.key !== take.key));
    setStage(left > 0 ? { name: "idle" } : { name: "limit", message: "" });
  }

  const recording = stage.name === "recording";
  const busy = stage.name === "starting" || stage.name === "uploading";
  const showStart = stage.name === "idle" && waiting.length === 0;
  return (
    <Screen tone={recording ? "dim" : "default"} className="gap-5">
      {/* The spotlight sits in its own clipped layer so it never adds scrolling. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {recording && <Spotlight stream={stream} />}
      </div>

      <header className="relative flex min-h-11 items-center justify-between gap-4">
        {recording ? (
          <>
            <p className="eyebrow text-dim-subtle">Recording</p>
            <p role="timer" className="text-[15px] text-dim-muted tabular-nums">
              <span className="sr-only">Recorded </span>
              <span className="font-semibold text-text">{fmt(elapsed)}</span> / {fmt(MAX_SECONDS)}
            </p>
          </>
        ) : (
          <>
            <Link
              href="/home"
              className="-ml-3 inline-flex h-11 items-center gap-1 rounded-full pr-4 pl-2 text-[15px] font-medium text-muted hover:text-text"
            >
              <ChevronLeft className="size-5" aria-hidden="true" strokeWidth={1.75} />
              Home
            </Link>
            <p className="eyebrow text-subtle">Today&apos;s topic</p>
          </>
        )}
      </header>

      <h1 className={`relative text-center text-[32px] leading-[1.2] font-semibold ${recording ? "mt-14" : "mt-6"}`}>{topic}</h1>
      {!recording && (
        <p className="relative text-center text-[15px] leading-relaxed text-muted">
          Speak for 1 to 3 minutes. {left > 0 && <>Recordings left today: {left}.</>}
        </p>
      )}

      <div className="relative flex flex-1 flex-col justify-center gap-3">
        {stage.name === "starting" && <p role="status" className="text-center text-muted">Starting the microphone</p>}
        {stage.name === "uploading" && (
          <p role="status" className="text-center text-muted">
            Sending your voice
          </p>
        )}
        {stage.name === "too_short" && <Notice>{stage.why}</Notice>}
        {stage.name === "interrupted" && (
          <>
            <Notice>{stage.why}</Notice>
            <Button onClick={() => send(stage.take)}>Upload what I recorded</Button>
            <Button variant="outline" onClick={() => discard(stage.take)}>
              Delete it and record again
            </Button>
          </>
        )}
        {stage.name === "upload_failed" && (
          <>
            <Notice>{stage.message}</Notice>
            <Button onClick={() => send(stage.take)}>Try the upload again</Button>
          </>
        )}
        {stage.name === "limit" && <Notice>{stage.message || DAILY_LIMIT_MESSAGE}</Notice>}
        {stage.name === "mic_error" && <Notice>{stage.message}</Notice>}
        {(stage.name === "idle" || stage.name === "limit") &&
          waiting.map((take) => (
            <div key={take.key} className="flex flex-col gap-3">
              <Notice live={false}>
                A recording from earlier ({fmt(take.seconds)}) hasn&apos;t uploaded yet. It&apos;s safe on this phone.
              </Notice>
              <Button onClick={() => send(take)}>Upload it now</Button>
              <Button variant="outline" onClick={() => discard(take)}>
                Delete it
              </Button>
            </div>
          ))}
      </div>

      <div className="relative flex items-center gap-3">
        <div className="flex h-[84px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-surface">
          <video
            ref={preview}
            autoPlay
            muted
            playsInline
            aria-hidden="true"
            className={`size-full -scale-x-100 object-cover ${recording && cameraOn ? "block" : "hidden"}`}
          />
          {!(recording && cameraOn) && <UserRound className="size-[26px] text-control" aria-hidden="true" strokeWidth={1.6} />}
        </div>
        <p className={`text-[13px] leading-[1.45] ${recording ? "text-dim-muted" : "text-subtle"}`}>
          {recording && !cameraOn
            ? "Camera is off. That's fine, we only need your voice."
            : "Camera is just for you. Only your voice is uploaded."}
        </p>
      </div>

      <div className="relative flex flex-col items-center gap-3 pb-1">
        {recording ? (
          <RecordButton
            size="md"
            kind="stop"
            label="Stop recording"
            onClick={() => stop("button")}
            caption={<span className="text-sm font-normal text-dim-muted">Stops by itself at 3 minutes</span>}
          />
        ) : showStart || stage.name === "starting" ? (
          <RecordButton size="md" label="Start recording" disabled={busy} onClick={start} caption="Tap to start" />
        ) : stage.name === "too_short" || stage.name === "mic_error" ? (
          <RecordButton size="md" label={stage.name === "mic_error" ? "Try again" : "Record again"} onClick={start} caption={stage.name === "mic_error" ? "Try again" : "Record again"} />
        ) : null}
      </div>
    </Screen>
  );
}
