"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { canClaim, retakeMessage, type RecordingStatus as Status } from "@/lib/recordings/rules";

type Row = {
  id: string;
  status: Status;
  topic: string;
  feedback: { win: string; gap: string; fix: string } | null;
  error: string | null;
  processing_started_at: string | null;
};

// Only what the student sees. Scores (checks) are never shown.
const COLUMNS = "id, status, topic, feedback, error, processing_started_at";

export function RecordingStatus({ id }: { id: string }) {
  const [row, setRow] = useState<Row | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
    setRow((r) => (r ? { ...r, status: "processing", processing_started_at: new Date().toISOString() } : r));
    try {
      const res = await fetch(`/api/recordings/${id}/process`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (body.error === "no_audio")
        setNotice("Your recording didn't finish uploading. Open the record page on the phone you used to upload it again.");
    } catch {
      // Lost connection while waiting: the server keeps going; polling picks up the result.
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

  if (row === undefined) return <p>Loading…</p>;
  if (row === null) return <p>We couldn&apos;t find that recording.</p>;

  const topic = <p>Topic: {row.topic}</p>;
  switch (row.status) {
    case "created":
    case "processing": {
      const stuck = row.status === "processing" && !busy && canClaim(row, new Date());
      return (
        <section>
          {topic}
          {notice ? <p role="alert">{notice}</p> : <p aria-live="polite">Listening to your recording…</p>}
          {stuck && (
            <button type="button" onClick={process}>
              Taking too long? Try again
            </button>
          )}
        </section>
      );
    }
    case "done":
      return (
        <section>
          {topic}
          <h2>Your fix</h2>
          <p style={{ fontSize: "1.25em", fontWeight: 600 }}>{row.feedback?.fix}</p>
          <h3>What worked</h3>
          <p>{row.feedback?.win}</p>
          <h3>What to work on</h3>
          <p>{row.feedback?.gap}</p>
          <p>
            <Link href="/record">Record again</Link>
          </p>
        </section>
      );
    case "needs_retake":
      return (
        <section>
          {topic}
          <p role="alert">{retakeMessage(row.error)}</p>
          <p>
            <Link href="/record">Record again</Link>
          </p>
        </section>
      );
    case "failed":
      return (
        <section>
          {topic}
          <p role="alert">That&apos;s on us, your recording is safe.</p>
          <button type="button" onClick={process} disabled={busy}>
            Try again
          </button>
        </section>
      );
  }
}
