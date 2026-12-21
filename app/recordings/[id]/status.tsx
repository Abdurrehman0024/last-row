"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { PRACTICE_SECONDS, canClaim, retakeMessage, type RecordingStatus as Status } from "@/lib/recordings/rules";
import { noDashes, quoteParts } from "@/lib/ui/plain-text";
import { Screen, type Tone } from "@/components/screen";
import { RecordLink } from "@/components/record-button";
import { Notice } from "@/components/notice";
import { Button } from "@/components/ui/button";
import { WAIT, WaitScreen, Waiting } from "@/components/waiting";
import { PlayRecording } from "@/components/play-recording";
import { DeleteRecordings } from "@/components/delete-recordings";
import { fixKey, type FixKey, type Teachings } from "@/lib/assistant/teach";
import type { ClipInfo } from "@/lib/clips";
import { RECORDING_FAILED, failureKindOf, isRetryable } from "@/lib/failures";
import { isOffline, sendClientReport } from "@/lib/client-report";

type Row = {
  id: string;
  status: Status;
  topic: string;
  feedback: { win: string; gap: string; fix: string } | null;
  seconds: number | string | null;
  error: string | null;
  processing_started_at: string | null;
  fix: string | null; // the fix this feedback gave (null: everything landed)
};

// Only what the student sees. Scores (checks) are never shown.
const COLUMNS = "id, status, topic, feedback, seconds, error, processing_started_at, fix";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** "That recording was too short. Talk for ..." → heading + the rest, both the plain retake words. */
function splitFirstSentence(text: string): [string, string] {
  const m = text.match(/^([\s\S]+?[.!?])\s+([\s\S]*)$/);
  return m ? [m[1], m[2]] : [text, ""];
}

