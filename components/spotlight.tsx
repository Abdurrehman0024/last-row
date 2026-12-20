"use client";

import { useEffect, useRef } from "react";

/**
 * The spotlight behind the topic while recording. It grows with the voice, read from the
 * SAME microphone stream the recorder uses (no second getUserMedia). With reduced motion it
 * stays still. Never connected to the speakers, so there is no echo.
 *
 * `audio` is an AudioContext the caller created inside the record tap itself: iOS only lets an
 * AudioContext run when it is created or resumed in a user gesture, and by the time the stream
 * arrives (after the permission prompt) that gesture is over. The caller owns and closes it.
 */
export function Spotlight({ stream, audio = null }: { stream: MediaStream | null; audio?: AudioContext | null }) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const still = () => {
      node.style.transform = "scale(1)";
      node.style.opacity = "1";
    };
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!stream || reduce || stream.getAudioTracks().length === 0) return still();

    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!audio && !Ctx) return still();
    const owned = !audio; // made here, so closed here
    let ctx: AudioContext;
    let source: MediaStreamAudioSourceNode;
    let analyser: AnalyserNode;
    try {
      ctx = audio ?? new Ctx!();
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      ctx.resume().catch(() => {});
    } catch {
      return still();
    }

    const samples = new Float32Array(analyser.fftSize);
    let level = 0;
    let frame = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);
      // Quiet room about -55 dB, a clear voice about -20 dB (gain control is off in lib/recorder.ts).
      const db = 20 * Math.log10(rms || 1e-8);
      const target = Math.min(1, Math.max(0, (db + 55) / 35));
      // Rise quickly with the voice, settle slowly in a pause.
      level += (target - level) * (target > level ? 0.3 : 0.06);
      node.style.transform = `scale(${(0.88 + level * 0.3).toFixed(3)})`;
      node.style.opacity = (0.65 + level * 0.35).toFixed(3);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      try {
        source.disconnect();
      } catch {}
      if (owned) ctx.close().catch(() => {});
    };
  }, [stream, audio]);

  return (
    <div
      ref={el}
      aria-hidden="true"
      className="pointer-events-none absolute top-[120px] left-1/2 -ml-[260px] size-[520px] rounded-full will-change-transform"
      style={{
        background:
          "radial-gradient(circle, color-mix(in srgb, var(--color-text) 16%, transparent) 0%, color-mix(in srgb, var(--color-text) 5%, transparent) 45%, transparent 70%)",
      }}
    />
  );
}
