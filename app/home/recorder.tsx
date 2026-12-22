"use client";

import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UserRound } from "lucide-react";
import { startRecording } from "@/lib/recorder";
import { createClient } from "@/lib/supabase/client";
import { BUCKET, DAILY_LIMIT_MESSAGE, GUIDE_SECONDS, MAX_SECONDS, MIN_SECONDS, contentTypeFor, extensionFor } from "@/lib/recordings/rules";
import { deletePending, listPending, rekeyPending, savePending, type Pending } from "@/lib/recordings/pending";
import { afterStop, buttonFor, fmt, isLive, micMessage, shownStage, stageOnReturn, type Stage } from "@/lib/recordings/recorder-ui";
import { Brand, Screen } from "@/components/screen";
import { RecordButton } from "@/components/record-button";
import { Spotlight } from "@/components/spotlight";
import { Notice } from "@/components/notice";
import { WeekDots } from "@/components/week-dots";
import { Dots, WAIT, Waiting } from "@/components/waiting";
import { Button } from "@/components/ui/button";
import { OFFLINE } from "@/lib/failures";
import { isOffline, sendClientReport } from "@/lib/client-report";
import { cn } from "@/lib/utils";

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

/** Made inside the tap itself (before any await): iOS only lets an AudioContext run from a user gesture. */
function audioForSpotlight(): AudioContext | null {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null; // the spotlight stays still
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    const ctx = new Ctx();
    ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

// The house transition: short, and instant with reduced motion (globals.css zeroes durations).
const fade = "transition-opacity duration-300 ease-house";

/**
 * Home, with the recorder built in: one tap on the yellow button asks for the microphone and
 * camera and starts recording right there, like a phone's voice recorder. The topic never
 * moves; the button turns into the stop button in place; the timer and the camera tile appear
 * in space that is already laid out; the rest of Home fades back and goes inert.
 * `children` is the rest of Home (the one fix, the nav, sign out), rendered on the server.
 */
export function HomeRecorder({
  topic,
  left,
  practised,
  children,
}: {
  topic: string;
  left: number;
  practised: number;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [current, setStage] = useState<Stage>({ name: "idle" });
  const stage = shownStage(current, left); // idle with nothing left today shows the daily limit
  const [elapsed, setElapsed] = useState(0);
  const [cameraOn, setCameraOn] = useState(true);
  const [waiting, setWaiting] = useState<Pending[]>([]);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const [announce, setAnnounce] = useState("");
  const preview = useRef<HTMLVideoElement>(null);
  const stopRef = useRef<(() => Promise<Blob>) | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const startedAt = useRef(0);
  const stageRef = useRef(current);
  useEffect(() => {
    stageRef.current = current;
  }, [current]);

  const busy = useRef(0); // a stop or an upload is running (real pending work)

  const closeAudio = useCallback(() => {
    audioRef.current?.close().catch(() => {});
    audioRef.current = null;
    setAudio(null);
  }, []);

  /** Back to a fresh recorder: microphone, camera, AudioContext and timer all let go. */
  const freshRecorder = useCallback(() => {
    const video = preview.current;
    (video?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    if (video) video.srcObject = null;
    stopRef.current = null;
    setStream(null);
    closeAudio();
    setElapsed(0);
    setAnnounce("");
    setStage({ name: "idle" });
  }, [closeAudio]);

  // Next keeps Home alive in a hidden <Activity> while another page shows, and Effects re-run when
  // it shows again (node_modules/next/dist/docs/app/guides/preserving-ui-state.md). So every
  // return to Home (a link, "Back to today", the browser's Back button, or the browser's own
  // back-forward cache) re-reads the takes waiting on this phone and keeps only real pending
  // work; a finished save or a stopped take comes back as a fresh recorder (stageOnReturn).
  const returned = useRef(false);
  useEffect(() => {
    const comeBack = () => {
      listPending().then(setWaiting);
      if (stageOnReturn(stageRef.current, { busy: busy.current > 0 }).name === "idle" && stageRef.current.name !== "idle") freshRecorder();
    };
    if (returned.current) {
      comeBack();
      router.refresh(); // today's count, the week and the one fix may have changed while away
    } else {
      returned.current = true;
      listPending().then(setWaiting);
    }
    const onPageShow = (e: PageTransitionEvent) => e.persisted && comeBack();
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [freshRecorder, router]);

  // The upload is done: reset to a fresh recorder in the same transition as the navigation, so
  // Home never flashes idle before the feedback page and never comes back showing "Saving".
  const leaveFor = useCallback(
    (href: string) =>
      startTransition(() => {
        freshRecorder();
        router.push(href);
      }),
    [freshRecorder, router],
  );

  // Upload a take: create the row (or renew the URL), upload straight to storage, then go to its page.
  const upload = useCallback(
    async (take: Pending) => {
      setStage({ name: "saving" });
      // The server logs its own failures (5xx). Only what it can't see is reported from here: no
      // answer at all, or the audio failing on its way to storage.
      const failed = (step: "create" | "renew" | "storage", status?: number) => {
        const offline = isOffline();
        sendClientReport({ kind: "upload_failed", step, offline, status, recordingId: take.recordingId ?? undefined, seconds: take.seconds });
        const message = offline
          ? OFFLINE.upload
          : step === "storage"
            ? "The upload didn't go through. Your recording is safe on this phone. Try the upload again."
            : "We couldn't reach Last Row. Your recording is safe on this phone. Try the upload again.";
        setStage({ name: "upload_failed", take, message });
      };
      let id = take.recordingId;
      let path: string;
      let token: string;
      if (!id) {
        const created = await postJson("/api/recordings", { mimeType: take.mimeType }).catch(() => null);
        if (!created) return failed("create");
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
        if (!renewed) return failed("renew");
        if (renewed.status === 409) {
          // Already uploaded earlier (the confirmation just got lost).
          await deletePending(take.key);
          return leaveFor(`/recordings/${id}`);
        }
        if (renewed.status !== 200)
          return setStage({ name: "upload_failed", take, message: renewed.data.message ?? "Upload failed. Your recording is safe on this phone." });
        path = renewed.data.path;
        token = renewed.data.token;
      }

      const ext = extensionFor(take.mimeType) ?? "webm";
      const up = await createClient()
        .storage.from(BUCKET)
        .uploadToSignedUrl(path, token, take.blob, { contentType: contentTypeFor(ext) })
        .catch((e: unknown) => ({ error: e }));
      if (up.error) {
        const status = Number((up.error as { status?: unknown; statusCode?: unknown }).status ?? (up.error as { statusCode?: unknown }).statusCode);
        return failed("storage", Number.isFinite(status) && status > 0 ? status : undefined);
      }

      await deletePending(take.key);
      leaveFor(`/recordings/${id}`); // that page starts the processing
    },
    [router, leaveFor],
  );

  const send = useCallback(
    async (take: Pending) => {
      busy.current += 1;
      try {
        await upload(take);
      } finally {
        busy.current -= 1;
      }
    },
    [upload],
  );

  const stop = useCallback(
    async (why: "button" | "time" | "hidden" | "mic_lost") => {
      const stopFn = stopRef.current;
      if (!stopFn) return;
      stopRef.current = null; // one stop only, whatever triggered it
      busy.current += 1;
      try {
        setStage({ name: "saving" });
        setAnnounce("Recording stopped");
        const blob = await stopFn();
        const seconds = (Date.now() - startedAt.current) / 1000;
        if (preview.current) preview.current.srcObject = null;
        setStream(null);
        closeAudio();
        const next = afterStop(why, seconds, blob.size, MIN_SECONDS);
        if (next.next === "too_short") return setStage({ name: "too_short", why: next.why });
        const take: Pending = {
          key: `local-${Date.now()}`,
          recordingId: null,
          blob,
          mimeType: blob.type,
          seconds: Math.min(seconds, MAX_SECONDS),
          savedAt: Date.now(),
        };
        await savePending(take); // on the device before anything touches the network
        if (next.next === "interrupted") return setStage({ name: "interrupted", take, why: next.why });
        await send(take);
      } finally {
        busy.current -= 1;
      }
    },
    [send, closeAudio],
  );

  // Stop only at the safety ceiling (well past the 3-minute guide), and stop cleanly (keeping the take) if the page is hidden or the mic ends.
  useEffect(() => {
    if (stage.name !== "recording") return;
    const tick = setInterval(() => {
      const s = (Date.now() - startedAt.current) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS) stop("time");
    }, 250);
    const onHidden = () => document.visibilityState === "hidden" && stop("hidden");
    document.addEventListener("visibilitychange", onHidden);
    const track = stream?.getAudioTracks()[0];
    const onEnded = () => stop("mic_lost");
    track?.addEventListener("ended", onEnded);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onHidden);
      track?.removeEventListener("ended", onEnded);
    };
  }, [stage.name, stop, stream]);

  // Leaving Home mid-take (the browser's back button) stops the microphone and keeps the take on the phone.
  const stopLatest = useRef(stop);
  useEffect(() => {
    stopLatest.current = stop;
  }, [stop]);
  useEffect(() => {
    const latest = stopLatest;
    return () => void latest.current("hidden");
  }, []);

  // The tap. Everything the browser only allows inside a user gesture happens before the first await.
  async function start() {
    const video = preview.current;
    if (!video || stopRef.current) return;
    const ctx = audioForSpotlight();
    setStage({ name: "starting" });
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") throw new Error("unsupported");
      stopRef.current = await startRecording(video); // the permission prompt appears here, from this tap
      const live = video.srcObject as MediaStream;
      setCameraOn(live.getVideoTracks().length > 0);
      audioRef.current = ctx;
      setAudio(ctx);
      setStream(live); // the spotlight listens to this same stream
      startedAt.current = Date.now();
      setElapsed(0);
      setStage({ name: "recording" });
      setAnnounce("Recording started");
    } catch (e) {
      ctx?.close().catch(() => {});
      setStage({ name: "mic_error", message: micMessage(e) });
    }
  }

  async function discard(take: Pending) {
    await deletePending(take.key);
    setWaiting((w) => w.filter((p) => p.key !== take.key));
    setStage({ name: "idle" });
  }

  const live = isLive(stage);
  const recording = stage.name === "recording";
  const button = buttonFor(stage);
  const showWaiting = (stage.name === "idle" || stage.name === "limit") && waiting.length > 0;
  const hasNotice = showWaiting || ["too_short", "interrupted", "upload_failed", "mic_error"].includes(stage.name);

  return (
    <Screen tone={recording ? "dim" : "default"} frameClassName="duration-300">
      {/* The spotlight sits in its own clipped layer so it never adds scrolling. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {recording && <Spotlight stream={stream} audio={audio} />}
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      {/* Each corner holds both of its states stacked in one grid cell, so swapping them moves nothing. */}
      <header className="relative flex items-center justify-between gap-4">
        <div className="grid">
          <div aria-hidden={live || undefined} className={cn("[grid-area:1/1]", fade, live && "opacity-0")}>
            <Brand />
          </div>
          <p aria-hidden={!live || undefined} className={cn("eyebrow [grid-area:1/1] text-dim-subtle", fade, !live && "opacity-0")}>
            Recording
          </p>
        </div>
        <div inert={live} aria-hidden={live || undefined} className={cn(fade, live && "opacity-0")}>
          <WeekDots done={practised} />
        </div>
      </header>

      <section className="relative flex flex-col gap-2.5">
        <p className="eyebrow text-rust">Today&apos;s topic</p>
        <h1 className="text-[30px] leading-[1.18] font-semibold">{topic}</h1>
        <p className="text-[15px] text-muted">
          Speak for 1 to 3 minutes. {left > 0 && <>Recordings left today: {left}.</>}
        </p>
      </section>

      <div className="relative flex flex-1 flex-col items-center justify-center gap-4 py-2">
        {hasNotice && (
          <div className="flex w-full flex-col gap-3">
            {stage.name === "too_short" && <Notice>{stage.why}</Notice>}
            {stage.name === "mic_error" && <Notice>{stage.message}</Notice>}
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
            {showWaiting &&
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
        )}

        {/* One button from idle to saving: it morphs (dot to square) and keeps focus. */}
        {button && (
          <RecordButton
            kind={button.kind}
            label={button.label}
            aria-disabled={button.busy || undefined}
            onClick={button.busy ? undefined : button.kind === "stop" ? () => stop("button") : start}
            caption={
              <span className={cn("inline-flex items-center gap-2 text-[15px] leading-5 transition-colors duration-300 ease-house", live && "font-normal text-dim-muted")}>
                {stage.name === "starting" && <Dots size="sm" />}
                {button.caption}
              </span>
            }
          />
        )}

        {/* The timer sits right under the button. 3 minutes is a guide: past it, a gentle nudge, no stop. */}
        {recording && (
          <div className="flex flex-col items-center gap-1">
            <p role="timer" className="text-[28px] leading-8 font-semibold text-text tabular-nums">
              <span className="sr-only">Recorded </span>
              {fmt(elapsed)}
            </p>
            <p className="text-[13px] leading-[1.45] text-dim-muted">
              {elapsed < GUIDE_SECONDS ? "Aim for 1 to 3 minutes" : "That's 3 minutes. Wrap up when you're ready."}
            </p>
          </div>
        )}

        {stage.name === "limit" && (
          <p role="status" className="max-w-[300px] text-center text-[15px] leading-relaxed text-muted">
            {stage.message || DAILY_LIMIT_MESSAGE}
          </p>
        )}
      </div>

      {/* The rest of Home steps back while recording; the camera tile appears over the space it leaves. */}
      <div className="relative flex flex-col gap-6">
        <div inert={live} aria-hidden={live || undefined} className={cn("flex flex-col gap-6", fade, live && "opacity-0")}>
          {children}
        </div>
        <div
          aria-hidden={!recording || undefined}
          className={cn("pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3", fade, !recording && "opacity-0")}
        >
          <div className="flex h-[84px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-surface">
            <video
              ref={preview}
              autoPlay
              muted
              playsInline
              aria-hidden="true"
              className={cn("size-full -scale-x-100 object-cover", recording && cameraOn ? "block" : "hidden")}
            />
            {!(recording && cameraOn) && <UserRound className="size-[26px] text-control" aria-hidden="true" strokeWidth={1.6} />}
          </div>
          <p className="text-[13px] leading-[1.45] text-dim-muted">
            {cameraOn ? "Camera is just for you. Only your voice is uploaded." : "Camera is off. That's fine, we only need your voice."}
          </p>
        </div>
      </div>

      {/* Saving: the same wait screen as "Listening to your recording", laid over Home so the
          recorder underneath stays mounted. It hands off to /recordings/[id] without a jump. */}
      {stage.name === "saving" && (
        <div className="fixed inset-0 z-30 bg-bg">
          <div className="screen-column px-8">
            <p className="sr-only" role="status">
              {WAIT.saving.status}
            </p>
            <Waiting as="h2" title={WAIT.saving.title} body={WAIT.saving.body} />
          </div>
        </div>
      )}
    </Screen>
  );
}