/** The model's words, without long dashes, with the student's own quoted words set apart. */
function Said({ text }: { text: string }) {
  return (
    <>
      {quoteParts(noDashes(text)).map((p, i) =>
        p.quoted ? (
          <q key={i} className="font-semibold">
            {p.text}
          </q>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/**
 * "What Waqas teaches": one or two of his own lines from the lecture for the fix just given,
 * each with its lecture time. Quiet on purpose: the fix above is the one thing to act on.
 */
function Teaches({ quotes, clip }: { quotes: Teachings[keyof Teachings]; clip: ClipInfo | null }) {
  if (!quotes.length && !clip) return null;
  return (
    <section aria-labelledby="teaches" className="flex flex-col gap-3 border-t border-lit-line pt-5">
      <h2 id="teaches" className="eyebrow font-semibold tracking-[0.1em] text-lit-muted">
        What Waqas teaches
      </h2>
      {quotes.map((q) => (
        <figure key={q.time + q.quote} className="flex flex-col gap-1">
          <blockquote className="text-[17px] leading-normal">&ldquo;{noDashes(q.quote)}&rdquo;</blockquote>
          {q.time && (
            <figcaption className="text-sm text-lit-muted">
              Lecture, <span className="tabular-nums">{q.time}</span>
            </figcaption>
          )}
        </figure>
      ))}
      {clip && (
        <div className="flex flex-col gap-2">
          <p className="text-[15px] font-semibold">Hear Waqas do it</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PlayRecording
              id={clip.id}
              endpoint={`/api/clips/${clip.id}/audio`}
              label={`Play Waqas: ${clip.title}`}
              tone="lit"
            />
            <span className="text-sm text-lit-muted">
              Lecture, <span className="tabular-nums">{clip.lectureTime}</span>
              <span className="tabular-nums"> · {clip.seconds} s</span>
            </span>
          </div>
        </div>
      )}
      <Link
        href="/ask"
        className="-mx-2 flex min-h-11 items-center self-start rounded-full px-2 text-[15px] font-semibold text-lit-text underline underline-offset-4 hover:text-lit-muted"
      >
        Ask about this
      </Link>
    </section>
  );
}

// Announced once per status change (the heading also gets focus when there is something to do).
const ANNOUNCE: Record<Status, string> = {
  created: "Listening to your recording.",
  processing: "Listening to your recording.",
  done: "Your feedback is ready.",
  needs_retake: "This recording needs a retake.",
  failed: "Something went wrong on our side. Your recording is safe.",
};

export function RecordingStatus({ id, teach, clips }: { id: string; teach: Teachings; clips: Record<FixKey, ClipInfo | null> }) {
  const [row, setRow] = useState<Row | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The server answered with its own trouble before it could start (the row did not change).
  const [serverTrouble, setServerTrouble] = useState(false);
  const autoStarted = useRef(false);

  // Row Level Security lets a student read only their own recordings.
  const fetchRow = useCallback(async () => {
    const { data } = await createClient().from("recordings").select(COLUMNS).eq("id", id).maybeSingle();
    return (data as Row | null) ?? null;
  }, [id]);
  const load = useCallback(async () => setRow(await fetchRow()), [fetchRow]);

  const process = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    setServerTrouble(false);
    setRow((r) => (r ? { ...r, status: "processing", processing_started_at: new Date().toISOString() } : r));
    try {
      const res = await fetch(`/api/recordings/${id}/process`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (body.error === "no_audio")
        setNotice("Your recording didn't finish uploading. Open Home on the phone you used to upload it again.");
      else if (body.error === "server_error" && body.message) {
        // Couldn't even start (for example the database was busy): say so, and offer Try again.
        setNotice(body.message);
        setServerTrouble(true);
      }
    } catch {
      // Lost connection while waiting: the server keeps going; polling picks up the result.
      sendClientReport({ kind: "feedback_unreachable", recordingId: id, offline: isOffline() });
    } finally {
      setBusy(false);
      await load();
    }
  }, [id, load]);

  useEffect(() => {
    fetchRow().then((r) => {
      setRow(r);
      // Fresh upload (or the phone closed before processing started): start it now.
      if (r?.status === "created" && !autoStarted.current) {
        autoStarted.current = true;
        process();
      }
    });
  }, [fetchRow, process]);

  // Poll while the server is working.
  useEffect(() => {
    if (row?.status !== "processing" && row?.status !== "created") return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [row?.status, load]);

  // A busy, broken or slow service usually recovers within a minute: try once more by ourselves,
  // after 15 to 30 seconds (random, so a crowd that failed together doesn't come back together).
  // Once per visit; Try again is always there, and tapping it cancels the countdown.
  const autoRetried = useRef(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const retryable = row?.status === "failed" && isRetryable(failureKindOf(row.error));
  useEffect(() => {
    if (!retryable || busy || autoRetried.current) return;
    autoRetried.current = true;
    let left = 15 + Math.floor(Math.random() * 16);
    setCountdown(left);
    const t = setInterval(() => {
      left -= 1;
      if (left > 0) return setCountdown(left);
      clearInterval(t);
      setCountdown(null);
      process();
    }, 1000);
    return () => {
      clearInterval(t);
      setCountdown(null);
    };
  }, [retryable, busy, process]);

  return <View row={row} notice={notice} busy={busy} serverTrouble={serverTrouble} countdown={countdown} onRetry={process} teach={teach} clips={clips} />;
}

type ViewProps = {
  row: Row | null | undefined;
  notice: string | null;
  busy: boolean;
  serverTrouble: boolean;
  countdown: number | null;
  onRetry: () => void;
  teach: Teachings;
  clips: Record<FixKey, ClipInfo | null>;
};

function View({ row, notice, busy, serverTrouble, countdown, onRetry, teach, clips }: ViewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef<Status | null>(null);
  const status = row?.status ?? null;

  // When the status changes while the student waits, move focus to the new heading so a screen
  // reader lands on the result. Not on first load: the page's own heading order is enough then.
  useEffect(() => {
    if (!status) return;
    if (shown.current && shown.current !== status && status !== "processing") heading.current?.focus();
    shown.current = status;
  }, [status]);

  const tone: Tone = status === "done" ? "lit" : "default";
  const live = (
    <p className="sr-only" role="status">
      {row ? ANNOUNCE[row.status] : ""}
    </p>
  );
  const h1 = "text-[30px] leading-[1.2] font-semibold outline-none";

  // Same screen as the page's loading fallback, so the handoff doesn't flicker.
  if (row === undefined) return <WaitScreen {...WAIT.opening} />;

  if (row === null)
    return (
      <Screen>
        {live}
        <p className="eyebrow text-subtle">Your recording</p>
        <h1 ref={heading} tabIndex={-1} className={h1}>
          We couldn&apos;t find that recording.
        </h1>
        <div className="mt-auto">
          <Button asChild>
            <Link href="/home">Back to today</Link>
          </Button>
        </div>
      </Screen>
    );

  switch (row.status) {
    case "created":
    case "processing": {
      const stuck = (row.status === "processing" && !busy && canClaim(row, new Date())) || (serverTrouble && !busy);
      return (
        <Screen tone={tone} className="px-8">
          {live}
          <Waiting
            headingRef={heading}
            title={WAIT.listening.title}
            body={notice ? undefined : WAIT.listening.body}
            note={WAIT.listening.note}
          >
            {notice && <Notice>{notice}</Notice>}
            {stuck && (
              <Button variant="outline" size="md" onClick={onRetry}>
                {serverTrouble ? "Try again" : "Taking too long? Try again"}
              </Button>
            )}
          </Waiting>
        </Screen>
      );
    }
    case "done": {
      const f = row.feedback;
      const secs = Number(row.seconds ?? 0);
      return (
        <Screen tone={tone} className="gap-[22px]">
          {live}
          <header className="flex flex-col gap-1.5">
            <h1 ref={heading} tabIndex={-1} className="eyebrow text-lit-muted outline-none">
              Your feedback
            </h1>
            <p className="text-sm text-lit-muted">
              {row.topic}
              {secs > 0 && <span className="tabular-nums"> · {fmt(secs)}</span>}
            </p>
            <PlayRecording id={row.id} label="Play your recording" tone="lit" className="mt-2" />
          </header>
          {f ? (
            <>
              <section aria-labelledby="win" className="flex flex-col gap-1.5">
                <h2 id="win" className="eyebrow font-semibold tracking-[0.1em] text-lit-muted">
                  What worked
                </h2>
                <p className="text-[17px] leading-normal">
                  <Said text={f.win} />
                </p>
              </section>
              <section aria-labelledby="gap" className="flex flex-col gap-1.5">
                <h2 id="gap" className="eyebrow font-semibold tracking-[0.1em] text-lit-muted">
                  What held it back
                </h2>
                <p className="text-[17px] leading-normal">
                  <Said text={f.gap} />
                </p>
              </section>
              <section aria-labelledby="fix" className="flex flex-col gap-2.5 rounded-[20px] bg-amber px-5 pt-[22px] pb-6 text-on-amber">
                <h2 id="fix" className="eyebrow font-bold">
                  Your one fix
                </h2>
                <p className="text-2xl leading-[1.3] font-semibold tracking-[-0.02em]">
                  <Said text={f.fix} />
                </p>
              </section>
              <Teaches quotes={teach[fixKey(row.fix)]} clip={clips[fixKey(row.fix)]} />
            </>
          ) : (
            <p className="text-[17px] leading-normal">Your feedback is saved, but we couldn&apos;t show it. Reload to try again.</p>
          )}
          {secs > 0 && secs < PRACTICE_SECONDS && (
            <p className="text-sm leading-relaxed text-lit-muted">
              Talks of {PRACTICE_SECONDS} seconds or more count toward your week. This one was {fmt(secs)}.
            </p>
          )}
          <div className="mt-auto flex flex-col gap-2 pt-2">
            <Button variant="lit" asChild>
              <Link href="/home">Back to today</Link>
            </Button>
            <DeleteRecordings id={row.id} tone="lit" />
          </div>
        </Screen>
      );
    }
    case "needs_retake": {
      const [first, rest] = splitFirstSentence(retakeMessage(row.error));
      return (
        <Screen tone={tone} className="gap-5 px-7">
          {live}
          <p className="eyebrow text-subtle">Your recording</p>
          <div className="flex flex-1 flex-col justify-center gap-4">
            <h1 ref={heading} tabIndex={-1} className={h1}>
              {first}
            </h1>
            {rest && <p className="text-[17px] leading-normal text-muted">{rest}</p>}
            <PlayRecording id={row.id} label="Play your recording" />
          </div>
          <div className="flex flex-col items-center gap-2">
            <RecordLink href="/home" size="md" label="Record again" caption="Record again" />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/home">Back to today</Link>
            </Button>
            <DeleteRecordings id={row.id} className="w-full" />
          </div>
        </Screen>
      );
    }
    case "failed": {
      // What went wrong decides the words (lib/failures.ts); the way out is always the same.
      const words = RECORDING_FAILED[failureKindOf(row.error)];
      return (
        <Screen tone={tone} className="gap-5 px-7">
          {live}
          <p className="eyebrow text-subtle">Your recording</p>
          <div className="flex flex-1 flex-col justify-center gap-4">
            <h1 ref={heading} tabIndex={-1} className={h1}>
              {words.title}
            </h1>
            <p className="text-[17px] leading-normal text-muted">{words.body}</p>
            {countdown !== null && (
              <p className="text-[15px] text-subtle tabular-nums">Trying again by itself in {countdown} s.</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Button onClick={onRetry} loading={busy}>
              {busy ? "Trying again" : countdown !== null ? "Try again now" : "Try again"}
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/home">Back to today</Link>
            </Button>
            <DeleteRecordings id={row.id} />
          </div>
        </Screen>
      );
    }
  }
}
