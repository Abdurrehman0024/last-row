"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Play one of the student's own recordings, or a lecture clip (`endpoint`). The audio URL is
 * asked for on the first tap (GET /api/recordings/<id>/audio, owner only, or the endpoint given)
 * and lives 10 minutes; an expired one is fetched again once. Nothing loads until the tap.
 */
export function PlayRecording({
  id,
  label,
  tone = "default",
  className,
  endpoint,
}: {
  id: string;
  label: string;
  tone?: "default" | "lit";
  className?: string;
  /** Where to ask for the signed URL. Default: the student's own recording. */
  endpoint?: string;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused" | "error">("idle");
  const [time, setTime] = useState(0);
  const retried = useRef(false);

  // Next keeps a left page alive but hidden; a hidden page must not keep talking.
  useLayoutEffect(() => {
    const el = audio.current;
    return () => el?.pause();
  }, []);

  async function load(): Promise<boolean> {
    const res = await fetch(endpoint ?? `/api/recordings/${id}/audio`, { cache: "no-store" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { url?: string } | null;
    if (!res?.ok || !body?.url || !audio.current) return false;
    audio.current.src = body.url;
    return true;
  }

  async function toggle() {
    const el = audio.current;
    if (!el || state === "loading") return;
    if (state === "playing") return el.pause();
    if (!el.src) {
      setState("loading");
      if (!(await load())) return setState("error");
    }
    el.play().catch(() => setState("error"));
  }

  async function onError() {
    // Most likely the 10-minute URL ran out: get a fresh one, once.
    if (retried.current || !audio.current) return setState("error");
    retried.current = true;
    const at = audio.current.currentTime;
    if (await load()) {
      audio.current.currentTime = at;
      audio.current.play().catch(() => setState("error"));
    } else setState("error");
  }

  const playing = state === "playing";
  const lit = tone === "lit";
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? `Pause ${label.replace(/^Play /, "")}` : label}
        aria-busy={state === "loading" || undefined}
        className={cn(
          "flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-[15px] font-semibold transition-colors duration-150",
          lit ? "border-control text-lit-text hover:bg-lit-surface" : "border-control text-text hover:bg-surface active:bg-surface-2",
        )}
      >
        {playing ? <Pause className="size-[18px]" aria-hidden="true" strokeWidth={2} /> : <Play className="size-[18px]" aria-hidden="true" strokeWidth={2} />}
        {playing ? "Pause" : "Play"}
      </button>
      {state !== "idle" && state !== "error" && (
        <span className={cn("text-sm tabular-nums", lit ? "text-lit-muted" : "text-muted")}>{fmt(time)}</span>
      )}
      {state === "error" && (
        <span role="alert" className={cn("text-sm", lit ? "text-lit-muted" : "text-muted")}>
          Couldn&apos;t play it. Try again.
        </span>
      )}
      <audio
        ref={audio}
        preload="none"
        onPlay={() => setState("playing")}
        onPause={() => setState((s) => (s === "playing" ? "paused" : s))}
        onEnded={() => {
          setState("paused");
          setTime(0);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onError={onError}
        className="hidden"
      />
    </div>
  );
}
